# Third-Party Notices

Tartly is a fork of **Talivia** (<https://github.com/talivia-group/talivia>),
licensed under the MIT License. The original `LICENSE` file is kept intact.

## Talivia

```
MIT License

Copyright (c) 2025 Talivia contributors
```

The Talivia name, logo, and brand assets are not part of the MIT license grant
in the sense of trademark permission. They have been replaced in
customer-facing surfaces. Do not imply affiliation with Talivia Cloud.

## Umami

The analytics engine in this fork descends from Umami
(<https://github.com/umami-software/umami>), which is MIT licensed. Talivia's
`LICENSE` file replaced the upstream copyright line; the original notice is
retained here to satisfy the MIT condition:

```
MIT License

Copyright (c) 2022 Umami Software, Inc. <hello@umami.is>
```

The `@umami/react-zen` package is consumed as a dependency under its own MIT
license; it is aliased as `@talivia/react-zen` in `package.json`.

## Talivia Agent Kit

<https://github.com/talivia-group/agent> — MIT License. Reused concepts must keep
this notice.

## Fonts

Inter is bundled as a single variable WOFF2 at
`src/fonts/inter-latin-variable.woff2` and loaded with `next/font/local`, so
the production build never calls out to Google Fonts.

- Copyright (c) 2016 The Inter Project Authors
  (<https://github.com/rsms/inter>).
- Licensed under the SIL Open Font License, Version 1.1. The full licence text
  is saved at `src/fonts/OFL.txt` and ships with the repository.
- Scope: Latin subset, weights 100–900 (variable). Other subsets are not
  bundled; the UI renders Latin text only.

## Dependency inventory

Run `pnpm licenses list` to regenerate. The inventory on 2026-11-04 contained
692 MIT, 57 Apache-2.0, 43 ISC, 38 CC0-1.0, 22 BSD-3-Clause, and a small tail of
mixed licenses.

### Resolved: `ua-parser-js` (AGPL-3.0-or-later) removed

`ua-parser-js` was used only in `src/features/analytics/lib/detect.ts`
(`getDevice`) for a coarse device type. It has been replaced with a small,
dependency-free regex classifier (see `getDevice`), so no AGPL code ships in
the hosted service. The dependency and its version override were removed from
`package.json` on 2026-12-01; `pnpm audit --prod` reports no vulnerabilities.

### Attribution-required assets

- `caniuse-lite` — CC-BY-4.0 (build data).
- `@dicebear/*` avatar collections — MIT AND CC-BY-4.0 (generated avatar art).

### Copyleft libraries that are acceptable as used

- `@img/sharp-libvips-*` — LGPL-3.0-or-later, dynamically linked by `sharp`.
  Do not modify libvips without releasing the changes.
- `lightningcss` — MPL-2.0, build-time only.
- `rollup-plugin-dts` — LGPL-3.0-only, development only.

### Other notable licenses

- Next.js, React, Prisma, rrweb, `@umami/react-zen` (aliased as
  `@talivia/react-zen`), Stripe SDK: MIT/Apache-2.0.
- Dodo SDK: Apache-2.0.
- `isbot`: Unlicense.
