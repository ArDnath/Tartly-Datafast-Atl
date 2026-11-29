'use client';

import { Icon } from '@talivia/react-zen';
import Link from '@/components/common/Link';
import { useMessages } from '@/components/hooks';
import { CreditCard, LogOut } from '@/components/icons';

/**
 * Logout now sits in the top navigation next to the account menu. It keeps the
 * same accessible label as before; only its placement changed.
 */
export function AppLogoutButton() {
  const { t, labels } = useMessages();

  return (
    <Link
      href="/logout"
      className="app-nav-action"
      aria-label={t(labels.logout)}
      title={t(labels.logout)}
    >
      <Icon size="sm">
        <LogOut />
      </Icon>
      <span className="app-nav-action-label">{t(labels.logout)}</span>
    </Link>
  );
}

/**
 * Bottom-left upgrade affordance. Billing lives under settings, so this link
 * replaces the old logout control in that corner without duplicating it.
 */
export function AppUpgradeLink() {
  return (
    <Link
      href="/app/settings/billing"
      className="app-upgrade"
      aria-label="Upgrade your plan"
      title="Compare lifetime plans and add-ons"
    >
      <Icon size="sm">
        <CreditCard />
      </Icon>
      <span className="app-upgrade-label">Upgrade</span>
    </Link>
  );
}
