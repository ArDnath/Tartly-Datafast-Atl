# 035 — Feature rail: remove the line + SVG underline, move one highlight

- **Status**: DONE
- **Commit**: ca2c957
- **Severity**: MEDIUM
- **Category**: 1 Purpose & frequency, 3 Physicality & origin
- **Estimated scope**: 2 files (`journey/RevenueJourney.tsx`, `journey/journey.css`), 8 edits

## Problem

The feature story draws three competing things as the reader scrolls:

1. An orange SVG underline under the section heading
   (`RevenueJourney.tsx:146-148`) that strokes itself in
   (`journey.css:470-472`, `:544-553`).
2. A grey vertical rail (`journey.css:131-139`) with an orange fill that
   `scaleY`s from the scroll position (`journey.css:141-151`, driven at
   `RevenueJourney.tsx:117-121`).
3. A per-step orange marker (`journey.css:169-190`) that fades in beside each
   step's number.

The marker is 3px wide and 5.6rem tall, so it reads as heavy next to the step
titles. Owner request: delete the SVG line animation and the grey line; keep a
single orange highlight that moves as the reader scrolls, and make it less bold.

## Target

**`RevenueJourney.tsx`**

- Delete the `fillRef` ref (`:65`).
- Add `const highlightRef = useRef<HTMLSpanElement | null>(null);`.
- In the scroll `update` (`:97-127`): keep the `progress`/`fill` block out
  entirely, and after `next` is known, move the highlight:

```ts
const highlight = highlightRef.current;
const target = stepRefs.current[next];
if (highlight && target) {
  highlight.style.transform = `translate3d(0, ${target.offsetTop}px, 0)`;
}
```

- Delete the `<svg className="rj-head-underline">` block (`:146-148`).
- Replace the rail-line span (`:153-155`) with the moving highlight, before the
  list:

```tsx
            <span ref={highlightRef} className="rj-step-highlight" aria-hidden="true" />

            <ol className="rj-steps" ref={railRef}>
```

**`journey.css`**

- Delete `.rj-head-underline` and its `path` rule (`:98-113`), the
  `rj-ink-in` animation rule (`:470-472`), the mobile margin (`:756-758`), and
  `@keyframes rj-ink-in` (`:544-553`).
- Delete `.rj-rail-line` (`:131-139`) and `.rj-rail-fill` (`:141-151`).
- Make `.rj-rail` the offset parent and stop positioning the list:

```css
.landing-root .rj-steps {
  position: static;
  margin: 0;
  padding: 0;
  list-style: none;
}
```

- Delete `.rj-step::before` and its `[data-active]` rule (`:169-190`).
- Add the single moving highlight:

```css
/* One orange mark that travels to the open step; no grey track behind it. */
.landing-root .rj-step-highlight {
  position: absolute;
  top: 0;
  left: -1px;
  width: 2px;
  height: 3.6rem;
  border-radius: 2px;
  background: var(--rj-signal);
  pointer-events: none;
  transform: translate3d(0, 0, 0);
  transition: transform 340ms var(--rj-ease);
}
```

- Mobile (`:760-766`): replace the `::before` height with
  `.landing-root .rj-step-highlight { height: 3.2rem; }`.
- Reduced motion (`:777-785`): replace `.rj-rail-fill, .rj-step::before` with
  `.rj-step-highlight { transition: none; }`.

The `data-active` attributes stay on the steps: they still drive the number
colour, title colour, copy reveal, and stage panel. Only the marker mechanism
changes.

## Repo conventions to follow

- Scroll writes already happen inside the shared frame
  (`motion/scrollFrame.ts`); keep the highlight write in the same `update`.
- `offsetTop` resolves against `.rj-rail` once `.rj-steps` is static; do not
  reintroduce a positioned list or the travel will be measured from the wrong
  origin.
- Compositor-only `transform`; no `top` animation.

## Boundaries

- Do NOT remove the three inline scenes, the sticky stage, the captions, or the
  step copy reveal.
- Do NOT change the `READING_LINE` constant or the active-step thresholds.
- Do NOT add a progress fill back in any form.

## Verification

- **Mechanical**: `rg 'rj-rail-fill|rj-rail-line|rj-head-underline|rj-ink-in' src/`
  → no matches; `rg 'rj-step::before' src/` → no matches.
- **Feel check** at ≥1024px: scroll through `#features`. The orange mark slides
  from step 01 to 02 to 03 with the reading line; there is no grey track and no
  underline under the heading. The mark is a thin 2px dash, not a heavy bar.
  On a phone the mark still sits at the left edge of the active step. With
  reduced motion it jumps instantly.
