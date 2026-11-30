# Operations runbook

Short, concrete procedures for the on-call operator. Every command assumes the
repository and production environment variables are available. Never paste
secrets into a ticket or chat.

> **Retired VPS note (2026-11-30):** the deploy automation below was removed;
> the compose commands remain only for operating the old host manually until
> it is decommissioned.
>
> **Manual compose commands:** `deploy.sh` exports the target SHA as
> `BUILD_VERSION`. Before manually starting or recreating a container, run
> `export BUILD_VERSION=$(cat /opt/tartly/runtime/last-deploy)` so Compose uses
> the image that is actually deployed. Read-only commands (`ps`, `logs`, `exec`,
> `backup.sh`) do not need it.

## 1. Deployment

**Retired 2026-11-30.** The `Deploy production` workflow, `deploy.sh`, the VPS
`Caddyfile` and the ClickHouse low-memory config were removed. No automated
deployment exists, and the new production target is **BLOCKED** on an owner
decision. Do not run `gh workflow run deploy.yml`; that workflow no longer
exists.

Until a new target is chosen, the supported change path is:

1. `pnpm gate` green on the revision to release.
2. Record the revision and take a pre-change PostgreSQL dump
   (`docs/BACKUP_AND_RECOVERY.md`).
3. Apply migrations and start the service with the new target's own procedure,
   then verify `/api/health/live` and `/api/health/ready`.
4. Record the outcome in `docs/PHASES.md`.

Steps 2–4 are **UNVERIFIED** for the new environment because no target has
been provisioned.

## 2. Roll back a release

There is no one-command rollback after 2026-11-30. Prefer a corrective forward
change. If data was damaged, restore from the recorded pre-change dump using
`docs/BACKUP_AND_RECOVERY.md`, then re-run the health endpoints and record both
revisions in `docs/PHASES.md`. The retired VPS workflow rollback
(`allow_previous=true`) is no longer available.

## 3. Readiness fails (database down)

- `/api/health/ready` returns 503 and `database: "down"`.
- Check the PostgreSQL container first:

  ```bash
  cd /opt/tartly/runtime
  docker compose --env-file .env ps postgres
  docker compose --env-file .env logs --tail=100 postgres
  docker stats --no-stream
  ```

- Confirm the disk is not full (`df -h /`) and the container is not OOM-killed
  (`docker inspect --format '{{.State.OOMKilled}}' runtime-postgres-1`).
- Check that the password in `DATABASE_URL` still matches
  `POSTGRES_PASSWORD`; changing one without recreating the database breaks
  authentication.
- The app logs a generic failure; detailed driver errors must not be exposed.

## 4. Event ingestion spike or abuse

Symptoms: event volume far above plan, one IP/domain dominating, Redis/DB/
ClickHouse latency, 429s, or usage-limit emails firing early.

1. Confirm the spike is real and tied to one website/IP:

   ```sql
   select website_id, count(*) from website_event
   where created_at > now() - interval '15 minutes'
   group by 1 order by 2 desc limit 10;
   ```
2. The plan meter pauses billable ingestion at the hard limit; reads stay up.
3. Block an abusive IP with `IGNORE_IP` and redeploy, or suspend the account in
   **Settings → Platform ops**.
4. If a public website ID is being injected from foreign hosts, turn on
   `ENFORCE_TRACKER_ORIGIN=true` after confirming the website domain.
5. Record the action in the audit log (the suspension endpoint does this
   automatically) and notify the owner if legitimate.

## 5. Billing webhook failures

1. Check `billing_event` for `failed` rows and the provider dashboard delivery
   log.
2. Invalid signature: confirm the webhook secret and that the raw body reached
   the handler unmodified (no proxy body rewrite).
3. Replay/duplicate: the unique `webhook-id` makes reprocessing safe. Do not
   delete the event row to "retry"; let the provider retry or re-send.
4. Unknown product ID: checkout fails closed. Add the product ID to the
   environment; never map unknown products to Starter.
5. Past-due/expired: access follows `platform_subscription`. Do not grant access
   from a checkout redirect.

## 6. Payment integration (customer revenue) webhook failures

1. Open the website's **Integrations** settings and check connection status.
2. Confirm the per-website signing secret is present and decrypts.
3. Provider events are deduplicated by provider event ID; a duplicate is safe.
4. If `APP_SECRET` was rotated, confirm the previous key window and run
   `pnpm rotate:provider-secrets`.

## 7. Account compromise or leaked key

1. Suspend the user in **Settings → Platform ops**; this revokes sessions.
2. Revoke website API keys.
3. Rotate the affected provider key or `APP_SECRET` per
   `docs/SECRETS_ROTATION.md`.
4. Preserve audit rows. Do not delete the account until the investigation ends.

## 8. Suspended account

- A suspended user cannot sign in and existing sessions stop resolving.
- A suspended workspace disappears from workspace lists and tenant access
  checks.
- Data is retained. Unsuspend from the same console; the user must sign in
  again.

## 9. Restore

Follow `docs/BACKUP_AND_RECOVERY.md`. A restore is not complete until the app
signs in, reads a dashboard, and ingests one event against both the restored
PostgreSQL database and ClickHouse (when enabled).

## 10. Health endpoints

| Endpoint            | Meaning                             |
| ------------------- | ----------------------------------- |
| `/api/health/live`  | process responds; no database check |
| `/api/health/ready` | database reachable; 503 when not    |
| `/api/health`       | same readiness check (legacy alias) |

Use `live` for container restarts and `ready` for load-balancer traffic.

## 11. Logs and traces

- Logs are JSON lines on stdout/stderr. Each entry has `at`, `level`, `event`,
  and redacted fields.
- Set `ERROR_TRACKING_WEBHOOK` to forward unhandled errors to a collector. A
  reporting failure never breaks a request.
- Search by `event` and tenant IDs, never by a raw secret. If a secret appears
  in a log, rotate it and fix the call site.

## 12. Daily checks

- Readiness green for 24 h.
- Failed billing events = 0, or explained.
- Usage-limit notices sent once per workspace per period.
- Retention job ran at 03:30 UTC; usage notices at 04:00 UTC.
- No unexpected growth in `audit_event`, `billing_event`, or replay storage.
- The newest PostgreSQL and ClickHouse backups exist and are non-zero.
- The worker heartbeat is healthy and consumer lag is bounded.

## 13. Kafka -> ClickHouse worker

```bash
cd /opt/tartly/runtime
docker compose --env-file .env --profile streaming ps worker
docker compose --env-file .env --profile streaming logs --tail=100 worker
```

- `healthy` means the worker wrote `/app/scripts/.worker-heartbeat` in the
  last 60 seconds. It does **not** prove there is no consumer lag; check the
  Kafka consumer group when ingestion looks stale.
- If the worker is down, the app still writes events to Kafka (so PostgreSQL
  attribution keeps working), but ClickHouse-backed dashboards stay stale.
  Restart it with:
  `docker compose --env-file .env --profile streaming up -d --no-deps worker`.
- If Kafka itself is down, the app falls back to direct ClickHouse inserts.
  Restart Kafka and confirm the worker reconnects.
- A poison message is logged and skipped; it never blocks a partition.

## 14. ClickHouse

```bash
cd /opt/tartly/runtime
docker compose --env-file .env ps clickhouse
docker compose --env-file .env exec -T clickhouse clickhouse-client \
  --user talivia --password "$CLICKHOUSE_PASSWORD" --query "SELECT 1"
```

- The container is capped at 2 GB and ClickHouse is capped at 1.5 GB. If the
  kernel OOM-kills it, reduce concurrent analytics use or move ClickHouse to a
  larger host; do not raise the cap without checking total host memory.
- Schema changes are applied by the one-shot `clickhouse-migrate` service.
  There is no automatic deploy after 2026-11-30; apply migrations deliberately
  on the new target and verify before switching traffic.
- Native backups live in `/opt/tartly/backups/clickhouse`.
- `website_event` has two materialized projections (`url_path`,
  `referrer_domain`). A lightweight `DELETE FROM` is refused while
  `lightweight_mutation_projection_mode=throw`, and a query-level override is
  ignored in ClickHouse 25.3. Retention and tenant deletion use
  `ALTER TABLE … DELETE` with `mutations_sync=1` instead. If the job logs
  `retention.clickhouse_failed`, ClickHouse payloads are still present while
  PostgreSQL has been purged; fix the statement before the next run.
- System log tables (`trace_log`, `query_thread_log`, `session_log`) were
  **disabled** in the retired `clickhouse/low-memory.xml`, and the metric
  collectors sampled once a minute. On that 2 vCPU host their default write and
  merge rate held one core continuously with no customer queries running. Apply
  an equivalent limit on the new host before enabling these tables; the old
  config file was removed with the deploy automation.
- If `clickhouse` fails to start after a config change, read
  `docker compose logs clickhouse` and revert the config before switching
  traffic. The former deploy-time guard no longer exists.

## 15. Backup verification

Once a week, confirm the newest files and sizes:

```bash
find /opt/tartly/backups/postgres -name '*.dump' -printf '%TY-%Tm-%Td %s %p\n' | sort | tail -3
find /opt/tartly/backups/clickhouse -maxdepth 1 -mindepth 1 -type d -printf '%TY-%Tm-%Td %p\n' | sort | tail -3
```

A backup job that writes 0 bytes is a failure, not a backup. Record the result
and the last restore rehearsal date in `docs/PHASES.md`.

## 16. Monitoring and alerting

**Current state: nothing is monitored by an external system.** There is no
uptime check, no error tracker, no disk alert, and no notification on a failed
deploy or a silent cron job. This section is the required configuration for
release gate R6; until it exists, R6 is open in
`docs/PRODUCTION_READINESS.md`.

Configure one channel (email or webhook) and one receiver who is on call. Every
alert names the runbook section that resolves it.

| Alert              | Condition                                               | Runbook |
| ------------------ | ------------------------------------------------------- | ------- |
| App down           | `/api/health/ready` fails twice in a row                | §3      |
| Readiness degraded | 200 but `database != "up"`                              | §3      |
| Collector errors   | `POST /api/send` 5xx > 1% for 5 min                     | §4      |
| Ingestion stale    | worker heartbeat older than 5 min                       | §13     |
| Consumer lag       | latest event older than 60 s at p95                     | §13     |
| Disk pressure      | host disk > 75% warning, > 85% critical                 | §14     |
| Backup missing     | newest backup older than 8 h                            | §15     |
| Cron silent        | a daily job has not logged completion in 26 h           | §12     |
| Release failed     | no automated release; operator reports a manual failure | §1, §2  |
| Certificate expiry | TLS expires in < 14 days                                | —       |

Thresholds are initial targets. Phase PR-5 replaces them with measured values.

## 17. Operational drills

Run these on a schedule and record the date and result in
`docs/PRODUCTION_READINESS.md`.

| Drill                          | Cadence     | Pass condition                                    |
| ------------------------------ | ----------- | ------------------------------------------------- |
| Restore PostgreSQL from backup | monthly     | row counts match the source                       |
| Restore ClickHouse from backup | monthly     | schema, ledger, and row counts match              |
| Rollback to the previous SHA   | per release | previous SHA serves traffic, then forward-restore |
| Alert delivery                 | monthly     | a synthetic failure reaches the on-call receiver  |
| Retention job on seeded rows   | monthly     | seeded rows are gone; live rows are intact        |
| Access review                  | quarterly   | every workspace member and API key is expected    |
