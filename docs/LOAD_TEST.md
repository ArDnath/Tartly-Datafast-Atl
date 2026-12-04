# Load and concurrency probe

## 2026-12-02 — Cloudflare slice (CF-1): direct vs queued ingest

Environment: local Linux, `wrangler dev` (workerd) + local D1, single isolate,
same machine. Tool: `scripts/cf-load.mjs` (new; seeds and deletes its own
website). **This is a local measurement, not a deployed load test.** It decides
the CF-1 write-path default; `docs/PRODUCTION_READINESS.md` R7 stays open until
the deployed run in CF-5.

| Mode   | Events | Concurrency | Accepted | Errors | Throughput  | p50     | p95      | p99            | `rows_written`/event     |
| ------ | ------ | ----------- | -------- | ------ | ----------- | ------- | -------- | -------------- | ------------------------ |
| direct | 500    | 10          | 500      | 0      | 139.2 req/s | 68.5 ms | 83.1 ms  | **121.3 ms**   | **5.70**                 |
| queued | 500    | 10          | 500      | 0      | 50.8 req/s  | 43.9 ms | 414.6 ms | **5,548.9 ms** | **5.70** (consumer meta) |

Stored rows in both runs: 500 `website_event`, 50 `session`, 50 `visitor`
(1.20 observable rows per event). `rows_written` includes D1 index writes and
is the cost driver; both paths wrote the same 5.70 rows per event, so the queue
does not reduce write cost — only the timing of the writes changes.

**Decision (measured, not assumed): direct is the default.** The queue returns
faster at p50 (43.9 ms vs 68.5 ms) but its tail is 45× worse locally under a
10-way burst (p99 5,548.9 ms vs 121.3 ms), throughput is lower (50.8 vs 139.2
req/s), and it gives up per-request cost telemetry. `INGEST_MODE=queued` stays
implemented and tested for a future measured need; it is not enabled. Production
behaviour (including Cloudflare's own queue batching) is **UNVERIFIED** until
CF-5.

Reproduce:

```bash
pnpm cf:dev                                  # direct
node scripts/cf-load.mjs --events 500 --concurrency 10 --mode direct
pnpm cf:dev --var INGEST_MODE:queued         # queued
node scripts/cf-load.mjs --events 500 --concurrency 10 --mode queued
```

---

Date: 2026-11-06
Environment: local Linux, single Next.js production process (`next start`),
PostgreSQL 17 at `localhost:5433`, no Redis, no ClickHouse, no external CDN.
Tool: `scripts/load-ingest.mjs` (open-loop enough for a small probe; not a
distributed load generator).

## Result

| Metric           | Value                                        |
| ---------------- | -------------------------------------------- |
| Events requested | 10,000                                       |
| Concurrency      | 50                                           |
| Wall time        | 63.6 s                                       |
| Throughput       | **157.1 req/s**                              |
| HTTP 200         | 10,000                                       |
| Errors           | **0**                                        |
| p50              | **302 ms**                                   |
| p95              | **412 ms**                                   |
| p99              | **480 ms**                                   |
| Max              | 959 ms                                       |
| Rows stored      | 10,001 (1 warm-up event + 10,000 probe)      |
| Usage counter    | **10,001** (exact match; no under/overcount) |

A second, smaller warm-up run (2,000 events / 25 concurrency) produced 236 req/s
with p50 96 ms / p95 140 ms / p99 558 ms. The larger run is the recorded result.

## What this proves

- Ingestion stores every accepted event and the atomic usage counter matches
  the stored row count exactly under 50 concurrent clients.
- The production build serves the collector without errors on a single node.
- The plan limit path was exercised separately: a workspace with no usable
  entitlement now returns `403 workspace-unavailable` before creating a session.

## What this does not prove

- 1M RPS, distributed load, or multi-region behaviour.
- A sustained 30–60 minute soak (memory leaks, GC, socket exhaustion).
- Replay/recording ingestion, which is heavier and separately metered.
- Managed-database network latency; this run used a local PostgreSQL.
- The production Redis/ClickHouse/Kafka path. This run used PostgreSQL only;
  the deployed streaming path is **UNVERIFIED** under load.

## Bug found and fixed by this probe

The first probe used a soft-deleted workspace. The collector created 1,000
sessions and then rejected the events with `usage_limit_reached`, leaving orphan
sessions. The handler now resolves entitlements and reserves the billable event
**before** creating a session or visitor context. A deleted/suspended workspace
returns `403` and writes nothing. Regression test:
`src/features/analytics/server/send/handler.test.ts` ("rejects a website whose
workspace is unavailable before creating a session").

## Reproduce

```bash
# fresh workspace + website with an active Starter plan
REVENUELENS_URL=http://localhost:3000 \
REVENUELENS_WEBSITE_ID=<website-uuid> \
node scripts/load-ingest.mjs --events 10000 --concurrency 50
```

Delete the probe website/events afterwards. Never run this against production
without a disposable website and a maintenance window.
