'use client';

import type { ReactNode } from 'react';
import Link from '@/components/common/Link';
import { useMessages, useNavigation } from '@/components/hooks';
import {
  ArrowLeft,
  CreditCard,
  DashboardSpeed as Gauge,
  Internet as Globe2,
  Lock,
  Network,
  Journal as ScrollText,
  SettingsProfiles as Settings2,
  ShieldAlert,
  GraphUp as TrendingUp,
  User as UserRound,
  Group as Users,
} from '@/components/icons';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';
import { SettingsButton } from '@/components/common/SettingsUI';
import styles from '@/components/common/SettingsShell.module.css';

type SettingsKey =
  | 'overview'
  | 'preferences'
  | 'account'
  | 'workspace'
  | 'websites'
  | 'integrations'
  | 'billing'
  | 'security'
  | 'activation'
  | 'admin'
  | 'audit';

type SettingsItem = {
  id: SettingsKey;
  label: string;
  path: string;
  icon: ReactNode;
};

export function SettingsPageLayout({
  activeKey,
  children,
}: {
  activeKey: SettingsKey;
  children: ReactNode;
}) {
  const { t, labels } = useMessages();
  const { renderUrl } = useNavigation();
  const { user } = useLoginQuery();

  const groups: Array<{ label: string; items: SettingsItem[] }> = [
    {
      label: 'Workspace',
      items: [
        {
          id: 'overview',
          label: 'Overview',
          path: renderUrl('/app/settings', false),
          icon: <Gauge />,
        },
        {
          id: 'workspace',
          label: 'Workspace',
          path: renderUrl('/app/settings/workspace', false),
          icon: <Users />,
        },
        {
          id: 'websites',
          label: 'Websites',
          path: renderUrl('/app/settings/websites', false),
          icon: <Globe2 />,
        },
        {
          id: 'integrations',
          label: 'Integrations',
          path: renderUrl('/app/settings/integrations', false),
          icon: <Network />,
        },
        {
          id: 'billing',
          label: 'Plan and usage',
          path: renderUrl('/app/settings/billing', false),
          icon: <CreditCard />,
        },
      ],
    },
    {
      label: 'Account',
      items: [
        {
          id: 'account',
          label: 'Account',
          path: renderUrl('/app/settings/account', false),
          icon: <UserRound />,
        },
        {
          id: 'security',
          label: 'Security',
          path: renderUrl('/app/settings/security', false),
          icon: <Lock />,
        },
        {
          id: 'preferences',
          label: t(labels.preferences),
          path: renderUrl('/app/settings/preferences', false),
          icon: <Settings2 />,
        },
      ],
    },
  ];

  if (user?.isPlatformAdmin) {
    groups.push({
      label: 'Platform',
      items: [
        {
          id: 'activation',
          label: 'Activation',
          path: renderUrl('/app/settings/activation', false),
          icon: <TrendingUp />,
        },
        {
          id: 'admin',
          label: 'Platform ops',
          path: renderUrl('/app/settings/admin', false),
          icon: <ShieldAlert />,
        },
        {
          id: 'audit',
          label: 'Audit trail',
          path: renderUrl('/app/settings/audit', false),
          icon: <ScrollText />,
        },
      ],
    });
  }

  return (
    <div className={styles.shell}>
      <div className={styles.top}>
        <Link href={renderUrl('/app', false)} className={styles.back}>
          <ArrowLeft aria-hidden="true" />
          <span>{t(labels.back)}</span>
        </Link>
      </div>

      <div className={styles.layout}>
        <nav aria-label="Application settings" className={styles.nav}>
          {groups.map(group => (
            <div key={group.label} className={styles.navGroup}>
              <p className={styles.navLabel}>{group.label}</p>
              {group.items.map(item => {
                const isActive = item.id === activeKey;
                return (
                  <SettingsButton
                    key={item.id}
                    render={<Link href={item.path} />}
                    variant="ghost"
                    className={styles.navItem}
                    data-active={isActive ? 'true' : undefined}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <span className={styles.navIcon} aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className={styles.navText}>{item.label}</span>
                  </SettingsButton>
                );
              })}
            </div>
          ))}
        </nav>

        <div className={activeKey === 'overview' ? styles.content : styles.contentPanel}>
          {children}
        </div>
      </div>
    </div>
  );
}
