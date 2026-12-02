import { withDbRetry } from '@/lib/db-retry';
import { logger, serializeError } from '@/lib/logger';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Readiness endpoint.
 *
 * Returns no connection strings, host names, driver versions or stack traces.
 * A failure is deliberately generic so probing this route cannot fingerprint
 * the database or its configuration.
 */
export async function GET() {
  try {
    await withDbRetry(() => prisma.client.$queryRaw`select 1 as ok`, {
      attempts: 2,
      baseDelayMs: 100,
    });

    return Response.json(
      {
        ok: true,
        service: 'tartly',
        database: 'up',
        version: process.env.BUILD_VERSION || 'local',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    // The response stays generic on purpose (no driver/host fingerprinting).
    // The reason is logged server-side so a failing probe is diagnosable.
    logger.error('health.database_unavailable', { error: serializeError(error) });

    return Response.json(
      {
        ok: false,
        service: 'tartly',
        database: 'down',
        version: process.env.BUILD_VERSION || 'local',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
