import type { Metadata } from 'next';
import { PreferencesPage } from '@/features/account/settings/preferences/PreferencesPage';
import { SettingsPageLayout } from '@/features/settings/SettingsPageLayout';

export default function () {
  return (
    <SettingsPageLayout activeKey="preferences">
      <PreferencesPage />
    </SettingsPageLayout>
  );
}

export const metadata: Metadata = {
  title: 'Preferences',
};
