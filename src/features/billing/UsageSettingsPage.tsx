'use client';

import { useQuery } from '@tanstack/react-query';
import Link from '@/components/common/Link';
import {
  SettingsActions,
  SettingsButton,
  SettingsGrid,
  SettingsHeader,
  SettingsMeter,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsSeparator,
} from '@/components/common/SettingsUI';
import { useApi } from '@/components/hooks';
import { BillingSubscriptionPanel } from '@/features/billing/components/BillingSubscriptionPanel';
import { useActiveWorkspace } from '@/features/workspaces/hooks/useActiveWorkspace';
import {
  type AddOnId,
  applyAddOnsToPlan,
  formatEvents,
  formatUsd,
  getPlan,
  getPlanOrNull,
  isAddOnId,
} from '@/lib/plans';
import type { UsageMeter } from '@/lib/usage';

interface WorkspaceUsageResponse {
  workspaceId: string;
  role: string;
  planId: string | null;
  plan: {
    id: string;
    name: string;
    priceCents?: number;
    currency?: string;
    websiteLimit: number;
    memberLimit: number;
    eventsPerMonth: number;
    retentionDays: number;
    replaySessionsPerMonth: number;
    features: readonly string[];
  };
  addOnIds?: readonly string[];
  addOns?: readonly { addOnId?: string; active?: boolean; status?: string }[];
  setup: boolean;
  active: boolean;
  resetAt: string;
  events: UsageMeter;
  replays: UsageMeter;
  websites: { used: number; limit: number };
  members: { used: number; limit: number };
}

type MeterTone = 'default' | 'good' | 'warn' | 'danger';

const STATUS_COPY: Record<UsageMeter['status'], { label: string; tone: MeterTone }> = {
  ok: { label: 'Healthy', tone: 'good' },
  warning: { label: '80% used', tone: 'warn' },
  grace: { label: 'Grace period', tone: 'warn' },
  limit: { label: 'Ingestion paused', tone: 'danger' },
};

function formatNumber(value: number) {
  return new Intl.NumberFormat('en-US').format(Math.max(0, Math.round(value)));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value));
}

function activeAddOnIdsFor(usage: WorkspaceUsageResponse): AddOnId[] {
  const ids: string[] = [...(usage.addOnIds ?? [])];

  for (const addOn of usage.addOns ?? []) {
    if (
      addOn?.addOnId &&
      (addOn.active === true || addOn.status === 'ACTIVE' || addOn.status === 'LIFETIME')
    ) {
      ids.push(addOn.addOnId);
    }
  }

  return [...new Set(ids)].filter(isAddOnId);
}

export function UsageBar({
  label,
  meter,
  unit,
}: {
  label: string;
  meter: UsageMeter;
  unit: string;
}) {
  const status = STATUS_COPY[meter.status];
  const description = meter.included
    ? meter.status === 'limit'
      ? 'Billable ingestion is paused until the period resets. Your dashboard and exports still work.'
      : meter.status === 'grace'
        ? `Allowance reached. ${formatNumber(Math.max(0, meter.hardLimit - meter.used))} grace ${unit} left before ingestion pauses.`
        : `${formatNumber(meter.remaining)} ${unit} remaining before the 100% notice.`
    : 'Replay needs a lifetime plan that includes it, or the replay add-on.';

  return (
    <SettingsMeter
      label={label}
      value={meter.included ? Math.min(meter.used, meter.limit) : 0}
      max={meter.included ? meter.limit : 1}
      valueText={
        meter.included
          ? `${formatNumber(meter.used)} / ${formatNumber(meter.limit)} ${unit}`
          : 'Not included in this plan'
      }
      description={description}
      status={meter.included ? status.label : 'Upgrade required'}
      tone={meter.included ? status.tone : 'warn'}
    />
  );
}

export function UsageSettingsPage() {
  const { get } = useApi();
  const { workspaceId, activeWorkspace, isLoading: workspaceLoading } = useActiveWorkspace();

  const usageQuery = useQuery({
    queryKey: ['workspace-usage', workspaceId],
    queryFn: () => get(`/workspaces/${workspaceId}/usage`) as Promise<WorkspaceUsageResponse>,
    enabled: Boolean(workspaceId),
    refetchOnWindowFocus: true,
  });

  if (workspaceLoading) {
    return <p style={{ color: 'var(--text-muted)', margin: 0 }}>Loading plan and usage…</p>;
  }

  if (!workspaceId || !activeWorkspace) {
    return (
      <SettingsPage>
        <SettingsHeader
          eyebrow="Workspace"
          title="Plan and usage"
          description="Create or select a workspace to see its plan and usage."
        />
      </SettingsPage>
    );
  }

  if (usageQuery.isLoading) {
    return <p style={{ color: 'var(--text-muted)', margin: 0 }}>Loading plan and usage…</p>;
  }

  if (usageQuery.error || !usageQuery.data) {
    return (
      <SettingsPage>
        <SettingsHeader eyebrow="Workspace" title="Plan and usage" />
        <p style={{ color: 'var(--text-muted)', margin: 0 }}>
          {usageQuery.error instanceof Error
            ? usageQuery.error.message
            : 'Could not load usage for this workspace.'}
        </p>
      </SettingsPage>
    );
  }

  const usage = usageQuery.data;
  const isPaid = usage.active;
  const isSetup = usage.setup;
  const activeAddOns = activeAddOnIdsFor(usage);
  const configuredPlan = getPlanOrNull(usage.plan?.id) ?? getPlan('solo');
  const effectivePlan = applyAddOnsToPlan(configuredPlan, activeAddOns);
  const priceCents = usage.plan?.priceCents ?? configuredPlan.priceCents;

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Workspace"
        title="Plan and usage"
        description="Usage is counted from accepted events only. Bots, rejected requests, duplicates, and performance beacons never consume allowance."
        actions={
          <SettingsButton variant="primary" render={<Link href="/pricing" />}>
            {isSetup ? 'Choose a plan' : 'Compare plans'}
          </SettingsButton>
        }
      />

      <SettingsGrid>
        <SettingsSection title="Current plan">
          <SettingsRow label="Plan" value={configuredPlan.name} />
          <SettingsRow label="Price" value={`${formatUsd(priceCents)} once`} />
          <SettingsRow
            label="Payment"
            value={isPaid ? 'Confirmed · lifetime access' : 'No lifetime payment confirmed'}
          />
          <SettingsRow
            label="Included events"
            value={`${formatEvents(effectivePlan.eventsPerMonth)} / month`}
          />
          <SettingsRow
            label="Usage period"
            value={isSetup ? 'Choose a plan to start' : `Resets ${formatDate(usage.resetAt)}`}
          />
        </SettingsSection>

        <SettingsSection title="Workspace limits">
          <LimitRow label="Websites" used={usage.websites.used} limit={usage.websites.limit} />
          <LimitRow label="Members" used={usage.members.used} limit={usage.members.limit} />
          <SettingsRow label="Retention" value={`${configuredPlan.retentionDays} days`} />
          <SettingsRow
            label="Replay sessions"
            value={
              effectivePlan.replaySessionsPerMonth > 0
                ? `${formatEvents(effectivePlan.replaySessionsPerMonth)} / month`
                : 'Not included'
            }
            description={
              effectivePlan.replayRetentionDays > 0
                ? `${effectivePlan.replayRetentionDays}-day replay retention`
                : 'Session replay is not part of this plan'
            }
          />
          {activeAddOns.length > 0 && (
            <SettingsRow
              label="Add-ons"
              value={activeAddOns.length === 1 ? '1 active' : `${activeAddOns.length} active`}
              description="Add-on capacity is already included in the figures above."
            />
          )}
        </SettingsSection>
      </SettingsGrid>

      <SettingsSection title="Usage this period">
        <UsageBar
          label={isSetup ? 'Billable events (lifetime plan required)' : 'Billable events'}
          meter={usage.events}
          unit="events"
        />
        <SettingsSeparator />
        <UsageBar label="Replay sessions" meter={usage.replays} unit="sessions" />
      </SettingsSection>

      <BillingSubscriptionPanel
        workspaceId={workspaceId}
        role={usage.role}
        currentPlanId={configuredPlan.id}
      />

      <SettingsSection title="What happens next">
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>
          {isSetup
            ? 'Billable ingestion is paused until a lifetime payment is confirmed. Your dashboards, reports, and exported data remain available.'
            : `At 80% you get an in-app notice. At 100% the grace allowance starts. When the grace allowance ends, billable ingestion pauses until ${formatDate(usage.resetAt)}; analytics, reports, and exports stay available and nothing is deleted. There is no automatic overage charge.`}
        </p>
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>
          Need more headroom before the reset? Buy a capacity add-on below or compare lifetime plans
          on the pricing page.
        </p>
        <SettingsActions>
          <SettingsButton render={<Link href="/pricing" />}>Compare plans</SettingsButton>
        </SettingsActions>
      </SettingsSection>
    </SettingsPage>
  );
}

function LimitRow({ label, used, limit }: { label: string; used: number; limit: number }) {
  const remaining = Math.max(0, limit - used);

  return (
    <SettingsRow
      label={label}
      value={
        <span>
          {formatNumber(used)} / {formatNumber(limit)}
          <span
            style={{ color: 'var(--text-muted)' }}
          >{`  ·  ${formatNumber(remaining)} left`}</span>
        </span>
      }
    />
  );
}
