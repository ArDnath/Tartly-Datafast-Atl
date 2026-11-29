import type { Metadata } from 'next';
import { ActivationSettingsPage } from '@/features/account/settings/ActivationSettingsPage';
import { SettingsPageLayout } from '@/features/settings/SettingsPageLayout';

export default function () {
  return (
    <SettingsPageLayout activeKey="activation">
      <ActivationSettingsPage />
    </SettingsPageLayout>
  );
}

export const metadata: Metadata = {
  title: 'Activation',
  robots: {
    index: false,
    follow: false,
  },
};
