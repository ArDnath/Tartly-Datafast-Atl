import type { Metadata } from 'next';
import { AuditSettingsPage } from '@/features/account/settings/AuditSettingsPage';
import { SettingsPageLayout } from '@/features/settings/SettingsPageLayout';

export default function () {
  return (
    <SettingsPageLayout activeKey="audit">
      <AuditSettingsPage />
    </SettingsPageLayout>
  );
}

export const metadata: Metadata = {
  title: 'Audit trail',
  robots: {
    index: false,
    follow: false,
  },
};
