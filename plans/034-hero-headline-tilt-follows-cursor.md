# 034 — The whole hero headline follows the pointer tilt

- **Status**: DONE
- **Commit**: ca2c957
- **Severity**: MEDIUM
- **Category**: 4 Interruptibility, 8 Missed opportunities
- **Estimated scope**: 2 files (`motion/FoldText.tsx`, `sections/HeroSection.tsx`), 5 edits

## Problem

`HeroSection.tsx:98-115` turns on `hoverRefold` with `refoldRadius: 140` and
`refoldAngle: 45`. In `FoldText.tsx:337-381` the aim for each character is a
radial falloff with a hard `near` gate:

```ts
const near = Boolean(pointer && pointer.x > box.left - safeRadius && ...);
...
const distance = Math.hypot(...) / safeRadius;
if (distance < 1) value = 1 - distance * distance * (3 - 2 * distance);
```

Only characters within 140px of the cursor move; the rest of the headline stays
flat, so the tilt does not read as the heading following the pointer. At the
140px boundary the value drops from the falloff to 0, which is a visible snap.

Owner request: all of the header text should follow the hover tilt.

## Target

Add a floor to the refold field and replace the binary gate with a soft ring, so
every character in the heading tilts while the pointer is over it, and the
effect fades out over `refoldRadius` when the pointer leaves.

In `FoldText.tsx`:

1. Props type (`:49-51`) — add after `refoldRadius`:

```ts
  /** Minimum share of `refoldAngle` every piece keeps while the pointer is
   *  inside the heading. 0 restores the old cursor-local behaviour. */
  refoldFloor?: number;
```

2. Destructure (`:94-95`) — add `refoldFloor = 0,`.
3. After `const safeRadius = ...` (`:111`) add:

```ts
const safeFloor = clamp(refoldFloor, 0, 1);
```

4. Replace the body of `aim()` (`:337-381`) with:

```ts
const aim = () => {
  const box = cachedBox ?? refreshBox();
  // Soft ring: 1 inside the text box, 0 at `safeRadius` outside it.
  const edgeX = pointer ? Math.max(box.left - pointer.x, 0, pointer.x - box.right) : safeRadius;
  const edgeY = pointer ? Math.max(box.top - pointer.y, 0, pointer.y - box.bottom) : safeRadius;
  const gate = clamp(1 - Math.hypot(edgeX, edgeY) / safeRadius, 0, 1);

  if (
    gate > 0 &&
    (!centers ||
      !measured ||
      Math.abs(box.width - measured.width) + Math.abs(box.height - measured.height) > 1)
  ) {
    measure(box);
  }

  let changed = false;
  pieces.forEach((piece, index) => {
    const center = centers?.[index];
    let falloff = 0;
    if (pointer && center && gate > 0) {
      const distance =
        Math.hypot(box.left + center.x - pointer.x, box.top + center.y - pointer.y) / safeRadius;
      if (distance < 1) falloff = 1 - distance * distance * (3 - 2 * distance);
    }
    // The floor keeps the far end of the heading in the tilt instead of
    // letting only the characters under the cursor move.
    const value = gate * (safeFloor + (1 - safeFloor) * falloff);
    if (value !== piece.aim) changed = true;
    piece.aim = value;
  });

  if (changed && !relaxing) {
    relaxing = true;
    gsap.ticker.add(relax);
  }
};
```

5. Add `safeFloor` to the effect dependency array (`:417-433`).

In `HeroSection.tsx:98-115` (`foldTextProps`) change:

```ts
  refoldRadius: 180,
  refoldAngle: 32,
  refoldFloor: 0.42,
```

Result while the pointer is over the heading: characters under the cursor reach
32°, characters at the far end keep ~13.4° (`0.42 × 32`), and the whole
headline leans together. Leaving the heading fades the field to 0 over 180px
instead of snapping.

## Repo conventions to follow

- The refold already relaxes through `gsap.ticker` (`FoldText.tsx:305-319`), so
  no new tween is needed. Do not add one.
- `prefers-reduced-motion` already zeroes `refold` (`FoldText.tsx:192`). Keep it.

## Boundaries

- Do NOT change the fold entrance (`trigger: 'mount'`, angle, stagger, ease).
- Do NOT change the box-caching work from plan 028: keep `cachedBox`,
  `scheduleBoxRefresh`, and the single rAF refresh.
- Do NOT add per-frame `getBoundingClientRect()` calls back into `aim()`.

## Verification

- **Mechanical**: `tsc` clean; `rg 'safeFloor' src/features/marketing/landing/motion/FoldText.tsx` → 3 matches (declaration, use, dependency).
- **Feel check**: hover slowly across the headline at desktop width. Every word
  leans, the cluster under the cursor leans most, and there is no snap at the
  edge. Leave the heading: the text settles flat. Toggle reduced motion: no tilt.
