import type { Prisma } from '@/generated/prisma/client';
import type { BillingProductAvailability } from '@/features/billing/lib/access';
import {
  type BillingConfig,
  getBillingConfig,
  resolveBillingProduct,
} from '@/features/billing/server/provider';
import {
  type BillingInterval,
  type BillingLifecycleStatus,
  billingSubscriptionHasAccess,
  getBillingEventPriority,
  isNewerBillingEvent,
  mapProviderSubscriptionStatus,
  parseProviderDate,
} from '@/lib/billing-lifecycle';
import { sendPaymentFailedEmail } from '@/lib/email';
import { logger } from '@/lib/logger';
import {
  findPlanUpgrade,
  getAddOnOrNull,
  getPlan,
  getPlanOrNull,
  isAddOnId,
  isPlanId,
  planRank,
  type PlanId,
} from '@/lib/plans';
import prisma from '@/lib/prisma';
import { isUniqueConstraintError } from '@/lib/prisma-error';

/**
 * Platform billing state (context A). Everything here is scoped by workspace
 * and written only from a verified provider webhook. No request handler may
 * mark a subscription active because a checkout redirect said so.
 *
 * One-time payments grant lifetime plans and paid tier upgrades. Add-ons are
 * separate monthly Dodo subscriptions. Those two flows share the webhook inbox
 * but never write the same entitlement row.
 */

export interface DodoSubscriptionSnapshot {
  subscription_id: string;
  status: string;
  customer: {
    customer_id: string;
    email?: string | null;
    name?: string | null;
  };
  product_id?: string | null;
  currency?: string | null;
  recurring_pre_tax_amount?: number | null;
  next_billing_date?: string | null;
  previous_billing_date?: string | null;
  created_at?: string | null;
  cancel_at_next_billing_date?: boolean | null;
  cancelled_at?: string | null;
  trial_period_days?: number | null;
  /** Dodo's grace deadline while the subscription is past due. */
  past_due_ends_at?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface DodoPaymentSnapshot {
  payment_id: string;
  subscription_id?: string | null;
  total_amount?: number | null;
  currency?: string | null;
  created_at?: string | null;
  status?: string | null;
  invoice_id?: string | null;
  invoice_url?: string | null;
  metadata?: Record<string, unknown> | null;
  customer?: { customer_id?: string | null; email?: string | null } | null;
}

export interface VerifiedDodoEvent {
  id: string;
  type: string;
  timestamp: Date;
  payload: unknown;
}

export type DodoEventResult = 'processed' | 'duplicate' | 'ignored' | 'unmatched' | 'unsupported';

type PurchaseMetadata =
  | { kind: 'plan'; planId: PlanId }
  | { kind: 'upgrade'; fromPlanId: PlanId; toPlanId: PlanId }
  | { kind: 'addon'; addOnId: string };

interface ExistingLifetimeSubscription {
  providerSubscriptionId: string;
  providerCustomerId: string;
  planId: string;
  productId: string | null;
  lifecycleStatus: string;
  paymentConfirmedAt: Date | null;
  lastEventAt: Date;
  lastEventPriority: number;
}

interface ExistingAddOn {
  workspaceId: string;
  addOnId: string;
  providerSubscriptionId: string | null;
  productId: string;
  amountCents: number;
  purchasedAt: Date;
  lastEventAt: Date;
  lastEventPriority: number;
}

function getString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function getNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function getMetadataString(metadata: unknown, key: string): string | null {
  if (!metadata || typeof metadata !== 'object') {
    return null;
  }

  return getString((metadata as Record<string, unknown>)[key]);
}

function getMetadataWorkspaceId(metadata: unknown): string | null {
  return getMetadataString(metadata, 'workspaceId');
}

function getPurchaseMetadata(metadata: unknown): PurchaseMetadata | null {
  const kind = getMetadataString(metadata, 'purchaseKind');

  if (kind === 'plan') {
    const planId = getMetadataString(metadata, 'planId');
    return isPlanId(planId) ? { kind: 'plan', planId } : null;
  }

  if (kind === 'upgrade') {
    const fromPlanId = getMetadataString(metadata, 'fromPlanId');
    // `planId` was the original checkout key for the destination tier. Accept
    // it so an upgrade session created before the rename still redeems.
    const toPlanId =
      getMetadataString(metadata, 'toPlanId') ?? getMetadataString(metadata, 'planId');

    if (isPlanId(fromPlanId) && isPlanId(toPlanId)) {
      return { kind: 'upgrade', fromPlanId, toPlanId };
    }

    return null;
  }

  if (kind === 'addon') {
    const addOnId = getMetadataString(metadata, 'addOnId');
    return addOnId ? { kind: 'addon', addOnId } : null;
  }

  return null;
}

function getMetadataTierIndex(metadata: unknown): number | null {
  const value =
    metadata && typeof metadata === 'object'
      ? (metadata as Record<string, unknown>).tierIndex
      : null;

  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }

  if (typeof value === 'string' && /^\d+$/.test(value)) {
    return Number(value);
  }

  return null;
}

function expectedAmountCents(purchase: PurchaseMetadata): number | null {
  if (purchase.kind === 'plan') {
    return getPlanOrNull(purchase.planId)?.priceCents ?? null;
  }

  if (purchase.kind === 'upgrade') {
    return findPlanUpgrade(purchase.fromPlanId, purchase.toPlanId)?.priceCents ?? null;
  }

  return getAddOnOrNull(purchase.addOnId)?.priceCents ?? null;
}

/**
 * A signed webhook was created from our checkout metadata, but a tampered or
 * misconfigured price must still fail closed. Taxes can raise the total, never
 * lower it.
 */
function paymentMatchesPurchase(
  purchase: PurchaseMetadata,
  snapshot: DodoPaymentSnapshot,
): boolean {
  if (snapshot.currency && snapshot.currency.toUpperCase() !== 'USD') {
    return false;
  }

  const expected = expectedAmountCents(purchase);
  const paid = getNumber(snapshot.total_amount);

  return expected !== null && paid !== null && Math.round(paid) >= expected;
}

function findAddOnProduct(config: BillingConfig, addOnId: string) {
  return (
    config.products.find(product => product.kind === 'addon' && product.addOnId === addOnId) ?? null
  );
}

async function resolveWorkspaceId({
  metadata,
  providerCustomerId,
  providerSubscriptionId,
}: {
  metadata?: unknown;
  providerCustomerId?: string | null;
  providerSubscriptionId?: string | null;
}): Promise<string | null> {
  // Provider identifiers win over body metadata. Metadata is attacker-supplied
  // if a provider dashboard is compromised; a subscription already stored for
  // a workspace is the stronger tenant binding.
  if (providerSubscriptionId) {
    const subscription = await prisma.client.platformSubscription.findFirst({
      where: { providerName: 'dodo', providerSubscriptionId },
      select: { workspaceId: true, workspace: { select: { deletedAt: true } } },
    });

    if (subscription && !subscription.workspace.deletedAt) {
      return subscription.workspaceId;
    }

    const addOn = await prisma.client.workspaceAddOn.findFirst({
      where: { providerName: 'dodo', providerSubscriptionId },
      select: { workspaceId: true, workspace: { select: { deletedAt: true } } },
    });

    if (addOn && !addOn.workspace.deletedAt) {
      return addOn.workspaceId;
    }
  }

  if (providerCustomerId) {
    const customer = await prisma.client.billingCustomer.findFirst({
      where: { providerName: 'dodo', providerCustomerId },
      select: { workspaceId: true, workspace: { select: { deletedAt: true } } },
    });

    if (customer && !customer.workspace.deletedAt) {
      return customer.workspaceId;
    }
  }

  const metadataWorkspaceId = getMetadataWorkspaceId(metadata);

  if (metadataWorkspaceId) {
    const workspace = await prisma.client.workspace.findFirst({
      where: { id: metadataWorkspaceId, deletedAt: null, suspendedAt: null },
      select: { id: true },
    });

    if (workspace) {
      return workspace.id;
    }
  }

  return null;
}

async function claimEvent(event: VerifiedDodoEvent): Promise<'claimed' | 'duplicate'> {
  try {
    await prisma.client.billingEvent.create({
      data: {
        providerName: 'dodo',
        providerEventId: event.id,
        eventType: event.type,
        eventAt: event.timestamp,
        payload: event.payload as any,
        processingStatus: 'processing',
      },
    });

    return 'claimed';
  } catch (error) {
    if (!isUniqueConstraintError(error)) {
      throw error;
    }

    const existing = await prisma.client.billingEvent.findUnique({
      where: { providerEventId: event.id },
      select: { processingStatus: true, receivedAt: true },
    });

    // `unmatched` is deliberately retryable: a webhook can arrive before the
    // workspace binding exists. Dodo replay must be able to heal that state
    // with the same webhook-id once the binding is present.
    if (existing && ['processed', 'ignored', 'unsupported'].includes(existing.processingStatus)) {
      return 'duplicate';
    }

    // A concurrent delivery may still be in flight. Only treat it as a
    // duplicate for a short window; a crashed attempt must stay retryable.
    if (
      existing?.processingStatus === 'processing' &&
      Date.now() - existing.receivedAt.getTime() < 60_000
    ) {
      return 'duplicate';
    }

    // A previous attempt failed or went stale. Re-claim it so provider retries
    // can finish.
    await prisma.client.billingEvent.updateMany({
      where: { providerEventId: event.id },
      data: { processingStatus: 'processing', errorMessage: null },
    });

    return 'claimed';
  }
}

async function finishEvent(
  eventId: string,
  status: DodoEventResult | 'failed',
  workspaceId?: string | null,
  errorMessage?: string | null,
) {
  await prisma.client.billingEvent.updateMany({
    where: { providerEventId: eventId },
    data: {
      processingStatus: status,
      workspaceId: workspaceId ?? undefined,
      errorMessage: errorMessage ?? null,
      processedAt:
        status === 'processed' || status === 'ignored' || status === 'unsupported'
          ? new Date()
          : null,
    },
  });
}

function buildSubscriptionData({
  config,
  workspaceId,
  snapshot,
  eventType,
  eventAt,
  existing,
}: {
  config: BillingConfig | null;
  workspaceId: string;
  snapshot: DodoSubscriptionSnapshot;
  eventType: string;
  eventAt: Date;
  existing: ExistingLifetimeSubscription | null;
}): Prisma.PlatformSubscriptionUncheckedCreateInput | null {
  const productId = getString(snapshot.product_id);
  const product = resolveBillingProduct(config, productId);

  // A provider-issued product ID is authoritative. Add-on subscriptions and
  // unknown products must never grant a platform lifetime plan.
  if (productId && (!product || product.kind !== 'plan')) {
    return null;
  }

  const metadataPlan = isPlanId(getMetadataString(snapshot.metadata, 'planId'))
    ? (getMetadataString(snapshot.metadata, 'planId') as PlanId)
    : null;
  const planId = product?.kind === 'plan' ? product.planId : (metadataPlan ?? existing?.planId);

  if (!isPlanId(planId)) {
    return null;
  }

  const createdAt = parseProviderDate(snapshot.created_at);
  const currentPeriodStart = parseProviderDate(snapshot.previous_billing_date);
  const currentPeriodEnd = parseProviderDate(snapshot.next_billing_date);
  const trialPeriodDays = getNumber(snapshot.trial_period_days) ?? 0;
  const trialEnd =
    trialPeriodDays > 0 && createdAt
      ? new Date(createdAt.getTime() + trialPeriodDays * 24 * 60 * 60 * 1000)
      : null;
  const paidInvoice = null;
  const paymentConfirmedAt = existing?.paymentConfirmedAt ?? paidInvoice;
  const providerLifecycleStatus = mapProviderSubscriptionStatus({
    providerStatus: snapshot.status,
    eventType,
    inTrial: Boolean(trialEnd && trialEnd.getTime() > eventAt.getTime()),
  });
  // Legacy recurring rows that were paid before the migration are now lifetime
  // entitlements. An unconfirmed snapshot stays incomplete and cannot unlock
  // the app.
  const confirmed = Boolean(paymentConfirmedAt);
  const lifecycleStatus: BillingLifecycleStatus = confirmed
    ? 'LIFETIME'
    : providerLifecycleStatus === 'CANCELLED' || providerLifecycleStatus === 'EXPIRED'
      ? providerLifecycleStatus
      : 'INCOMPLETE';

  return {
    workspaceId,
    providerName: 'dodo',
    providerSubscriptionId: snapshot.subscription_id,
    providerCustomerId: snapshot.customer.customer_id,
    planId,
    productId,
    trafficTierIndex: getMetadataTierIndex(snapshot.metadata),
    interval: 'lifetime',
    lifecycleStatus,
    providerStatus: snapshot.status,
    currency: getString(snapshot.currency) ?? 'USD',
    amountCents: Math.max(0, Math.round(getNumber(snapshot.recurring_pre_tax_amount) ?? 0)),
    currentPeriodStart,
    currentPeriodEnd,
    cancelAtPeriodEnd: false,
    canceledAt: parseProviderDate(snapshot.cancelled_at),
    endedAt: lifecycleStatus === 'CANCELLED' || lifecycleStatus === 'EXPIRED' ? eventAt : null,
    paymentConfirmedAt,
    pastDueEndsAt: parseProviderDate(snapshot.past_due_ends_at),
    trialEnd,
    lastEventType: eventType,
    lastEventAt: eventAt,
    lastEventPriority: getBillingEventPriority(eventType),
    metadata: (snapshot.metadata ?? null) as any,
  };
}

async function applySubscriptionSnapshot({
  config,
  workspaceId,
  snapshot,
  eventType,
  eventAt,
}: {
  config: BillingConfig | null;
  workspaceId: string;
  snapshot: DodoSubscriptionSnapshot;
  eventType: string;
  eventAt: Date;
}): Promise<'processed' | 'ignored' | 'unsupported'> {
  const existing = (await prisma.client.platformSubscription.findUnique({
    where: { workspaceId },
    select: {
      providerSubscriptionId: true,
      providerCustomerId: true,
      planId: true,
      productId: true,
      lifecycleStatus: true,
      paymentConfirmedAt: true,
      lastEventAt: true,
      lastEventPriority: true,
    },
  })) as ExistingLifetimeSubscription | null;

  if (
    existing &&
    !isNewerBillingEvent(
      { eventAt, eventType },
      { lastEventAt: existing.lastEventAt, lastEventPriority: existing.lastEventPriority },
    )
  ) {
    return 'ignored';
  }

  const data = buildSubscriptionData({
    config,
    workspaceId,
    snapshot,
    eventType,
    eventAt,
    existing,
  });

  if (!data) {
    return 'unsupported';
  }

  await prisma.client.$transaction([
    prisma.client.platformSubscription.upsert({
      where: { workspaceId },
      create: data,
      update: data,
    }),
    prisma.client.billingCustomer.upsert({
      where: { workspaceId },
      create: {
        workspaceId,
        providerName: 'dodo',
        providerCustomerId: snapshot.customer.customer_id,
        email: snapshot.customer.email ?? '',
      },
      update: {
        providerCustomerId: snapshot.customer.customer_id,
        ...(snapshot.customer.email ? { email: snapshot.customer.email } : {}),
      },
    }),
    prisma.client.workspace.update({
      where: { id: workspaceId },
      data: {
        planId: data.planId,
        subscriptionStatus: data.lifecycleStatus,
      },
    }),
  ]);

  return 'processed';
}

async function applyAddOnSnapshot({
  config,
  workspaceId,
  snapshot,
  eventType,
  eventAt,
}: {
  config: BillingConfig | null;
  workspaceId: string;
  snapshot: DodoSubscriptionSnapshot;
  eventType: string;
  eventAt: Date;
}): Promise<'processed' | 'ignored' | 'unsupported'> {
  const product = resolveBillingProduct(config, getString(snapshot.product_id));

  if (!product || product.kind !== 'addon') {
    return 'unsupported';
  }

  const metadataAddOnId = getMetadataString(snapshot.metadata, 'addOnId');

  if (metadataAddOnId && metadataAddOnId !== product.addOnId) {
    return 'unsupported';
  }

  const [workspaceSubscription, existing, paidInvoice] = await Promise.all([
    prisma.client.platformSubscription.findUnique({
      where: { workspaceId },
      select: { lifecycleStatus: true, paymentConfirmedAt: true },
    }),
    prisma.client.workspaceAddOn.findUnique({
      where: {
        workspaceId_addOnId: { workspaceId, addOnId: product.addOnId },
      },
      select: {
        workspaceId: true,
        addOnId: true,
        providerSubscriptionId: true,
        productId: true,
        amountCents: true,
        purchasedAt: true,
        lastEventAt: true,
        lastEventPriority: true,
      },
    }),
    prisma.client.billingInvoice.findFirst({
      where: {
        workspaceId,
        providerName: 'dodo',
        providerSubscriptionId: snapshot.subscription_id,
        status: 'paid',
        paidAt: { not: null },
      },
      orderBy: { paidAt: 'desc' },
      select: { paidAt: true },
    }),
  ]);

  const hasLifetimePlan = billingSubscriptionHasAccess({
    lifecycleStatus: workspaceSubscription?.lifecycleStatus,
    paymentConfirmedAt: workspaceSubscription?.paymentConfirmedAt,
  });

  if (!hasLifetimePlan) {
    return 'ignored';
  }

  if (
    existing &&
    !isNewerBillingEvent(
      { eventAt, eventType },
      { lastEventAt: existing.lastEventAt, lastEventPriority: existing.lastEventPriority },
    )
  ) {
    return 'ignored';
  }

  const providerStatus = snapshot.status.toLowerCase();
  const terminal =
    eventType === 'subscription.cancelled' ||
    eventType === 'subscription.expired' ||
    providerStatus === 'cancelled' ||
    providerStatus === 'expired' ||
    providerStatus === 'failed';
  const paid = eventType === 'subscription.renewed' || Boolean(paidInvoice);
  const active = !terminal && paid && providerStatus !== 'paused' && providerStatus !== 'on_hold';

  // `subscription.active` only authorises a mandate. Wait for the charge before
  // granting billable capacity.
  if (!active && !terminal) {
    return 'ignored';
  }

  const addOn = getAddOnOrNull(product.addOnId);

  if (!addOn) {
    return 'unsupported';
  }

  const productData = {
    workspaceId,
    addOnId: product.addOnId,
    providerName: 'dodo' as const,
    providerSubscriptionId: snapshot.subscription_id,
    productId: product.productId,
    status: active ? 'active' : 'cancelled',
    amountCents: Math.max(
      0,
      Math.round(getNumber(snapshot.recurring_pre_tax_amount) ?? addOn.priceCents),
    ),
    currency: getString(snapshot.currency) ?? 'USD',
    lastEventAt: eventAt,
    lastEventPriority: getBillingEventPriority(eventType),
  };

  await prisma.client.$transaction([
    prisma.client.workspaceAddOn.upsert({
      where: {
        workspaceId_addOnId: { workspaceId, addOnId: product.addOnId },
      },
      create: {
        ...productData,
        purchasedAt: existing?.purchasedAt ?? paidInvoice?.paidAt ?? eventAt,
        cancelledAt: active ? null : eventAt,
      },
      update: {
        ...productData,
        cancelledAt: active ? null : eventAt,
      },
    }),
  ]);

  return 'processed';
}

function buildInvoiceOperations({
  workspaceId,
  snapshot,
  eventType,
}: {
  workspaceId: string;
  snapshot: DodoPaymentSnapshot;
  eventType: string;
}): Prisma.PrismaPromise<unknown>[] {
  const invoiceId = getString(snapshot.invoice_id) ?? getString(snapshot.payment_id);

  if (!invoiceId) {
    return [];
  }

  const paid = eventType === 'payment.succeeded';
  const issuedAt = parseProviderDate(snapshot.created_at) ?? new Date();

  return [
    prisma.client.billingInvoice.upsert({
      where: {
        providerName_providerInvoiceId: {
          providerName: 'dodo',
          providerInvoiceId: invoiceId,
        },
      },
      create: {
        workspaceId,
        providerName: 'dodo',
        providerInvoiceId: invoiceId,
        providerPaymentId: getString(snapshot.payment_id),
        providerSubscriptionId: getString(snapshot.subscription_id),
        status: paid ? 'paid' : (getString(snapshot.status) ?? 'open'),
        currency: getString(snapshot.currency) ?? 'USD',
        amountCents: Math.max(0, Math.round(getNumber(snapshot.total_amount) ?? 0)),
        periodStart: null,
        periodEnd: null,
        issuedAt,
        paidAt: paid ? issuedAt : null,
        hostedUrl: getString(snapshot.invoice_url),
      },
      update: {
        status: paid ? 'paid' : (getString(snapshot.status) ?? undefined),
        paidAt: paid ? issuedAt : undefined,
        ...(getString(snapshot.subscription_id)
          ? { providerSubscriptionId: getString(snapshot.subscription_id) }
          : {}),
        ...(getString(snapshot.invoice_url) ? { hostedUrl: getString(snapshot.invoice_url) } : {}),
      },
    }),
  ];
}

async function buildPaymentEntitlementOperations({
  workspaceId,
  snapshot,
  eventAt,
  purchase,
  config,
}: {
  workspaceId: string;
  snapshot: DodoPaymentSnapshot;
  eventAt: Date;
  purchase: PurchaseMetadata | null;
  config: BillingConfig | null;
}): Promise<Prisma.PrismaPromise<unknown>[]> {
  const operations: Prisma.PrismaPromise<unknown>[] = [];
  const paidAt = parseProviderDate(snapshot.created_at) ?? eventAt;
  const amountCents = Math.max(0, Math.round(getNumber(snapshot.total_amount) ?? 0));
  const customerId = getString(snapshot.customer?.customer_id);

  if (purchase && paymentMatchesPurchase(purchase, snapshot)) {
    if (purchase.kind === 'plan' || purchase.kind === 'upgrade') {
      const existing = (await prisma.client.platformSubscription.findUnique({
        where: { workspaceId },
        select: {
          providerSubscriptionId: true,
          providerCustomerId: true,
          planId: true,
          productId: true,
          lifecycleStatus: true,
          paymentConfirmedAt: true,
          lastEventAt: true,
          lastEventPriority: true,
        },
      })) as ExistingLifetimeSubscription | null;

      const targetPlanId = purchase.kind === 'plan' ? purchase.planId : purchase.toPlanId;
      const alreadyOwnsPlan =
        existing?.lifecycleStatus === 'LIFETIME' &&
        isPlanId(existing.planId) &&
        planRank(existing.planId) >= planRank(targetPlanId);
      const validUpgrade =
        purchase.kind !== 'upgrade' ||
        (isPlanId(existing?.planId) &&
          existing.lifecycleStatus === 'LIFETIME' &&
          existing.planId === purchase.fromPlanId &&
          planRank(purchase.toPlanId) > planRank(purchase.fromPlanId));

      if (!alreadyOwnsPlan && validUpgrade) {
        const data = {
          workspaceId,
          providerName: 'dodo' as const,
          providerSubscriptionId:
            existing?.providerSubscriptionId ?? `one_time_${snapshot.payment_id}`,
          providerCustomerId: customerId ?? existing?.providerCustomerId ?? 'unknown',
          planId: targetPlanId,
          productId: existing?.productId ?? null,
          trafficTierIndex: null,
          interval: 'lifetime' as BillingInterval,
          lifecycleStatus: 'LIFETIME' as BillingLifecycleStatus,
          providerStatus: 'succeeded',
          currency: 'USD',
          amountCents,
          currentPeriodStart: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
          canceledAt: null,
          endedAt: null,
          paymentConfirmedAt: paidAt,
          pastDueEndsAt: null,
          trialEnd: null,
          lastEventType: 'payment.succeeded',
          lastEventAt: eventAt,
          lastEventPriority: getBillingEventPriority('payment.succeeded'),
          metadata: (snapshot.metadata ?? null) as any,
        };

        operations.push(
          prisma.client.platformSubscription.upsert({
            where: { workspaceId },
            create: data,
            update: data,
          }),
          prisma.client.workspace.update({
            where: { id: workspaceId },
            data: { planId: targetPlanId, subscriptionStatus: 'LIFETIME' },
          }),
        );

        if (purchase.kind === 'upgrade') {
          operations.push(
            prisma.client.billingSubscriptionChange.create({
              data: {
                workspaceId,
                fromPlanId: purchase.fromPlanId,
                toPlanId: purchase.toPlanId,
                changeType: 'lifetime-upgrade',
                effectiveAt: eventAt,
              },
            }),
          );
        }
      }
    } else if (isAddOnId(purchase.addOnId)) {
      const product = config ? findAddOnProduct(config, purchase.addOnId) : null;

      if (product) {
        const existing = (await prisma.client.workspaceAddOn.findUnique({
          where: {
            workspaceId_addOnId: { workspaceId, addOnId: purchase.addOnId },
          },
          select: {
            workspaceId: true,
            addOnId: true,
            providerSubscriptionId: true,
            productId: true,
            amountCents: true,
            purchasedAt: true,
            lastEventAt: true,
            lastEventPriority: true,
          },
        })) as ExistingAddOn | null;

        const eventOrder = { eventAt, eventType: 'payment.succeeded' };

        if (
          !existing ||
          isNewerBillingEvent(eventOrder, {
            lastEventAt: existing.lastEventAt,
            lastEventPriority: existing.lastEventPriority,
          })
        ) {
          const data = {
            workspaceId,
            addOnId: purchase.addOnId,
            providerName: 'dodo' as const,
            providerSubscriptionId: getString(snapshot.subscription_id) ?? null,
            productId: product.productId,
            status: 'active',
            amountCents,
            currency: 'USD',
            lastEventAt: eventAt,
            lastEventPriority: getBillingEventPriority('payment.succeeded'),
            cancelledAt: null,
          };

          operations.push(
            prisma.client.workspaceAddOn.upsert({
              where: {
                workspaceId_addOnId: { workspaceId, addOnId: purchase.addOnId },
              },
              create: {
                ...data,
                purchasedAt: existing?.purchasedAt ?? paidAt,
              },
              update: data,
            }),
          );
        }
      }
    }
  }

  // A recurring payment with no lifetime purchase metadata only confirms the
  // first charge of an already stored subscription. It never upgrades a plan.
  if (!purchase && snapshot.subscription_id) {
    const subscription = await prisma.client.platformSubscription.findFirst({
      where: {
        workspaceId,
        providerName: 'dodo',
        providerSubscriptionId: snapshot.subscription_id,
      },
      select: {
        paymentConfirmedAt: true,
        lifecycleStatus: true,
        lastEventAt: true,
      },
    });

    if (
      subscription &&
      !subscription.paymentConfirmedAt &&
      subscription.lifecycleStatus !== 'LIFETIME'
    ) {
      const unlock =
        subscription.lifecycleStatus === 'INCOMPLETE' &&
        (!subscription.lastEventAt || eventAt.getTime() >= subscription.lastEventAt.getTime());

      if (unlock) {
        operations.push(
          prisma.client.platformSubscription.update({
            where: { workspaceId },
            data: {
              paymentConfirmedAt: paidAt,
              lifecycleStatus: 'LIFETIME',
              providerStatus: 'active',
              interval: 'lifetime',
            },
          }),
          prisma.client.workspace.update({
            where: { id: workspaceId },
            data: { subscriptionStatus: 'LIFETIME' },
          }),
        );
      }
    }
  }

  if (customerId) {
    operations.push(
      prisma.client.billingCustomer.upsert({
        where: { workspaceId },
        create: {
          workspaceId,
          providerName: 'dodo',
          providerCustomerId: customerId,
          email: getString(snapshot.customer?.email) ?? '',
        },
        update: {
          providerCustomerId: customerId,
          ...(getString(snapshot.customer?.email)
            ? { email: getString(snapshot.customer?.email) }
            : {}),
        },
      }),
    );
  }

  return operations;
}

/** Tell the owner that a platform charge failed. Context B is never involved. */
async function notifyPaymentFailure(workspaceId: string) {
  try {
    const workspace = await prisma.client.workspace.findUnique({
      where: { id: workspaceId },
      select: {
        name: true,
        planId: true,
        platformSubscription: { select: { planId: true } },
        owner: { select: { username: true, deletedAt: true, suspendedAt: true } },
      },
    });

    if (!workspace?.owner?.username || workspace.owner.deletedAt || workspace.owner.suspendedAt) {
      return;
    }

    const plan =
      getPlanOrNull(workspace.platformSubscription?.planId ?? workspace.planId) || getPlan('solo');
    const origin = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

    await sendPaymentFailedEmail({
      to: workspace.owner.username,
      workspaceName: workspace.name,
      planName: plan.name,
      billingUrl: `${origin}/app/settings/billing`,
    });
  } catch (error) {
    logger.warn('billing.payment_failure_email_failed', {
      workspaceId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Process one verified Dodo event. Idempotent by `webhook-id`; the reducers
 * additionally reject older snapshots so out-of-order deliveries converge on
 * the newest state.
 */
export async function processDodoWebhook(
  event: VerifiedDodoEvent,
  config: BillingConfig | null = getBillingConfig(),
): Promise<DodoEventResult> {
  const claimed = await claimEvent(event);

  if (claimed === 'duplicate') {
    return 'duplicate';
  }

  try {
    const payload = event.payload as { data?: DodoSubscriptionSnapshot | DodoPaymentSnapshot };
    const data = payload.data;

    if (!data) {
      await finishEvent(event.id, 'unsupported');
      return 'unsupported';
    }

    if (event.type.startsWith('subscription.')) {
      const snapshot = data as DodoSubscriptionSnapshot;

      if (typeof snapshot.subscription_id !== 'string') {
        await finishEvent(event.id, 'unsupported');
        return 'unsupported';
      }

      const workspaceId = await resolveWorkspaceId({
        metadata: snapshot.metadata,
        providerCustomerId: snapshot.customer?.customer_id,
        providerSubscriptionId: snapshot.subscription_id,
      });

      if (!workspaceId) {
        await finishEvent(event.id, 'unmatched');
        return 'unmatched';
      }

      const isAddOnEvent = getMetadataString(snapshot.metadata, 'purchaseKind') === 'addon';
      const result = isAddOnEvent
        ? await applyAddOnSnapshot({
            config,
            workspaceId,
            snapshot,
            eventType: event.type,
            eventAt: event.timestamp,
          })
        : await applySubscriptionSnapshot({
            config,
            workspaceId,
            snapshot,
            eventType: event.type,
            eventAt: event.timestamp,
          });

      await finishEvent(event.id, result, workspaceId);

      return result;
    }

    if (event.type === 'payment.succeeded' || event.type === 'payment.failed') {
      const snapshot = data as DodoPaymentSnapshot;
      const workspaceId = await resolveWorkspaceId({
        metadata: snapshot.metadata,
        providerCustomerId: snapshot.customer?.customer_id,
        providerSubscriptionId: snapshot.subscription_id,
      });

      if (!workspaceId) {
        await finishEvent(event.id, 'unmatched');
        return 'unmatched';
      }

      const paid = event.type === 'payment.succeeded';
      const purchase = paid ? getPurchaseMetadata(snapshot.metadata) : null;
      const operations = buildInvoiceOperations({ workspaceId, snapshot, eventType: event.type });

      if (paid) {
        operations.push(
          ...(await buildPaymentEntitlementOperations({
            workspaceId,
            snapshot,
            eventAt: event.timestamp,
            purchase,
            config,
          })),
        );
      }

      await prisma.client.$transaction(operations);

      if (event.type === 'payment.failed') {
        await notifyPaymentFailure(workspaceId);
      }

      await finishEvent(event.id, 'processed', workspaceId);

      return 'processed';
    }

    await finishEvent(event.id, 'unsupported');
    return 'unsupported';
  } catch (error) {
    await finishEvent(
      event.id,
      'failed',
      null,
      error instanceof Error ? error.message.slice(0, 500) : 'Unknown error',
    );

    throw error;
  }
}

export interface WorkspaceBillingState {
  configured: boolean;
  provider: 'dodo';
  subscription: {
    planId: PlanId;
    interval: BillingInterval;
    lifecycleStatus: BillingLifecycleStatus;
    providerStatus: string;
    currency: string;
    amountCents: number;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    trialEnd: string | null;
    active: boolean;
    updatedAt: string;
  } | null;
  addOns: Array<{
    addOnId: string;
    status: string;
    active: boolean;
    amountCents: number;
    currency: string;
    purchasedAt: string;
    cancelledAt: string | null;
  }>;
  invoices: Array<{
    id: string;
    status: string;
    currency: string;
    amountCents: number;
    issuedAt: string;
    paidAt: string | null;
    hostedUrl: string | null;
  }>;
  customer: { email: string } | null;
  /** Non-secret availability so the UI never offers an unconfigured product. */
  availableProducts: BillingProductAvailability[];
}

export async function getWorkspaceBillingState(
  workspaceId: string,
  now: Date = new Date(),
): Promise<WorkspaceBillingState> {
  const [subscription, addOns, invoices, customer] = await Promise.all([
    prisma.client.platformSubscription.findUnique({ where: { workspaceId } }),
    prisma.client.workspaceAddOn.findMany({
      where: { workspaceId },
      orderBy: { purchasedAt: 'desc' },
      take: 24,
    }),
    prisma.client.billingInvoice.findMany({
      where: { workspaceId },
      orderBy: { issuedAt: 'desc' },
      take: 24,
      select: {
        id: true,
        status: true,
        currency: true,
        amountCents: true,
        issuedAt: true,
        paidAt: true,
        hostedUrl: true,
      },
    }),
    prisma.client.billingCustomer.findUnique({
      where: { workspaceId },
      select: { email: true },
    }),
  ]);

  const config = getBillingConfig();

  return {
    configured: Boolean(config),
    provider: 'dodo',
    subscription: subscription
      ? {
          planId: isPlanId(subscription.planId) ? subscription.planId : 'solo',
          interval: subscription.interval === 'monthly' ? 'monthly' : 'lifetime',
          lifecycleStatus: subscription.lifecycleStatus as BillingLifecycleStatus,
          providerStatus: subscription.providerStatus,
          currency: subscription.currency,
          amountCents: subscription.amountCents,
          currentPeriodStart: subscription.currentPeriodStart?.toISOString() ?? null,
          currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          trialEnd: subscription.trialEnd?.toISOString() ?? null,
          active: billingSubscriptionHasAccess(
            {
              lifecycleStatus: subscription.lifecycleStatus,
              cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
              currentPeriodEnd: subscription.currentPeriodEnd,
              paymentConfirmedAt: subscription.paymentConfirmedAt,
              pastDueEndsAt: subscription.pastDueEndsAt,
            },
            now,
          ),
          updatedAt: subscription.updatedAt.toISOString(),
        }
      : null,
    addOns: addOns.map(addOn => ({
      addOnId: addOn.addOnId,
      status: addOn.status,
      active: addOn.status === 'active',
      amountCents: addOn.amountCents,
      currency: addOn.currency,
      purchasedAt: addOn.purchasedAt.toISOString(),
      cancelledAt: addOn.cancelledAt?.toISOString() ?? null,
    })),
    invoices: invoices.map(invoice => ({
      id: invoice.id,
      status: invoice.status,
      currency: invoice.currency,
      amountCents: invoice.amountCents,
      issuedAt: invoice.issuedAt.toISOString(),
      paidAt: invoice.paidAt?.toISOString() ?? null,
      hostedUrl: invoice.hostedUrl,
    })),
    customer: customer ? { email: customer.email } : null,
    availableProducts:
      config?.products.map(product => {
        if (product.kind === 'plan') {
          return { kind: 'plan', planId: product.planId };
        }

        if (product.kind === 'upgrade') {
          return {
            kind: 'upgrade',
            fromPlanId: product.fromPlanId,
            toPlanId: product.toPlanId,
          };
        }

        return { kind: 'addon', addOnId: product.addOnId };
      }) ?? [],
  };
}
