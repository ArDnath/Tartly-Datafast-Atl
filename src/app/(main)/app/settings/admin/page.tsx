import type { Metadata } from 'next';
import { PlatformAdminSettingsPage } from '@/features/account/settings/PlatformAdminSettingsPage';
import { SettingsPageLayout } from '@/features/settings/SettingsPageLayout';

export default function () {
  return (
    <SettingsPageLayout activeKey="admin">
      <PlatformAdminSettingsPage />
    </SettingsPageLayout>
  );
}

export const metadata: Metadata = {
  title: 'Platform operations',
  robots: {
    index: false,
    follow: false,
  },
};
