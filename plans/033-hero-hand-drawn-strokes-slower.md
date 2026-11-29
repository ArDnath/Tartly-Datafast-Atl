# 033 — Hero hand-drawn strokes draw slower, as one line

- **Status**: DONE
- **Commit**: ca2c957
- **Severity**: MEDIUM
- **Category**: 2 Easing & duration, 7 Cohesion & tokens
- **Estimated scope**: 2 files (`HeroSection.tsx`, `landing.css`), 5 edits

## Problem

Two hand-drawn orange strokes open the hero, and both are over before the
reader can read them as drawings:

- `landing.css:450-460` — the headline underline (`lp-mark-swirl-line`) wipes
  in over `1500ms` after a `1100ms` inline delay, on `--lp-ease`
  (`cubic-bezier(0.16, 1, 0.3, 1)`), which front-loads almost the whole wipe
  into the first 200ms. The stroke is effectively there before the eye arrives.
- `landing.css:792-837` — the "interactive demo" arrow draws its shaft in
  `900ms` at `1450ms`, then the arrowhead waits until `2320ms` and snaps in over
  `240ms`. There is an 870ms dead gap between the shaft arriving and the head
  landing; the stroke is no longer one gesture.

Owner request: slow both orange SVGs on load so the drawing is legible.

## Target

Keep the underline's existing clip-path wipe — it is the effect the owner
designed, and a left-to-right wipe is what makes it read as a hand-drawn
underline. Only the timing and curve change. Do **not** convert it to a
`stroke-dashoffset` path draw: the path doubles back through a loop, so a dash
reveal grows the loop in path order and loses the clean left-to-right stroke.

Add one draw curve next to the existing easing tokens (`landing.css:60-63`):

```css
  /* Hand-drawn strokes: near-linear, with a short settle at the tip. */
  --lp-draw: cubic-bezier(0.33, 0.06, 0.22, 1);
```

Slow the underline from 1500ms to 2200ms and move it off the front-loaded
`--lp-ease`:

```css
.landing-root .lp-mark-swirl-line {
  position: absolute;
  left: -4%;
  bottom: -0.2em;
  width: 108%;
  height: 0.24em;
  color: #ff4f00;
  overflow: visible;
  pointer-events: none;
  animation: lp-mark-swirl-wipe 2200ms var(--lp-draw) both;
}
```

Keep the inline `animationDelay: '1100ms'` (`HeroSection.tsx:356`), so the
underline runs 1100 → 3300ms. Keep `@keyframes lp-mark-swirl-wipe` as it was.

Retime the note so label → shaft → head read as one stroke:

```css
.landing-root .lp-demo-note {
  color: #ff4f00;
  animation: lp-note-in 520ms var(--lp-ease) 1180ms both;
}

.landing-root .lp-demo-note-text {
  fill: #171717;
  animation: lp-note-text-in 620ms var(--lp-ease) 1180ms both;
}

.landing-root .lp-demo-note-line {
  animation: lp-stroke-draw 1750ms var(--lp-draw) 1350ms both;
}

.landing-root .lp-demo-note-head {
  animation: lp-stroke-draw 380ms var(--lp-draw) 3020ms both;
}
```

`3020ms` starts the head 80ms before the shaft lands (`1350 + 1750 = 3100`), so
the tip arrives without a pause. Total: 3400ms.

The note's shaft and head already use `pathLength="1"`; rename their shared
`@keyframes lp-note-draw` to `@keyframes lp-stroke-draw`. The underline does
not use that keyframe. Leave the reduced-motion block at `landing.css:1245-1248`
as `clip-path: none; stroke-dasharray: none;`.

## Repo conventions to follow

- Tokens live in `.landing-root` next to `--lp-ease` / `--lp-move`
  (`landing.css:58-63`). Do not hand-type the curve at the use site.
- One-time first-load drawings are the rare tier; longer durations are allowed
  (`plans/README.md:92-100`).

## Boundaries

- Do NOT change the swirl path data or its geometry.
- Do NOT change the underline's animation technique (keep the clip-path wipe).
- Do NOT touch `lp-hero-rise`, `lp-hero-preview-in`, or any other entrance.
- Do NOT remove the reduced-motion opt-out.

## Verification

- **Mechanical**: `rg 'lp-note-draw' src/` → no matches;
  `rg 'lp-mark-swirl-wipe' src/features/marketing/landing/landing.css` → 2
  matches (animation + keyframe); `rg 'lp-stroke-draw' src/` → 3 matches (shaft,
  head, keyframe).
- **Feel check** (≥1440px so the note is visible): reload `/`. The underline
  still wipes left → right, but visibly; the note label fades, the shaft
  travels, and the head lands as the shaft arrives with no dead pause. With
  reduced motion, both strokes are fully drawn at first paint.

### Correction — 2026-11-25

The first execution replaced the underline's wipe with a `stroke-dashoffset`
path draw (`pathLength="1"` + `lp-stroke-draw`). The owner rejected it: the
underline's character changed, because the path loops backwards mid-stroke and
a dash reveal exposes that loop in path order instead of wiping across. The
wipe was restored with the slower `2200ms var(--lp-draw)` timing above; the
`pathLength` attribute was removed from the swirl path. The note shaft/head
retiming is unchanged and still uses `lp-stroke-draw`.
