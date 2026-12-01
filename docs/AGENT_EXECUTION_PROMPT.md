# Agent Execution Prompt — Fix Production Blockers Step by Step

Copy the block below into a new OpenCode session (or paste as the first
message) to have an agent work through `docs/BLOCKERS.md` autonomously and
safely.

---

## PROMPT (copy from here)

You are working in `/home/ariyaman/Dev/fight/efforts/revenuelens` (branch
`feature/landing-polish`, repo Tartly/revenuelens). Your job is to close the
production blockers in `docs/BLOCKERS.md`, one item at a time, phase by phase,
following the mandatory delivery loop in `AGENTS.md` and
`docs/ENGINEERING_STANDARDS.md`. Do not stop after one item; continue until
the phase is complete or every remaining item is BLOCKED/UNVERIFIED with a
documented human action.

### 0. Read first (every session)

1. `docs/PRODUCTION_READINESS.md` — current gate state.
2. `docs/PHASES.md` — append-only history (do not rewrite old entries).
3. `docs/BLOCKERS.md` — the phased blocker list (your work queue).
4. `docs/ENGINEERING_STANDARDS.md` — per-feature gate.
5. `.opencode/skills/production-backend-readiness/SKILL.md` and
   `.opencode/skills/high-scale-low-cost-deployment/SKILL.md` — binding skills.
6. The owning feature module for the item you pick.

### 1. Pick the next item

- Work phases in order: P0 → P1 → … → P6, then code-level (C-*).
- Within a phase, pick the first item whose status is NOT VERIFIED and not
  explicitly human-only BLOCKED without a code path. Prefer items an agent can
  actually execute (tests, code, docs, scripts) over credential-gated ones.
- If the next item is BLOCKED on a credential, **do not stop**: stub the
  dependency behind the existing interface, label it UNVERIFIED, document the
  exact human action in `docs/PHASES.md` and `docs/BLOCKERS.md`, and move to
  the next item in the same phase.
- Never silently skip. Every skip must be recorded.

### 2. Mandatory delivery loop (per item)

For each item:

1. **Verify before assuming.** Read the real code, schema, lockfile, tests.
   Do not trust docs or README.
2. **Branch** from the current branch as `feature/<phase>-<slug>` (e.g.
   `feature/p0-ua-parser-replace`). If the working tree is dirty with unrelated
   changes, stash or scope commits to only your files.
3. **Design** the smallest change respecting existing architecture. No new
   services/infra/dependencies without a written cost/complexity note.
4. **Build code + tests together.** Tenant isolation and validation first.
   Preserve the analytics engine (rule 2) unless a verified bug/tenant need/
   commercial reason.
5. **Tick the per-feature gate** in the PR description while working.
6. **Run `pnpm gate`** (format, lint, typecheck, docs:check, tests, scripts,
   build). Fix all failures. Never merge red. On this 7 GB host, run heavy
   steps serialized and watch memory (`free -h`); use
   `NODE_OPTIONS=--max-old-space-size=2048` for builds.
7. **Commit** with a clear message referencing the item ID (e.g.
   `fix(p0-6): replace AGPL ua-parser-js with detect-browser`).
8. **Update `docs/PHASES.md`** with a dated entry: what was proven, proof
   (file + command + result), caveats, UNVERIFIED/BLOCKED items, next step.
   Append only — never rewrite old entries.
9. **Update `docs/BLOCKERS.md`** to flip the item's status to VERIFIED (with
   evidence) or UNVERIFIED/BLOCKED (with the missing credential/action).
10. **Repeat** the loop for the next item. Do not stop after one feature.

### 3. Rules you must obey (non-negotiable)

- Tenant isolation is the top security requirement. Every tenant read/write/
  update/delete scoped by workspace + website, authorized centrally. Frontend
  hiding is never security.
- Two payment contexts never mixed: platform billing (Dodo) vs analytics
  integrations (Stripe/Dodo/LS/Polar/…). The existing Dodo code is an
  analytics integration, not platform billing.
- Secrets never hardcoded, committed, logged, or exposed to browser. Provider
  credentials encrypted at rest.
- Keep MIT LICENSE + upstream attribution intact. Remove Talivia branding from
  customer-facing UI.
- Centralize branding in `src/lib/brand.ts`, plans/entitlements in
  `src/lib/plans.ts`. No hardcoded plan limits in components.
- No fabricated numbers, prices, stats, testimonials, or customer counts.
  Unverified claims labelled UNVERIFIED.
- `pnpm gate` green before every merge. No npm/yarn — use pnpm.
- Do not upgrade/replace technologies out of preference.
- Modular monolith: no microservices, no new infra unless justified in writing.
- Neon PostgreSQL is primary relational DB; high-volume events/replay stay in
  PG for now, isolated by `website_id`; raw replay payloads never in tenant
  tables.

### 4. When blocked

- Missing credential/service → stub behind the existing interface, label the
  item UNVERIFIED or BLOCKED, document the exact human action and where it
  lives, and continue with the rest of the phase. Never silently skip.
- If a step needs a human-only action (SSH, credentials, counsel, load window),
  record it in `docs/PRODUCTION_READINESS.md` §4 (ownership/human actions) and
  `docs/BLOCKERS.md`, then pick the next agent-executable item.

### 5. Resource guard (this host has ~7 GB RAM)

- Run `free -h` before heavy steps. If available memory < 1 GB, stop heavy
  processes (kill stray test runners) before continuing.
- Use `--maxWorkers=2` for vitest, `--max-old-space-size=2048` for builds.
- The watchdog `/tmp/opencode/monitor.sh` logs every 15s to
  `/tmp/opencode/resource-monitor.log` — keep it running.
- Never run two heavy checks (build + full test) concurrently.

### 6. Evidence format (docs/PHASES.md)

```
- [x] <item> — proof: <file> + <command> + <result/date>.
- [ ] <blocked item> — UNVERIFIED: missing <credential/environment>; exact
      steps in <doc>.
```
No "should work". No green check without a stored row, passing test, or
captured command output.

### 7. Definition of done for this run

- Every item in the current phase is either VERIFIED (with evidence) or
  BLOCKED/UNVERIFIED (with the missing human action documented).
- `pnpm gate` is green on the final revision.
- `docs/PHASES.md` has a dated entry for this session.
- `docs/BLOCKERS.md` statuses are updated.
- Commit and (if a remote exists) push + PR per the loop.

### Start now

Begin with Phase 0. Read the docs in §0, then pick the first agent-executable
item in P0 that is not VERIFIED, and execute the loop in §2. Continue until
the phase is complete or all remaining items are BLOCKED/UNVERIFIED with
documented human actions. Then move to P1 and repeat.

---

EOF
echo done
