# 037 — Integrations: drop the white card and the extra copy

- **Status**: DONE
- **Commit**: ca2c957
- **Severity**: LOW
- **Category**: 7 Cohesion & tokens
- **Estimated scope**: 1 file (`sections/StackSection.tsx`), 5 edits

## Problem

The integrations manifest is a white `bg-lp-card` plate inside a cream section,
with a snippet header bar and two footer lines. Owner request: remove the white
background from the overall div and remove the extra texts:

- `<script defer src="/t.js">`
- "One snippet, no plugins."
- "Plus any platform with a custom-code area."
- "The same snippet works in any server-rendered template."

## Target

In `StackSection.tsx`:

1. `:169` — drop `bg-lp-card` from the framed wrapper:

```tsx
          <div className="mt-8 overflow-hidden rounded-xl border border-lp-line">
```

2. `:170-178` — delete the whole header row (snippet + "One snippet, no
   plugins."). With the snippet gone the row is empty, and the
   `stack-socket-pip` span goes with it.

3. `:121` — replace the white plate with the section's own cream ground so the
   `gap-px` divider still has something to cut against:

```tsx
    <div className="flex h-full flex-col bg-lp-canvas px-5 py-5 sm:px-6">
```

4. `:111-133` — remove the now-unused `footer` prop and its `<p>`:

```tsx
function StackLane({ title, tiles }: { title: string; tiles: StackTile[] }) {
```

5. `:180-191` — drop both `footer` props from the two `StackLane` calls.

Keep `gap-px bg-lp-line` on the grid: it is the hairline divider between the two
lanes, not a surface. Keep the section's `bg-lp-canvas`.

Keep the closing paragraph ("Script tag integration only… See the install
guides… Providers connect in settings."). It is the honest disclosure the
project requires and was not in the owner's removal list.

`landing.css:1009` `.stack-socket-pip` becomes dead; delete that rule (only
user). Leave `stack-socket-node` alone — it is already only referenced by the
reduced-motion list and predates this work.

## Boundaries

- Do NOT remove any logo tile or its link.
- Do NOT change the section heading, eyebrow, or intro paragraph.
- Do NOT remove the install-guides link (the test counts 15 links in the
  section: 8 site platforms + 6 frameworks + 1 guide).
- Do NOT reintroduce a white surface on the lanes.

## Verification

- **Mechanical**: `rg 'One snippet|custom-code area|server-rendered template|stack-socket-pip' src/features/marketing/landing` → no matches.
- **Feel check**: the integrations section reads as one flat cream surface with
  a hairline frame and a single divider between the two lanes. No white plate,
  no snippet bar, no footer sentences.
