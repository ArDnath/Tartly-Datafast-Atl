import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { runAnalyticsRetentionJob } from '@/features/system/cron/jobs/analytics-retention';
import { runAuthMaintenanceJob } from '@/features/system/cron/jobs/auth-maintenance';
import { runOperationalDataRetentionJob } from '@/features/system/cron/jobs/data-retention';
import { runProviderWebhookCleanupJob } from '@/features/system/cron/jobs/provider-webhook-cleanup';
import { runUsageNoticeJob } from '@/features/system/cron/jobs/usage-notices';

/**
 * Cron entry point for Cloudflare Cron Triggers.
 *
 * A Worker has no long-lived process, so the in-process `croner` scheduler in
 * `src/features/system/cron` cannot run. `wrangler.app.jsonc` declares the same
 * five schedules as Cron Triggers, and `scripts/cf-app-postbuild.mjs` adds a
 * `scheduled` handler to the Worker that calls this route with the job name.
 *
 * Auth is a bearer secret (`CRON_SECRET`, uploaded with `wrangler secret put`).
 * The route is not reachable without it, so the public edge cannot trigger
 * retention deletes.
 */
const JOBS = {
  'provider-webhook-cleanup': runProviderWebhookCleanupJob,
  'auth-maintenance': runAuthMaintenanceJob,
  'analytics-retention': runAnalyticsRetentionJob,
  'operational-data-retention': runOperationalDataRetentionJob,
  'usage-notices': runUsageNoticeJob,
} as const;

type JobName = keyof typeof JOBS;

function isJobName(value: string | null): value is JobName {
  return value !== null && Object.hasOwn(JOBS, value);
}

async function handle(request: Request) {
  const expected = process.env.CRON_SECRET?.trim();

  if (!expected) {
    return NextResponse.json({ error: 'cron_not_configured' }, { status: 503 });
  }

  const authorization = request.headers.get('authorization') ?? '';

  if (authorization !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const job = new URL(request.url).searchParams.get('job');

  if (!isJobName(job)) {
    return NextResponse.json({ error: 'unknown_job' }, { status: 400 });
  }

  const startedAt = Date.now();

  try {
    // Every job takes an optional options object with defaults, so an empty
    // call runs the production configuration.
    const runJob = JOBS[job] as () => Promise<unknown>;
    const result = await runJob();

    logger.info('cron.job.completed', {
      job,
      durationMs: Date.now() - startedAt,
    });

    return NextResponse.json({ ok: true, job, result: result ?? null });
  } catch (error) {
    logger.error('cron.job.failed', {
      job,
      durationMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : String(error),
    });

    return NextResponse.json({ ok: false, job }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return handle(request);
}

export async function GET(request: Request) {
  return handle(request);
}
