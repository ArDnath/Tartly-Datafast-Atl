import type { Metadata } from 'next';
import { PricingPage } from '@/features/marketing/landing/PricingPage';
import '@/features/marketing/landing/landing.css';
import { BRAND } from '@/lib/brand';

export default function () {
  return <PricingPage />;
}

export const metadata: Metadata = {
  title: 'Pricing',
  description: `${BRAND.name} pricing. ${BRAND.promise}`,
};
