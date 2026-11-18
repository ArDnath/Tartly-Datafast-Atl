'use client';

import { useLayoutEffect, useState } from 'react';
import { LandingSkeleton } from './LandingSkeleton';

const EXIT_DURATION_MS = 320;

type Phase = 'visible' | 'leaving' | 'hidden';

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * First-load cover for the marketing landing page.
 *
 * The skeleton is part of the server-rendered output, so a cold visit paints
 * structure immediately instead of a blank cream canvas. It leaves as soon as
 * the document finishes loading. The matching CSS animation is a safety net:
 * if the client bundle never runs, the cover still reveals the real page after
 * a few seconds.
 *
 * A client-side navigation reaches this component after the document is
 * already complete. Those are hidden before paint, so only a real first load
 * sees the cover; in-app navigation to `/` is handled by the route-level
 * `loading.tsx` instead.
 */
export function LandingBootSkeleton() {
  const [phase, setPhase] = useState<Phase>('visible');

  useLayoutEffect(() => {
    if (document.readyState === 'complete') {
      setPhase('hidden');
      return;
    }

    let exitTimer: number | undefined;

    const finish = () => {
      if (prefersReducedMotion()) {
        setPhase('hidden');
        return;
      }

      setPhase('leaving');
      exitTimer = window.setTimeout(() => setPhase('hidden'), EXIT_DURATION_MS);
    };

    window.addEventListener('load', finish, { once: true });

    return () => {
      window.removeEventListener('load', finish);

      if (exitTimer !== undefined) {
        window.clearTimeout(exitTimer);
      }
    };
  }, []);

  if (phase === 'hidden') {
    return null;
  }

  return (
    <div className="lp-skeleton-overlay" data-leaving={phase === 'leaving' ? 'true' : 'false'}>
      <LandingSkeleton />
    </div>
  );
}
