import type { Metadata } from 'next';
import { SecuritySettingsPage } from '@/features/account/settings/SecuritySettingsPage';
import { SettingsPageLayout } from '@/features/settings/SettingsPageLayout';

export default function () {
  return (
    <SettingsPageLayout activeKey="security">
      <SecuritySettingsPage />
    </SettingsPageLayout>
  );
}

export const metadata: Metadata = {
  title: 'Security',
};
