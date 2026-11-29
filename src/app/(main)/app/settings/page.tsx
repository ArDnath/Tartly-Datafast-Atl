import type { Metadata } from 'next';
import { SettingsHomePage } from '@/features/settings/SettingsHomePage';
import { SettingsPageLayout } from '@/features/settings/SettingsPageLayout';

export default function () {
  return (
    <SettingsPageLayout activeKey="overview">
      <SettingsHomePage />
    </SettingsPageLayout>
  );
}

export const metadata: Metadata = {
  title: 'Settings',
};
