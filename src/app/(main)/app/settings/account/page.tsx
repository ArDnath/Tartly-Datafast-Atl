import type { Metadata } from 'next';
import { ProfilePage } from '@/features/account/settings/ProfilePage';
import { SettingsPageLayout } from '@/features/settings/SettingsPageLayout';

export default function () {
  return (
    <SettingsPageLayout activeKey="account">
      <ProfilePage />
    </SettingsPageLayout>
  );
}

export const metadata: Metadata = {
  title: 'Account',
};
