'use client';

import { Button, Column, Grid, Heading, Row, Text, useToast } from '@talivia/react-zen';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useApi } from '@/components/hooks';
import {
  ADD_ON_PRICE_STATUS,
  ADD_ONS,
  type AddOnId,
  applyAddOnsToPlan,
  findPlanUpgrade,
  formatEvents,
  formatUsd,
  getAddOnOrNull,
  getPlan,
  getPlanOrNull,
  PLAN_UPGRADES,
  PLANS,
  type PlanId,
} from '@/lib/plans';

type Purchase =
  | { kind: 'plan'; planId: PlanId }
  | { kind: 'upgrade'; fromPlanId: PlanId; toPlanId: PlanId }
  | { kind: 'addon'; addOnId: AddOnId };

interface BillingSubscription {
  planId?: string;
  active?: boolean;
  status?: string;
  lifecycleStatus?: string;
  amountCents?: number;
  currency?: string;
  purchasedAt?: string;
}

interface BillingAddOn {
  addOnId?: string;
  active?: boolean;
  status?: string;
  amountCents?: number;
  currency?: string;
  cancelledAt?: string | null;
}

interface BillingInvoice {
  id: string;
  status?: string;
  currency?: string;
  amountCents?: number;
  issuedAt?: string;
  paidAt?: string | null;
  hostedUrl?: string | null;
}

interface BillingStateResponse {
  configured?: boolean;
  subscription?: BillingSubscription | null;
  addOns?: readonly BillingAddOn[];
  invoices?: readonly BillingInvoice[];
  customer?: { email?: string } | null;
  availableProducts?: readonly unknown[];
}

const SURFACE = {
  background: 'var(--talivia-card-background)',
  borderColor: 'var(--talivia-card-border)',
  borderRadius: 20,
} as const;

const STATUS_COPY: Record<string, { label: string; color: string; detail: string }> = {
  LIFETIME: {
    label: 'Lifetime',
    color: '#2dbf72',
    detail: 'Paid once. No renewal, period end, or cancellation applies.',
  },
  ACTIVE: { label: 'Active', color: '#2dbf72', detail: 'Paid features are enabled.' },
  PAST_DUE: {
    label: 'Payment past due',
    color: '#f8b84e',
    detail: 'Access continues during the provider grace period.',
  },
  SUSPENDED: {
    label: 'Suspended',
    color: '#ff6b6b',
    detail: 'Paid features are paused until the provider confirms a payment.',
  },
  CANCELLED: { label: 'Cancelled', color: '#f8b84e', detail: 'Paid access is no longer active.' },
  EXPIRED: { label: 'Expired', color: '#ff6b6b', detail: 'The paid term has ended.' },
  INCOMPLETE: {
    label: 'Payment incomplete',
    color: 'var(--text-muted)',
    detail: 'No lifetime payment has been confirmed yet.',
  },
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/** Tolerates both the new descriptor shape and the legacy plan/interval shape. */
function isPurchaseAvailable(
  products: readonly unknown[] | undefined,
  purchase: Purchase,
): boolean {
  if (!products || !Array.isArray(products)) {
    return true;
  }

  return products.some(product => {
    const item = asRecord(product);

    if (!item) {
      return false;
    }

    if (purchase.kind === 'plan') {
      return (
        (item.kind === 'plan' && item.planId === purchase.planId) ||
        (item.planId === purchase.planId &&
          (item.interval === 'lifetime' || item.interval === undefined))
      );
    }

    if (purchase.kind === 'upgrade') {
      return (
        (item.kind === 'upgrade' &&
          item.fromPlanId === purchase.fromPlanId &&
          item.toPlanId === purchase.toPlanId) ||
        (item.planId === purchase.toPlanId &&
          (item.interval === 'lifetime' || item.interval === undefined))
      );
    }

    return (
      (item.kind === 'addon' && item.addOnId === purchase.addOnId) ||
      item.addOnId === purchase.addOnId
    );
  });
}

function purchaseKey(purchase: Purchase): string {
  if (purchase.kind === 'plan') {
    return `plan-${purchase.planId}`;
  }
  if (purchase.kind === 'upgrade') {
    return `upgrade-${purchase.fromPlanId}-${purchase.toPlanId}`;
  }
  return `addon-${purchase.addOnId}`;
}

function formatMoney(cents: number | undefined, currency: string | undefined) {
  if (cents === undefined) {
    return '—';
  }

  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
    }).format(cents / 100);
  } catch {
    return formatUsd(cents);
  }
}

function formatDate(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const date = new Date(value);

  return Number.isNaN(date.valueOf())
    ? null
    : new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

function statusFor(subscription: BillingSubscription | null | undefined) {
  const value = String(
    subscription?.status ??
      subscription?.lifecycleStatus ??
      (subscription?.active ? 'LIFETIME' : 'INCOMPLETE'),
  );

  return (
    STATUS_COPY[value] ?? {
      label: value,
      color: 'var(--text-muted)',
      detail: 'Payment status is managed by the billing provider.',
    }
  );
}

export function BillingSubscriptionPanel({
  workspaceId,
  role,
  currentPlanId,
}: {
  workspaceId: string;
  role: string;
  currentPlanId: string;
}) {
  const { get, post } = useApi();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const billingQuery = useQuery({
    queryKey: ['workspace-billing', workspaceId],
    queryFn: () => get('/billing', { workspaceId }) as Promise<unknown>,
    enabled: Boolean(workspaceId),
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get('checkout');

    if (checkout === 'success') {
      setNotice('Payment received. Access updates after the billing provider confirms it.');
    } else if (checkout === 'cancelled') {
      setNotice('Checkout was cancelled. Nothing was charged.');
    }

    if (checkout) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const billing = (billingQuery.data ?? null) as unknown as BillingStateResponse | null;
  const isOwner = role === 'OWNER';

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setNotice(null);

    try {
      await action();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The billing action failed.');
    } finally {
      setBusy(null);
    }
  }

  async function startPurchase(purchase: Purchase) {
    await run(purchaseKey(purchase), async () => {
      const { url } = (await post('/billing/checkout', {
        workspaceId,
        purchase,
      })) as { url: string };

      window.location.assign(url);
    });
  }

  async function cancelAddOn(addOnId: AddOnId) {
    await run(`cancel-${addOnId}`, async () => {
      await post('/billing/cancel', { workspaceId, addOnId });
      await queryClient.invalidateQueries({ queryKey: ['workspace-billing', workspaceId] });
      await queryClient.invalidateQueries({ queryKey: ['billing-access', workspaceId] });
      toast('Add-on cancelled. It stays active until the end of the paid month.');
    });
  }

  if (billingQuery.isLoading) {
    return <Text color="muted">Loading billing…</Text>;
  }

  if (billingQuery.error || !billing) {
    return (
      <Column gap="2">
        <Heading size="lg">Lifetime plan</Heading>
        <Text color="muted">
          {billingQuery.error instanceof Error
            ? billingQuery.error.message
            : 'Could not load billing for this workspace.'}
        </Text>
      </Column>
    );
  }

  const subscription = billing.subscription ?? null;
  const status = statusFor(subscription);
  const currentPlan =
    getPlanOrNull(subscription?.planId) ?? getPlanOrNull(currentPlanId) ?? getPlan('solo');
  const activeAddOnIds = (billing.addOns ?? []).flatMap(addOn => {
    if (!addOn?.addOnId) {
      return [];
    }

    const isActive =
      addOn.active === true || addOn.status === 'ACTIVE' || addOn.status === 'LIFETIME';
    const id = getAddOnOrNull(addOn.addOnId)?.id;

    return isActive && id ? [id] : [];
  });
  const effectivePlan = applyAddOnsToPlan(currentPlan, activeAddOnIds);
  const hasPaidPlan = Boolean(
    subscription?.active ||
      subscription?.status === 'LIFETIME' ||
      subscription?.status === 'ACTIVE' ||
      subscription?.lifecycleStatus === 'LIFETIME',
  );
  const invoices = billing.invoices ?? [];

  return (
    <Column gap="4">
      <Column gap="1">
        <Heading size="lg">Lifetime plan</Heading>
        <Text color="muted">
          Platform billing is separate from the payment providers you connect to measure your own
          revenue.
        </Text>
      </Column>

      {notice && (
        <div role="status">
          <Text size="sm" style={{ color: 'var(--accent-text)' }}>
            {notice}
          </Text>
        </div>
      )}

      {!billing.configured && (
        <Column border padding="4" gap="2" style={SURFACE}>
          <Text weight="bold">Billing is not connected in this environment.</Text>
          <Text size="sm" color="muted">
            Add the Dodo billing API key, webhook secret, and lifetime product IDs to enable
            checkout. Nothing is charged until billing is configured and a payment is confirmed.
          </Text>
        </Column>
      )}

      {subscription && (
        <Column border padding="4" gap="3" style={SURFACE}>
          <Row justifyContent="space-between" alignItems="baseline" gap="3" wrap="wrap">
            <Column gap="1">
              <Text size="sm" color="muted">
                Current lifetime plan
              </Text>
              <Row alignItems="baseline" gap="2" wrap="wrap">
                <Text size="xl" weight="bold">
                  {currentPlan.name}
                </Text>
                <Text color="muted">
                  {formatUsd(currentPlan.priceCents)}
                  <Text as="span" size="sm" color="muted">
                    {' '}
                    one-time plan price
                  </Text>
                </Text>
              </Row>
              <Text size="sm" color="muted">
                {formatEvents(effectivePlan.eventsPerMonth)} events / month included
                {activeAddOnIds.length > 0 ? ' (including add-ons)' : ''}
              </Text>
              {subscription.amountCents !== undefined &&
                subscription.amountCents !== currentPlan.priceCents && (
                  <Text size="sm" color="muted">
                    Your confirmed payment:{' '}
                    {formatMoney(subscription.amountCents, subscription.currency)}.
                  </Text>
                )}
              {formatDate(subscription.purchasedAt) && (
                <Text size="sm" color="muted">
                  Purchased {formatDate(subscription.purchasedAt)}.
                </Text>
              )}
            </Column>
            <Text size="sm" style={{ color: status.color }}>
              {status.label}
            </Text>
          </Row>
          <Text size="sm" color="muted">
            {status.detail}
          </Text>
        </Column>
      )}

      {isOwner && hasPaidPlan && (
        <Column gap="3">
          <Text weight="bold">Tier upgrades</Text>
          {PLAN_UPGRADES.filter(upgrade => upgrade.fromPlanId === currentPlan.id).length === 0 ? (
            <Text size="sm" color="muted">
              You are on the highest lifetime tier. Add capacity below if you need more headroom.
            </Text>
          ) : (
            <Grid columns={{ base: '1fr', md: 'repeat(2, minmax(0, 1fr))' }} gap="3">
              {PLAN_UPGRADES.filter(upgrade => upgrade.fromPlanId === currentPlan.id).map(offer => {
                const target = getPlan(offer.toPlanId);
                const priceCents =
                  findPlanUpgrade(offer.fromPlanId, offer.toPlanId)?.priceCents ?? offer.priceCents;
                const purchase: Purchase = {
                  kind: 'upgrade',
                  fromPlanId: offer.fromPlanId,
                  toPlanId: offer.toPlanId,
                };
                const available = isPurchaseAvailable(billing.availableProducts, purchase);
                const key = purchaseKey(purchase);

                return (
                  <Column key={key} border padding="4" gap="2" style={SURFACE}>
                    <Row justifyContent="space-between" alignItems="baseline" gap="2">
                      <Text weight="bold">{target.name}</Text>
                      <Text style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {formatUsd(priceCents)} once
                      </Text>
                    </Row>
                    <Text size="sm" color="muted">
                      {target.websiteLimit} websites · {formatEvents(target.eventsPerMonth)}{' '}
                      events/month
                    </Text>
                    <Button
                      variant="primary"
                      isDisabled={!billing.configured || !available || busy !== null}
                      onPress={() => startPurchase(purchase)}
                    >
                      {busy === key
                        ? 'Opening…'
                        : !available
                          ? 'Upgrade not configured'
                          : `Upgrade to ${target.name}`}
                    </Button>
                  </Column>
                );
              })}
            </Grid>
          )}
        </Column>
      )}

      {isOwner && !hasPaidPlan && (
        <Column gap="3">
          <Text weight="bold">Choose a lifetime plan</Text>
          <Grid columns={{ base: '1fr', md: 'repeat(2, minmax(0, 1fr))' }} gap="3">
            {PLANS.map(plan => {
              const purchase: Purchase = { kind: 'plan', planId: plan.id };
              const available = isPurchaseAvailable(billing.availableProducts, purchase);
              const key = purchaseKey(purchase);

              return (
                <Column key={plan.id} border padding="4" gap="2" style={SURFACE}>
                  <Row justifyContent="space-between" alignItems="baseline" gap="2">
                    <Text weight="bold">{plan.name}</Text>
                    <Text style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatUsd(plan.priceCents)} once
                    </Text>
                  </Row>
                  <Text size="sm" color="muted">
                    {plan.websiteLimit} websites · {formatEvents(plan.eventsPerMonth)} events/month
                  </Text>
                  <Button
                    variant="primary"
                    isDisabled={!billing.configured || !available || busy !== null}
                    onPress={() => startPurchase(purchase)}
                  >
                    {busy === key
                      ? 'Opening…'
                      : !available
                        ? 'Plan not configured'
                        : `Choose ${plan.name}`}
                  </Button>
                </Column>
              );
            })}
          </Grid>
        </Column>
      )}

      {isOwner && (
        <Column gap="3">
          <Column gap="1">
            <Text weight="bold">Capacity add-ons</Text>
            <Text size="sm" color="muted">
              {ADD_ON_PRICE_STATUS}: billed monthly alongside your one-time plan. Cancelling an
              add-on never ends lifetime access.
            </Text>
          </Column>
          <Grid columns={{ base: '1fr', md: 'repeat(2, minmax(0, 1fr))' }} gap="3">
            {ADD_ONS.map(addOn => {
              const isActive = activeAddOnIds.includes(addOn.id);
              const purchase: Purchase = { kind: 'addon', addOnId: addOn.id };
              const available = isPurchaseAvailable(billing.availableProducts, purchase);
              const key = purchaseKey(purchase);
              const cancelKey = `cancel-${addOn.id}`;

              return (
                <Column key={addOn.id} border padding="4" gap="2" style={SURFACE}>
                  <Row justifyContent="space-between" alignItems="baseline" gap="2">
                    <Text weight="bold">{addOn.name}</Text>
                    <Text style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatUsd(addOn.priceCents)}
                      <Text as="span" size="sm" color="muted">
                        /mo
                      </Text>
                    </Text>
                  </Row>
                  <Text size="sm" color="muted">
                    {addOn.description}
                  </Text>
                  <Text
                    size="sm"
                    color={isActive ? undefined : 'muted'}
                    style={isActive ? { color: '#2dbf72' } : undefined}
                  >
                    {isActive ? 'Active' : 'Not active'}
                  </Text>
                  <Button
                    variant={isActive ? 'quiet' : 'primary'}
                    isDisabled={!billing.configured || (!isActive && !available) || busy !== null}
                    onPress={() => (isActive ? cancelAddOn(addOn.id) : startPurchase(purchase))}
                  >
                    {isActive
                      ? busy === cancelKey
                        ? 'Cancelling…'
                        : 'Cancel add-on'
                      : busy === key
                        ? 'Opening…'
                        : 'Buy add-on'}
                  </Button>
                </Column>
              );
            })}
          </Grid>
        </Column>
      )}

      <Column gap="2">
        <Text weight="bold">Receipts</Text>
        {invoices.length === 0 ? (
          <Text size="sm" color="muted">
            No receipts yet. One-time purchases and add-on invoices appear here after the billing
            provider issues one.
          </Text>
        ) : (
          <Column gap="2">
            {invoices.map(invoice => (
              <Row
                key={invoice.id}
                justifyContent="space-between"
                alignItems="baseline"
                gap="3"
                wrap="wrap"
                border
                padding="3"
                style={SURFACE}
              >
                <Column gap="1">
                  <Text size="sm">
                    {formatDate(invoice.issuedAt) ?? invoice.issuedAt ?? invoice.id}
                  </Text>
                  <Text size="sm" color="muted">
                    {invoice.status ?? 'issued'}
                  </Text>
                </Column>
                <Row gap="3" alignItems="baseline">
                  <Text style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(invoice.amountCents, invoice.currency)}
                  </Text>
                  {invoice.hostedUrl ? (
                    <a
                      href={invoice.hostedUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: 'var(--accent-text)' }}
                    >
                      View receipt
                    </a>
                  ) : (
                    <Text size="sm" color="muted">
                      No hosted copy
                    </Text>
                  )}
                </Row>
              </Row>
            ))}
          </Column>
        )}
      </Column>
    </Column>
  );
}
