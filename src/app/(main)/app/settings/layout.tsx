import type { Metadata } from 'next';
import { SettingsLayout } from '@/features/settings/SettingsLayout';
import { BRAND } from '@/lib/brand';

export default function ({ children }: { children: React.ReactNode }) {
  return <SettingsLayout>{children}</SettingsLayout>;
}

export const metadata: Metadata = {
  title: {
    template: `%s | Settings | ${BRAND.name}`,
    default: `Settings | ${BRAND.name}`,
  },
};
