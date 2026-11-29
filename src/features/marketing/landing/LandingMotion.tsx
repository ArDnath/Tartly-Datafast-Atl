'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect } from 'react';

/**
 * Marks the landing root as motion-ready after hydration. Reveal styles only
 * hide content while `data-motion="on"`, so the server-rendered page stays
 * readable without JavaScript and every element is visible when the visitor
 * asks for reduced motion.
 *
 * Flipping the attribute also re-lays out the page: the journey collapses from
 * its inline document form into the pinned stage, which moves every section
 * below it up by ~600px. ScrollFloat caches each trigger's offset at mount
 * (during hydration, before this runs), and webfont metrics land later and
 * shift it again. Re-measure after both, or each header below the journey only
 * reveals once it has already scrolled past the trigger line.
 */
export function LandingMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.landing-root');

    if (!root) {
      return;
    }

    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      root.dataset.motion = query.matches ? 'off' : 'on';

      // Let the attribute change lay out before re-measuring.
      requestAnimationFrame(() => ScrollTrigger.refresh());
    };

    apply();
    query.addEventListener('change', apply);

    document.fonts?.ready.then(() => ScrollTrigger.refresh()).catch(() => {});

    return () => query.removeEventListener('change', apply);
  }, []);

  return null;
}
