'use client';

import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import Link from '@/components/common/Link';
import { useApi, useNavigation } from '@/components/hooks';
import {
  ArrowUpRight,
  CreditCard,
  Internet as Globe2,
  Lock,
  Network,
  User as UserRound,
  Group as Users,
} from '@/components/icons';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';
import { useWebsiteOverviewQuery } from '@/features/portfolio/hooks/useWebsiteOverviewQuery';
import { useActiveWorkspace } from '@/features/workspaces/hooks/useActiveWorkspace';
import { BRAND } from '@/lib/brand';
import { getPlanOrNull } from '@/lib/plans';
import type { UsageMeter } from '@/lib/usage';
import styles from '@/components/common/Settings.module.css';

interface WorkspaceUsageResponse {
  planId: string | null;
  subscriptionStatus: string;
  resetAt: string;
  events: UsageMeter;
  replays: UsageMeter;
  websites: { used: number; limit: number };
  members: { used: number; limit: number };
}

function formatPercent(meter: UsageMeter) {
  return meter.included ? `${Math.round(meter.percent)}%` : 'Not included';
}

function formatNumber(value: number) {
  return new Intl.NumberFormat('en-US').format(Math.max(0, Math.round(value)));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value));
}

function statusTone(status?: UsageMeter['status']) {
  if (!status) return undefined;
  if (status === 'ok') return 'good';
  if (status === 'warning' || status === 'grace' || status === 'limit') return 'warn';
  return undefined;
}

function SettingsCard({
  href,
  icon,
  title,
  detail,
  status,
  statusToneValue,
  action = 'Open',
}: {
  href: string;
  icon: ReactNode;
  title: string;
  detail: string;
  status: string;
  statusToneValue?: 'good' | 'warn';
  action?: string;
}) {
  return (
    <Link href={href} className={styles.card}>
      <div className={styles.cardHeader}>
        <span className={styles.iconWrap} aria-hidden="true">
          {icon}
        </span>
        <span className={styles.cardArrow} aria-hidden="true">
          <ArrowUpRight />
        </span>
      </div>
      <div className={styles.cardBody}>
        <h3 className={styles.cardTitle}>{title}</h3>
        <p className={styles.cardDetail}>{detail}</p>
      </div>
      <div className={styles.cardFooter}>
        <span className={styles.cardStatus}>
          <span className={styles.cardStatusDot} data-tone={statusToneValue} aria-hidden="true" />
          <span className={styles.cardStatusText}>{status}</span>
        </span>
        <span className={styles.cardAction}>{action}</span>
      </div>
    </Link>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.statDetail}>{detail}</span>
    </div>
  );
}

export function SettingsHomePage() {
  const { get } = useApi();
  const { renderUrl } = useNavigation();
  const { user } = useLoginQuery();
  const { activeWorkspace, workspaceId, isLoading: workspaceLoading } = useActiveWorkspace();
  const { data: websitesData } = useWebsiteOverviewQuery();

  const usageQuery = useQuery({
    queryKey: ['workspace-usage', workspaceId],
    queryFn: () => get(`/workspaces/${workspaceId}/usage`) as Promise<WorkspaceUsageResponse>,
    enabled: Boolean(workspaceId),
    refetchOnWindowFocus: true,
  });

  if (workspaceLoading) {
    return <p style={{ color: 'var(--text-muted)', margin: 0 }}>Loading settings…</p>;
  }

  if (!workspaceId || !activeWorkspace) {
    return (
      <div className={styles.page}>
        <section className={styles.hero}>
          <div className={styles.heroTop}>
            <div>
              <p className={styles.heroEyebrow}>
                <span className={styles.heroEyebrowDot} aria-hidden="true" />
                Settings
              </p>
              <h1 className={styles.heroTitle}>Workspace settings</h1>
              <p className={styles.heroDescription}>
                Create or select a workspace to see its plan, websites, integrations, and account
                state.
              </p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  const plan = getPlanOrNull(activeWorkspace.planId);
  const usage = usageQuery.data;
  const websiteCount = websitesData?.data?.length ?? usage?.websites.used ?? 0;
  const memberCount = usage?.members.used;
  const eventStatus = usage ? formatPercent(usage.events) : 'Loading';
  const eventTone = statusTone(usage?.events.status);
  const resetLabel = usage?.resetAt ? `Resets ${formatDate(usage.resetAt)}` : 'Usage period';

  return (
    <div className={styles.page}>
      <section className={styles.hero} aria-labelledby="settings-overview-title">
        <div className={styles.heroTop}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
            <p className={styles.heroEyebrow}>
              <span className={styles.heroEyebrowDot} aria-hidden="true" />
              Control center
            </p>
            <h1 id="settings-overview-title" className={styles.heroTitle}>
              {activeWorkspace.name}
            </h1>
            <p className={styles.heroDescription}>
              Manage the workspace, sites, revenue integrations, plan, and account security in{' '}
              {BRAND.name}. Use the top navigation to switch workspaces.
            </p>
          </div>
          <div className={styles.planBadge} aria-label="Current plan">
            <span className={styles.planBadgeLabel}>Plan</span>
            <span className={styles.planBadgeValue}>{plan?.name ?? 'Not selected'}</span>
          </div>
        </div>

        <div className={styles.stats} aria-label="Workspace summary">
          <Stat
            label="Websites"
            value={formatNumber(websiteCount)}
            detail={
              usage
                ? `${formatNumber(usage.websites.used)} / ${formatNumber(usage.websites.limit)} used`
                : 'In this workspace'
            }
          />
          <Stat
            label="Members"
            value={memberCount === undefined ? '—' : formatNumber(memberCount)}
            detail={
              usage
                ? `${formatNumber(usage.members.used)} / ${formatNumber(usage.members.limit)} used`
                : 'Workspace access'
            }
          />
          <Stat
            label="Events"
            value={eventStatus}
            detail={usage?.events.included ? 'Billable allowance used' : 'Allowance status'}
          />
          <Stat
            label="Period"
            value={usage?.resetAt ? formatDate(usage.resetAt) : '—'}
            detail={resetLabel}
          />
        </div>
      </section>

      <div className={styles.sectionHeader}>
        <div>
          <h2 className={styles.sectionTitle}>Settings areas</h2>
          <p className={styles.sectionDescription}>
            Configuration for your workspace, data sources, and account.
          </p>
        </div>
      </div>

      <div className={styles.grid}>
        <SettingsCard
          href={renderUrl('/app/settings/workspace', false)}
          icon={<Users />}
          title="Workspace"
          detail="Members, roles, invitations, and the workspace identity your team shares."
          status={
            usage
              ? `${formatNumber(usage.members.used)} / ${formatNumber(usage.members.limit)} members`
              : activeWorkspace.subscriptionStatus
          }
          statusToneValue="good"
          action="Manage"
        />

        <SettingsCard
          href={renderUrl('/app/settings/billing', false)}
          icon={<CreditCard />}
          title="Plan and usage"
          detail="Plan allowances, billing period, and billable ingestion health."
          status={usage ? `Events ${eventStatus} used` : 'Usage loading'}
          statusToneValue={eventTone}
          action="View plan"
        />

        <SettingsCard
          href={renderUrl('/app/settings/websites', false)}
          icon={<Globe2 />}
          title="Websites"
          detail="Sites in this workspace, tracker setup, and website-level configuration."
          status={`${formatNumber(websiteCount)} website${websiteCount === 1 ? '' : 's'}`}
          statusToneValue="good"
          action="Manage"
        />

        <SettingsCard
          href={renderUrl('/app/settings/integrations', false)}
          icon={<Network />}
          title="Integrations"
          detail="Connect payment providers so revenue can be attributed to traffic sources."
          status="Stripe, Dodo, Lemon Squeezy, Polar, Yolfi"
          action="Review"
        />

        <SettingsCard
          href={renderUrl('/app/settings/security', false)}
          icon={<Lock />}
          title="Security"
          detail="Sign-in, email verification, account deletion, and platform admin controls."
          status={user?.emailVerifiedAt ? 'Email verified' : 'Email not verified'}
          statusToneValue={user?.emailVerifiedAt ? 'good' : 'warn'}
          action="Open"
        />

        <SettingsCard
          href={renderUrl('/app/settings/account', false)}
          icon={<UserRound />}
          title="Account"
          detail="Profile details, password, preferences, and personal settings."
          status={user?.username || 'Signed in'}
          statusToneValue="good"
          action="Manage"
        />
      </div>
    </div>
  );
}
