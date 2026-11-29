import type { Metadata } from 'next';
import { IntegrationsSettingsPage } from '@/features/payments/settings/IntegrationsSettingsPage';
import { SettingsPageLayout } from '@/features/settings/SettingsPageLayout';

export default function () {
  return (
    <SettingsPageLayout activeKey="integrations">
      <IntegrationsSettingsPage />
    </SettingsPageLayout>
  );
}

export const metadata: Metadata = {
  title: 'Integrations',
};
