import type { Metadata } from 'next';
import { UsageSettingsPage } from '@/features/billing/UsageSettingsPage';
import { SettingsPageLayout } from '@/features/settings/SettingsPageLayout';

export default function () {
  return (
    <SettingsPageLayout activeKey="billing">
      <UsageSettingsPage />
    </SettingsPageLayout>
  );
}

export const metadata: Metadata = {
  title: 'Plan and usage',
};
