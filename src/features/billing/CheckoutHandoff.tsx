'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BrandMark } from '@/components/brand/BrandMark';
import Link from '@/components/common/Link';
import { useApi } from '@/components/hooks';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';
import { useBillingAccessQuery } from '@/features/billing/hooks/useBillingAccessQuery';
import { useActiveWorkspace } from '@/features/workspaces/hooks/useActiveWorkspace';
import { BRAND } from '@/lib/brand';
import {
  type AddOnId,
  formatEvents,
  formatUsd,
  getAddOn,
  getAddOnOrNull,
  getPlan,
  getPlanOrNull,
  type PlanId,
} from '@/lib/plans';
import styles from './CheckoutHandoff.module.css';

/**
 * The query string may come from the old interval/tier links or from the new
 * lifetime purchase descriptors. Both are accepted here so an old bookmark
 * still lands on the right one-time checkout.
 */
interface CheckoutIntentLike {
  planId?: unknown;
  interval?: unknown;
  tierIndex?: unknown;
  purchase?: unknown;
  fromPlanId?: unknown;
  toPlanId?: unknown;
  addOnId?: unknown;
}

type Purchase =
  | { kind: 'plan'; planId: PlanId }
  | { kind: 'upgrade'; fromPlanId: PlanId; toPlanId: PlanId }
  | { kind: 'addon'; addOnId: AddOnId };

interface AccessLike {
  paid?: boolean;
  requiresPayment?: boolean;
  configured?: boolean;
  availableProducts?: readonly unknown[];
  subscription?: {
    planId?: unknown;
    active?: boolean;
    status?: string;
    lifecycleStatus?: string;
  } | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function resolvePurchase(intent: CheckoutIntentLike): Purchase {
  const purchase = asRecord(intent.purchase);
  const kind = typeof purchase?.kind === 'string' ? purchase.kind : undefined;

  const planId = getPlanOrNull(
    purchase?.planId ?? intent.planId ?? purchase?.toPlanId ?? intent.toPlanId,
  );
  const from = getPlanOrNull(purchase?.fromPlanId ?? intent.fromPlanId);
  const to = getPlanOrNull(purchase?.toPlanId ?? intent.toPlanId ?? intent.planId);
  const addOn = getAddOnOrNull(purchase?.addOnId ?? intent.addOnId);

  if (kind === 'upgrade' && from && to) {
    return { kind: 'upgrade', fromPlanId: from.id, toPlanId: to.id };
  }
  if (kind === 'addon' && addOn) {
    return { kind: 'addon', addOnId: addOn.id };
  }
  if (from && to && (kind === 'upgrade' || (from.id !== to.id && planId?.id === to.id))) {
    return { kind: 'upgrade', fromPlanId: from.id, toPlanId: to.id };
  }
  if (planId) {
    return { kind: 'plan', planId: planId.id };
  }
  if (addOn) {
    return { kind: 'addon', addOnId: addOn.id };
  }

  return { kind: 'plan', planId: 'solo' };
}

function buildReturnPath(purchase: Purchase): string {
  const params = new URLSearchParams();

  if (purchase.kind === 'plan') {
    params.set('plan', purchase.planId);
    params.set('planId', purchase.planId);
  } else if (purchase.kind === 'upgrade') {
    params.set('kind', 'upgrade');
    params.set('fromPlanId', purchase.fromPlanId);
    params.set('toPlanId', purchase.toPlanId);
    params.set('plan', purchase.toPlanId);
    params.set('planId', purchase.toPlanId);
  } else {
    params.set('kind', 'addon');
    params.set('addOnId', purchase.addOnId);
    params.set('addon', purchase.addOnId);
  }

  return `/checkout?${params.toString()}`;
}

/**
 * Structural check so the UI keeps working while the billing API is being
 * migrated to discriminated purchase descriptors.
 */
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

/**
 * The one place every landing-page pricing card lands.
 *
 * Signed-out visitors continue through login; new accounts finish onboarding
 * first. A workspace that already owns the lifetime plan returns to `/app`;
 * upgrades and add-ons go to billing settings. Nothing here activates access:
 * the webhook remains the source of truth.
 */
export function CheckoutHandoff({ intent }: { intent: CheckoutIntentLike }) {
  const router = useRouter();
  const { user, isLoading: authLoading } = useLoginQuery();
  const { workspaces, workspaceId, isLoading: workspacesLoading, save } = useActiveWorkspace();
  const { post } = useApi();
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const startedRef = useRef(false);

  const purchase = useMemo(() => resolvePurchase(intent), [intent]);
  const checkoutPath = useMemo(() => buildReturnPath(purchase), [purchase]);

  const targetWorkspaceId =
    workspaceId ||
    workspaces.find(workspace => workspace.role === 'OWNER')?.id ||
    workspaces[0]?.id ||
    null;
  const access = useBillingAccessQuery(targetWorkspaceId);
  const accessData = (access.data ?? null) as unknown as AccessLike | null;

  const upgrade =
    purchase.kind === 'upgrade'
      ? { from: getPlan(purchase.fromPlanId), to: getPlan(purchase.toPlanId) }
      : null;
  const plan =
    purchase.kind === 'plan'
      ? getPlan(purchase.planId)
      : purchase.kind === 'upgrade'
        ? getPlan(purchase.toPlanId)
        : null;
  const addOn = purchase.kind === 'addon' ? getAddOn(purchase.addOnId) : null;

  const priceCents =
    purchase.kind === 'addon'
      ? (addOn?.priceCents ?? 0)
      : upgrade
        ? Math.max(0, upgrade.to.priceCents - upgrade.from.priceCents)
        : (plan?.priceCents ?? 0);
  const includedEvents = plan?.eventsPerMonth ?? addOn?.eventsPerMonth ?? 0;
  const includedReplays = plan?.replaySessionsPerMonth ?? addOn?.replaySessionsPerMonth ?? 0;
  const title =
    purchase.kind === 'addon'
      ? `${addOn?.name ?? 'Add-on'} · Add-on`
      : upgrade
        ? `${upgrade.from.name} → ${upgrade.to.name} · Lifetime upgrade`
        : `${plan?.name ?? 'Plan'} · Lifetime`;
  const paymentNote =
    purchase.kind === 'addon'
      ? 'Billed monthly as an add-on to your lifetime plan'
      : 'One-time payment · no subscription';

  const currentPlanId = getPlanOrNull(accessData?.subscription?.planId)?.id ?? null;
  const hasPaidAccess = Boolean(
    accessData?.paid ||
      accessData?.subscription?.active ||
      accessData?.subscription?.status === 'LIFETIME' ||
      accessData?.subscription?.lifecycleStatus === 'LIFETIME',
  );

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (!user) {
      window.location.replace(`/login?returnUrl=${encodeURIComponent(checkoutPath)}`);
      return;
    }

    if (user.onboardingRequired) {
      router.replace(`/onboarding?next=${encodeURIComponent(checkoutPath)}`);
      return;
    }

    if (workspacesLoading) {
      return;
    }

    if (!targetWorkspaceId) {
      router.replace(`/onboarding?next=${encodeURIComponent(checkoutPath)}`);
      return;
    }

    if (workspaceId !== targetWorkspaceId) {
      save(targetWorkspaceId);
    }
  }, [
    authLoading,
    checkoutPath,
    router,
    save,
    targetWorkspaceId,
    user,
    workspaceId,
    workspacesLoading,
  ]);

  useEffect(() => {
    if (!accessData || access.isLoading) {
      return;
    }

    // Add-ons are bought on top of a lifetime plan, so an existing paid plan
    // must not short-circuit their checkout.
    if (hasPaidAccess && purchase.kind !== 'addon') {
      const targetPlanId =
        purchase.kind === 'plan'
          ? purchase.planId
          : purchase.kind === 'upgrade'
            ? purchase.toPlanId
            : null;
      router.replace(currentPlanId === targetPlanId ? '/app' : '/app/settings/billing');
      return;
    }

    if (
      !accessData.configured ||
      (purchase.kind !== 'addon' && accessData.requiresPayment === false) ||
      !isPurchaseAvailable(accessData.availableProducts, purchase) ||
      startedRef.current
    ) {
      return;
    }

    startedRef.current = true;
    void startCheckout();
  }, [access.isLoading, accessData, currentPlanId, hasPaidAccess, purchase, router]);

  async function startCheckout() {
    if (!targetWorkspaceId) {
      return;
    }

    setStarting(true);
    setError(null);

    try {
      const { url } = (await post('/billing/checkout', {
        workspaceId: targetWorkspaceId,
        purchase,
      })) as { url: string };

      window.location.assign(url);
    } catch (cause) {
      setStarting(false);
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not start checkout. Please try again in a moment.',
      );
    }
  }

  const unavailable = Boolean(
    accessData?.configured &&
      accessData.availableProducts &&
      !isPurchaseAvailable(accessData.availableProducts, purchase),
  );

  return (
    <main className={styles.page}>
      <ThemeToggle floating />
      <div className={styles.card}>
        <div className={styles.lockup}>
          <BrandMark size={34} alt="" />
          <span>{BRAND.name}</span>
        </div>

        <h1 className={styles.title}>Preparing your checkout</h1>
        <p className={styles.subtitle}>
          Secure one-time checkout is handled by Dodo Payments. Lifetime access starts after the
          payment is confirmed.
        </p>

        <div className={styles.summary}>
          <div className={styles.row}>
            <span>{purchase.kind === 'addon' ? 'Add-on' : 'Plan'}</span>
            <strong>{title}</strong>
          </div>
          <div className={styles.row}>
            <span>{purchase.kind === 'addon' ? 'Added capacity' : 'Included traffic'}</span>
            <strong>
              {includedEvents > 0 ? `${formatEvents(includedEvents)} events / month` : '—'}
              {includedReplays > 0 ? ` · ${formatEvents(includedReplays)} replays / month` : ''}
            </strong>
          </div>
          <div className={styles.row}>
            <span>Price</span>
            <span className={styles.price}>
              {formatUsd(priceCents)}
              {purchase.kind === 'addon' && (
                <span style={{ fontSize: 12, fontWeight: 600 }}> /mo</span>
              )}
            </span>
          </div>
          <div className={styles.row}>
            <span>Payment</span>
            <strong>{paymentNote}</strong>
          </div>
        </div>

        {error && (
          <div className={styles.error} role="alert">
            {error}
          </div>
        )}

        {unavailable && (
          <div className={styles.error} role="alert">
            This product is not available for your workspace. Choose another option on the pricing
            page.
          </div>
        )}

        {!accessData?.configured && !access.isLoading && !access.isError && (
          <div className={styles.error} role="alert">
            Payments are temporarily unavailable. Nothing has been charged. Please try again later
            or contact {BRAND.supportEmail}.
          </div>
        )}

        {access.isError && (
          <div className={styles.error} role="alert">
            We could not verify your workspace. Refresh the page or contact {BRAND.supportEmail}.
          </div>
        )}

        {starting && !error && (
          <span className={styles.spinnerRow}>
            <span className={styles.spinner} aria-hidden="true" />
            Opening Dodo Payments…
          </span>
        )}

        {(error || unavailable || (!accessData?.configured && !access.isLoading)) && (
          <div className={styles.actions}>
            {!unavailable && error && (
              <button
                type="button"
                className={styles.primary}
                onClick={() => {
                  startedRef.current = true;
                  void startCheckout();
                }}
              >
                Try again
              </button>
            )}
            <Link href="/pricing" className={styles.secondary}>
              Back to pricing
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}
