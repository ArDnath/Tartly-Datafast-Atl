import { BRAND } from '@/lib/brand';
import './landing.css';
import './LandingSkeleton.css';

const CHART_BARS = [42, 58, 36, 74, 62, 86, 70, 92, 78, 64, 88, 96];
const KPI_TILES = ['one', 'two', 'three', 'four', 'five'];
const NAV_ITEMS = ['one', 'two', 'three', 'four'];
const SIDEBAR_ITEMS = ['one', 'two', 'three', 'four', 'five', 'six'];
const PROVIDERS = ['one', 'two', 'three', 'four', 'five'];

function Block({ className }: { className: string }) {
  return <div className={`lp-skeleton lp-skeleton-shimmer ${className}`} />;
}

/**
 * Structure-only placeholder for the marketing landing page. It mirrors the
 * navbar, hero, and product preview so a first load paints the page frame
 * immediately instead of an empty cream canvas.
 *
 * Used in two places:
 * - `app/(marketing)/loading.tsx` for client-side navigations to `/`.
 * - `LandingBootSkeleton` as the server-rendered first-load cover.
 *
 * It deliberately renders no headings, links, or form controls: while the
 * skeleton is visible the real landing page is already in the document, so
 * duplicating interactive content would double the accessibility tree.
 */
export function LandingSkeleton() {
  return (
    <div
      className="lp-skeleton-root"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={`Loading ${BRAND.name}`}
    >
      <span className="sr-only">Loading {BRAND.name}…</span>

      <div aria-hidden="true" data-skeleton-art>
        {/* Navbar frame */}
        <div className="absolute inset-x-0 top-0 z-10 mx-auto w-full max-w-5xl px-4 md:px-5">
          <div className="flex h-16 items-center justify-between gap-4 rounded-b-xl border border-t-0 border-lp-line bg-lp-canvas/85 px-4 md:px-5">
            <div className="flex items-center gap-2">
              <Block className="size-7 rounded-lg" />
              <Block className="h-4 w-16" />
            </div>

            <div className="hidden items-center gap-1 rounded-full border border-lp-line/70 bg-lp-secondary/60 p-1 md:flex">
              {NAV_ITEMS.map(item => (
                <Block key={item} className="h-7 w-20 rounded-full" />
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Block className="hidden h-8 w-16 rounded-lg sm:block" />
              <Block className="h-9 w-24 rounded-lg" />
            </div>
          </div>
        </div>

        {/* Hero */}
        <div className="mx-auto flex w-full max-w-7xl flex-col items-center px-6 pt-24 pb-10 text-center md:pt-28 md:pb-12">
          <Block className="h-7 w-56 rounded-full sm:w-72" />

          <Block className="mt-6 h-12 w-full max-w-3xl rounded-md md:h-[76px]" />
          <Block className="mt-3 h-12 w-[82%] max-w-2xl rounded-md md:h-[76px]" />

          <Block className="mt-5 h-5 w-full max-w-xl rounded-md" />
          <Block className="mt-2 h-5 w-[62%] max-w-md rounded-md" />

          <div className="mt-7 flex w-full max-w-xl flex-col gap-3 sm:flex-row">
            <Block className="h-14 flex-1 rounded-md" />
            <Block className="h-14 w-full shrink-0 rounded-md sm:w-44" />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <Block className="h-3.5 w-24 rounded-md" />
            <Block className="h-3.5 w-36 rounded-md" />
            <Block className="h-3.5 w-48 rounded-md" />
          </div>
        </div>

        {/* Product preview */}
        <div className="mx-auto w-full max-w-7xl px-4 pb-10 md:px-6 md:pb-12">
          <div className="lp-skeleton-glow mx-auto w-full max-w-6xl overflow-hidden rounded-xl border border-lp-line bg-lp-card">
            <div className="flex h-11 items-center justify-between gap-3 border-b border-lp-line px-4">
              <div className="flex items-center gap-2">
                <Block className="size-5 rounded-md" />
                <Block className="h-3 w-20" />
              </div>
              <div className="flex items-center gap-2">
                <Block className="size-6 rounded-md" />
                <Block className="h-6 w-24 rounded-md" />
                <Block className="size-6 rounded-full" />
                <Block className="hidden h-3 w-16 sm:block" />
              </div>
            </div>

            <div className="grid md:grid-cols-[168px_1fr]">
              <div className="hidden border-r border-lp-line p-4 md:block">
                <Block className="h-9 w-full rounded-md" />
                <div className="mt-5 space-y-3">
                  {SIDEBAR_ITEMS.map(item => (
                    <div key={item} className="flex items-center gap-2">
                      <Block className="size-3.5 rounded-sm" />
                      <Block className="h-3 flex-1" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-4 md:p-5">
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {KPI_TILES.map(item => (
                    <div
                      key={item}
                      className="rounded-lg border border-lp-line bg-lp-canvas/60 p-3"
                    >
                      <Block className="h-2.5 w-12" />
                      <Block className="mt-2.5 h-5 w-16" />
                      <Block className="mt-1.5 h-2.5 w-10" />
                    </div>
                  ))}
                </div>

                <div className="mt-3 grid gap-3 lg:grid-cols-[1.55fr_1fr]">
                  <div className="rounded-lg border border-lp-line bg-lp-canvas/60 p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-2">
                        <Block className="h-3 w-28" />
                        <Block className="h-5 w-20" />
                      </div>
                      <Block className="h-6 w-24 rounded-md" />
                    </div>
                    <div className="mt-5 flex h-32 items-end gap-1.5">
                      {CHART_BARS.map((height, index) => (
                        <div
                          key={index}
                          className="lp-skeleton lp-skeleton-shimmer w-full rounded-t-sm"
                          style={{ height: `${height}%` }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border border-lp-line bg-lp-canvas/60 p-4">
                    <div className="flex items-center justify-between">
                      <Block className="h-3 w-24" />
                      <Block className="h-3 w-12" />
                    </div>
                    <div className="mt-4 space-y-3">
                      {NAV_ITEMS.map(item => (
                        <div key={item} className="flex items-center gap-3">
                          <Block className="size-6 rounded-md" />
                          <Block className="h-3 flex-1" />
                          <Block className="h-3 w-10" />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Payment provider strip, the first section under the hero */}
        <div className="mx-auto w-full max-w-7xl px-6 pb-12">
          <div className="flex flex-col items-center gap-4 border-t border-lp-line pt-8 lg:flex-row lg:justify-between">
            <Block className="h-3 w-44" />
            <div className="grid w-full max-w-3xl grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {PROVIDERS.map(item => (
                <Block key={item} className="h-11 rounded-lg" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
