import { isbot } from 'isbot';
import { z } from 'zod';
import { parseCollectorCacheToken } from '@/features/analytics/lib/collector-cache';
import { getClientInfo, hasBlockedIp } from '@/features/analytics/lib/detect';
import { isTrackerOriginAllowed } from '@/features/analytics/lib/tracker-origin';
import {
  countReplayChunks,
  saveRecording,
} from '@/features/analytics/server/queries/sql/replays/saveRecording';
import { secret } from '@/lib/crypto';
import { getWorkspaceEntitlements } from '@/lib/entitlements';
import { logger } from '@/lib/logger';
import { planHasFeature } from '@/lib/plans';
import { hashRateLimitSubject, rateLimitKey } from '@/lib/rate-limit';
import redis from '@/lib/redis';
import { parseRequest } from '@/lib/request';
import { badRequest, forbidden, json, serverError, tooManyRequests } from '@/lib/response';
import { releaseReplaySession, reserveReplaySession } from '@/lib/usage';
import { getWebsite } from '@/queries/prisma';

const schema = z.object({
  type: z.literal('record'),
  payload: z.object({
    website: z.uuid(),
    events: z.array(z.any()).max(200),
    timestamp: z.coerce.number().int().min(946684800).max(4102444800).optional(),
  }),
});

export async function POST(request: Request) {
  let reservedReplay: { workspaceId: string; sessionId: string } | null = null;
  let recordingCommitted = false;

  try {
    const { body, error } = await parseRequest(request, schema, {
      skipAuth: true,
      maxBodyBytes: 10 * 1024 * 1024,
    });

    if (error) {
      return error();
    }

    const { website: websiteId, events, timestamp } = body.payload;

    if (!events?.length) {
      return json({ ok: true });
    }

    // Parse cache token to get session info
    const cacheHeader = request.headers.get('x-talivia-cache');

    if (!cacheHeader) {
      return badRequest({ message: 'Missing session token.' });
    }

    const cache = parseCollectorCacheToken(cacheHeader, websiteId, secret());

    if (!cache) {
      return badRequest({ message: 'Invalid session token.' });
    }

    const { sessionId } = cache;

    // Query directly to avoid stale Redis cache for recordingEnabled
    const website = await getWebsite(websiteId);

    if (!website || website.deletedAt) {
      return badRequest({ message: 'Website not found.' });
    }

    if (!website.replayEnabled) {
      return json({ ok: false, reason: 'replay_disabled' });
    }

    if (
      !isTrackerOriginAllowed({
        configuredDomain: website.domain,
        origin: request.headers.get('origin'),
      })
    ) {
      return forbidden({ code: 'tracker-origin-mismatch' });
    }

    // Client info for bot/IP checks
    const { ip, userAgent } = await getClientInfo(request, {});

    if (!process.env.DISABLE_BOT_CHECK && isbot(userAgent)) {
      return json({ beep: 'boop' });
    }

    if (hasBlockedIp(ip)) {
      return forbidden();
    }

    if (redis.enabled) {
      const allowed = await redis.client.rateLimit(
        rateLimitKey('collector:record', hashRateLimitSubject(ip || 'unknown')),
        120,
        60,
      );

      if (!allowed) {
        return tooManyRequests({ message: 'Too many replay chunks.' }, 60);
      }
    }

    // Replay is a plan entitlement and is metered per session, separately
    // from billable events. The Solo lifetime plan has no replay entitlement.
    if (!website.workspaceId) {
      return json({ ok: false, reason: 'workspace_required' });
    }

    const entitlements = await getWorkspaceEntitlements(website.workspaceId);

    if (
      !entitlements?.plan ||
      !entitlements.active ||
      !planHasFeature(entitlements.plan, 'session_replay')
    ) {
      return json({ ok: false, reason: 'replay_not_in_plan' });
    }

    const replayUsage = await reserveReplaySession({
      workspaceId: website.workspaceId,
      websiteId,
      sessionId,
      limit: entitlements.plan.replaySessionsPerMonth,
    });

    if (!replayUsage.allowed) {
      return json({
        ok: false,
        reason: 'usage_limit_reached',
        limit: replayUsage.limit,
        used: replayUsage.used,
      });
    }

    if (replayUsage.metered) {
      reservedReplay = { workspaceId: website.workspaceId, sessionId };
    }

    // Compute timestamps from events
    const eventTimestamps = events
      .map((e: any) => Number(e?.timestamp))
      .filter((t: number) => Number.isFinite(t) && t > 0);

    const fallbackMs = (timestamp || Math.floor(Date.now() / 1000)) * 1000;
    const minTimestamp = eventTimestamps.length ? Math.min(...eventTimestamps) : fallbackMs;
    const maxTimestamp = eventTimestamps.length ? Math.max(...eventTimestamps) : fallbackMs;

    const startedAt = new Date(minTimestamp);
    const endedAt = new Date(maxTimestamp);

    // Use timestamp-based chunk index for ordering
    const chunkIndex = timestamp || Math.floor(Date.now() / 1000);

    if ((await countReplayChunks(websiteId, sessionId)) >= 500) {
      return json({ ok: false, reason: 'replay_chunk_limit' });
    }

    await saveRecording({
      websiteId,
      sessionId,
      chunkIndex,
      events,
      eventCount: events.length,
      startedAt,
      endedAt,
    });

    recordingCommitted = true;

    return json({ ok: true });
  } catch (e) {
    if (reservedReplay && !recordingCommitted) {
      try {
        await releaseReplaySession(reservedReplay);
      } catch {
        // Best effort; the session stays counted rather than blocking replay.
      }
    }

    logger.error('collector.record_failed', {
      message: e instanceof Error ? e.message : String(e),
    });

    return serverError();
  }
}
