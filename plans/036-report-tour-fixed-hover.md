# 036 — Report-tour cards: fixed hover highlight, no clipped pop

- **Status**: DONE
- **Commit**: ca2c957
- **Severity**: MEDIUM
- **Category**: 3 Physicality & origin, 5 Performance
- **Estimated scope**: 1 file (`landing.css`), 3 edits

## Problem

`CapabilitiesMarquee.tsx:228-231` puts `lp-card-lift` on every report-tour
card. Those cards live inside `react-fast-marquee`, whose row clips overflow.
`landing.css:257-280` moves the card on hover:

```css
.landing-root .lp-card-lift:hover {
  translate: -2px -2px;
  border-color: #ff4f00;
  box-shadow: 4px 4px 0 0 rgba(255, 79, 0, 0.18);
}
```

The negative `translate` pushes the card's top and left border outside the
clipped row, so the border visibly disappears on hover while the card "pops".
The hard offset shadow also reads as a click affordance the card does not have.

Owner request: fix the over-animation and keep the hover highlight fixed inside
the card.

## Target

Replace the block at `landing.css:257-280` with a geometry-free hover:

```css
/*
 * The report-tour cards sit inside an overflow-clipped marquee, so any
 * translate on hover shaves the top/left border. The highlight stays inside
 * the card's own box: colour and an inset ring, never movement.
 */
.landing-root .lp-card-lift {
  transition:
    border-color 160ms var(--lp-ease),
    background-color 160ms var(--lp-ease),
    box-shadow 160ms var(--lp-ease);
}

@media (hover: hover) {
  .landing-root .lp-card-lift:hover {
    border-color: #ff4f00;
    background-color: #fffaf0;
    box-shadow: inset 0 0 0 1px rgba(255, 79, 0, 0.55);
  }
}
```

Delete the `.lp-card-lift:active` rule (`:278-280`). The reduced-motion entry
for `.lp-card-lift` (`:1209`) stays: it now disables colour transitions too.

## Repo conventions to follow

- `docs/UI_DESIGN_SYSTEM.md:42` — flat by default, state as a surface change,
  not a floating card.
- Hover motion is gated by `@media (hover: hover)`; keep the gate.
- 160ms is inside the hover budget; `--lp-ease` is the shared curve.

## Boundaries

- Do NOT change the card's layout, height, width, marquee speed, or pause.
- Do NOT remove the footer "See it in the workspace" hover colour.
- Do NOT add a shadow that extends beyond the card box.

## Verification

- **Mechanical**: `rg 'lp-card-lift:active' src/` → no matches.
- **Feel check**: hover a report-tour card mid-marquee. The card does not move;
  all four borders stay visible, the border turns orange, and a 1px inset ring
  appears inside the card. The marquee still pauses. On touch there is no stuck
  hover state.
