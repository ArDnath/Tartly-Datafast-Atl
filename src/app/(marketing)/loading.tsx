import { LandingSkeleton } from '@/features/marketing/landing/LandingSkeleton';

/**
 * Route-level fallback for client-side navigations to the landing page.
 *
 * The route group keeps this skeleton scoped to `/`; placing it in `app/`
 * would replace auth and dashboard navigations with the marketing layout too.
 */
export default function LandingLoading() {
  return <LandingSkeleton />;
}
