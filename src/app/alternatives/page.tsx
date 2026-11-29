import type { Metadata } from 'next';
import { AlternativesIndexPage } from '@/features/marketing/alternatives/AlternativesPage';
import { BRAND } from '@/lib/brand';

export const metadata: Metadata = {
  title: `Compare ${BRAND.name} with other analytics tools`,
  description:
    'Source-dated comparisons with Plausible, Fathom, Umami, Simple Analytics, DataFast, and Talivia.',
};

export default function () {
  return <AlternativesIndexPage />;
}
