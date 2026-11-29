import { z } from 'zod';
import {
  findBillingProduct,
  getBillingConfig,
  type BillingPurchase,
} from '@/features/billing/server/provider';
import { mapProviderError } from '@/features/billing/server/provider-error';
import { getDodoBillingProvider } from '@/features/billing/server/providers/dodo';
import { billingSubscriptionHasAccess } from '@/lib/billing-lifecycle';
import { getPublicOrigin } from '@/lib/get-base-url';
import { isAddOnId, isPlanId, planRank } from '@/lib/plans';
import prisma from '@/lib/prisma';
import { consumeRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { parseRequest } from '@/lib/request';
import { badRequest, forbidden, json, serviceUnavailable, tooManyRequests } from '@/lib/response';
import { requireWorkspaceAccess } from '@/lib/workspace-auth';
import { recordAuditEvent } from '@/queries/prisma';

const schema = z.strictObject({
  workspaceId: z.uuid(),
  purchase: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('plan'), planId: z.enum(['solo', 'studio', 'agency']) }),
    z.strictObject({
      kind: z.literal('upgrade'),
      fromPlanId: z.enum(['solo', 'studio', 'agency']),
      toPlanId: z.enum(['solo', 'studio', 'agency']),
    }),
    z.strictObject({ kind: z.literal('addon'), addOnId: z.string().min(1) }),
  ]),
});

function purchaseLabel(purchase: BillingPurchase): string {
  if (purchase.kind === 'plan') {
    return purchase.planId;
  }

  if (purchase.kind === 'upgrade') {
    return `${purchase.fromPlanId}-to-${purchase.toPlanId}`;
  }

  return purchase.addOnId;
}

/**
 * Start a platform checkout. The redirect never activates anything: entitlement
 * is written only when Dodo confirms payment by signed webhook.
 *
 * Plans and tier upgrades are one-time products; add-ons are separate monthly
 * subscriptions. A missing exact product is a hard 400, never a cheaper
 * fallback.
 */
export async function POST(request: Request) {
  const { auth, body, error } = await parseRequest(request, schema);

  if (error) {
    return error();
  }

  const access = await requireWorkspaceAccess(auth.user, body.workspaceId, 'OWNER');

  if (!access) {
    return forbidden({
      code: 'billing-owner-required',
      message: 'Only the workspace owner can manage billing.',
    });
  }

  const rateLimit = await consumeRateLimit({
    key: rateLimitKey('billing-checkout:workspace', body.workspaceId),
    limit: 20,
    windowSeconds: 600,
  });

  if (!rateLimit.allowed) {
    return tooManyRequests(
      {
        code: 'billing-checkout-rate-limited',
        message: 'Too many checkout attempts. Wait a moment and try again.',
      },
      rateLimit.retryAfterSeconds,
    );
  }

  const config = getBillingConfig();

  if (!config) {
    return serviceUnavailable({
      code: 'billing-not-configured',
      message: 'Platform billing is not configured yet.',
    });
  }

  const purchase = body.purchase as BillingPurchase;

  if (
    (purchase.kind === 'plan' && !isPlanId(purchase.planId)) ||
    (purchase.kind === 'upgrade' &&
      (!isPlanId(purchase.fromPlanId) || !isPlanId(purchase.toPlanId))) ||
    (purchase.kind === 'addon' && !isAddOnId(purchase.addOnId))
  ) {
    return badRequest({
      code: 'billing-purchase-invalid',
      message: 'That purchase is not available.',
    });
  }

  const product = findBillingProduct(config, purchase);

  if (!product) {
    return badRequest({
      code: 'billing-price-unavailable',
      message: `No provider price is configured for ${purchaseLabel(purchase)}.`,
    });
  }

  const [existing, activeAddOn] = await Promise.all([
    prisma.client.platformSubscription.findUnique({
      where: { workspaceId: body.workspaceId },
      select: {
        lifecycleStatus: true,
        planId: true,
        paymentConfirmedAt: true,
      },
    }),
    purchase.kind === 'addon'
      ? prisma.client.workspaceAddOn.findUnique({
          where: {
            workspaceId_addOnId: { workspaceId: body.workspaceId, addOnId: purchase.addOnId },
          },
          select: { status: true },
        })
      : Promise.resolve(null),
  ]);

  const paid = existing
    ? billingSubscriptionHasAccess({
        lifecycleStatus: existing.lifecycleStatus,
        paymentConfirmedAt: existing.paymentConfirmedAt,
      })
    : false;

  if (purchase.kind === 'plan' && paid) {
    return badRequest({
      code: 'subscription-exists',
      message: 'This workspace already owns a lifetime plan. Use a tier upgrade instead.',
    });
  }

  if (purchase.kind === 'upgrade') {
    if (!paid || !isPlanId(existing?.planId)) {
      return badRequest({
        code: 'subscription-missing',
        message: 'A confirmed lifetime plan is required before upgrading.',
      });
    }

    if (
      existing.planId !== purchase.fromPlanId ||
      planRank(purchase.toPlanId) <= planRank(purchase.fromPlanId)
    ) {
      return badRequest({
        code: 'upgrade-invalid',
        message: 'Only a paid upgrade to a higher lifetime tier is allowed.',
      });
    }
  }

  if (purchase.kind === 'addon') {
    if (!paid) {
      return badRequest({
        code: 'subscription-missing',
        message: 'A confirmed lifetime plan is required before buying an add-on.',
      });
    }

    if (activeAddOn?.status === 'active') {
      return badRequest({
        code: 'addon-already-active',
        message: 'This capacity add-on is already active on the workspace.',
      });
    }
  }

  const user = await prisma.client.user.findUnique({
    where: { id: auth.user.id },
    select: { username: true, displayName: true },
  });

  if (!user?.username) {
    return badRequest({
      code: 'billing-email-required',
      message: 'Add a valid account email before starting checkout.',
    });
  }

  const customer = await prisma.client.billingCustomer.findUnique({
    where: { workspaceId: body.workspaceId },
    select: { providerCustomerId: true },
  });

  const origin = getPublicOrigin(request);
  const provider = getDodoBillingProvider(config);
  const destination = encodeURIComponent('/app/settings/billing');

  try {
    const session = await provider.createCheckout({
      workspaceId: body.workspaceId,
      purchase,
      productId: product.productId,
      customer: {
        providerCustomerId: customer?.providerCustomerId,
        email: user.username,
        name: user.displayName,
      },
      successUrl: `${origin}/app?checkout=success&returnUrl=${destination}`,
      cancelUrl: `${origin}/app?checkout=cancelled&returnUrl=${destination}`,
    });

    await recordAuditEvent({
      auth,
      request,
      eventType: 'billing.checkout.created',
      resourceType: 'workspace',
      resourceId: body.workspaceId,
      metadata: {
        purchaseKind: purchase.kind,
        purchase: purchaseLabel(purchase),
        provider: 'dodo',
      },
    });

    return json({ url: session.url, sessionId: session.sessionId });
  } catch (cause) {
    return mapProviderError({
      cause,
      event: 'billing.checkout.failed',
      fields: {
        workspaceId: body.workspaceId,
        purchaseKind: purchase.kind,
        purchase: purchaseLabel(purchase),
      },
    });
  }
}
