/**
 * WebCrypto port of the identity helpers in `src/lib/crypto.ts` and
 * `src/features/analytics/lib/{tracking-identity,event-id}.ts`.
 *
 * WHY THIS EXISTS: `node:crypto` works on Workers only through the
 * `nodejs_compat` shim, its `pbkdf2Sync`/`createHash` calls are synchronous and
 * block the single isolate, and the CF-2 OpenNext target should not depend on a
 * Node shim for the ingest hot path. These are `crypto.subtle` equivalents.
 *
 * PARITY IS THE CONTRACT. A visitor/session/event id minted by the Node
 * collector must equal the id minted here, otherwise the dual-run window in
 * CF-2 splits one visitor into two rows. The algorithm is copied exactly:
 *
 *   hash(a, b, ...)      = sha512_hex(a + b + ...)
 *   secret(APP_SECRET)   = sha512_hex(APP_SECRET)
 *   uuid(a, b, secret)   = uuidv5(hash(a + b + sha512_hex(APP_SECRET)), DNS)
 *
 * `cf/lib/identity.test.ts` proves the equivalence against the real Node
 * helpers, not against hand-written fixtures.
 */

const DNS_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const TRACKING_TOKEN_MAX_LENGTH = 100;
const SESSION_BUCKET_MS = 30 * 60 * 1000;

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, '0');
  }
  return out;
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.replace(/-/g, '');
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function digest(algorithm: 'SHA-1' | 'SHA-512', value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest(algorithm, encoder.encode(value)));
}

/** `src/lib/crypto.ts:hash(...args)` — sha512 over the concatenated parts, hex. */
export async function hashHex(...parts: string[]): Promise<string> {
  return toHex(await digest('SHA-512', parts.join('')));
}

/** `hash(APP_SECRET)` — what `secret()` returns on the Node side. */
export async function secretFrom(appSecret: string): Promise<string> {
  return hashHex(appSecret);
}

/** RFC 4122 v5 UUID over a name string, matching the `uuid` package. */
export async function uuidV5(name: string, namespaceUuid: string = DNS_NAMESPACE): Promise<string> {
  const namespace = fromHex(namespaceUuid);
  const nameBytes = encoder.encode(name);
  const input = new Uint8Array(namespace.length + nameBytes.length);
  input.set(namespace, 0);
  input.set(nameBytes, namespace.length);

  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-1', input));
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant

  const hex = toHex(bytes);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

/** `uuid(...parts)` from `src/lib/crypto.ts`. */
export async function uuidFromParts(parts: string[], appSecret: string): Promise<string> {
  const name = await hashHex(...parts, await secretFrom(appSecret));
  return uuidV5(name);
}

/** `getClientEventId(websiteId, clientEventId)` — stable, tenant-scoped PK. */
export function clientEventId(
  websiteId: string,
  eventId: string,
  appSecret: string,
): Promise<string> {
  return uuidFromParts([websiteId, 'client-event', eventId], appSecret);
}

/** `getTrackingVisitorId(websiteId, visitorToken)`. */
export function trackingVisitorId(
  websiteId: string,
  visitorToken: string,
  appSecret: string,
): Promise<string> {
  return uuidFromParts([websiteId, 'visitor', visitorToken], appSecret);
}

/** `getTrackingSessionId(websiteId, sessionToken)`. */
export function trackingSessionId(
  websiteId: string,
  sessionToken: string,
  appSecret: string,
): Promise<string> {
  return uuidFromParts([websiteId, 'session', sessionToken], appSecret);
}

export function truncateToken(token: string): string {
  return token.slice(0, TRACKING_TOKEN_MAX_LENGTH);
}

/**
 * `getSalt(saltRotation, createdAt)` — the hash of the UTC period start.
 *
 * The Node helper calls `date-fns` `startOfDay/Week/Month` (local time) and then
 * `.toUTCString()`. Production runs UTC, so the period boundaries are identical;
 * on a non-UTC host the salt would differ, which is a pre-existing property of
 * the Node collector, not a change introduced here. `TZ=UTC` is set in vitest
 * and in the Workerd runtime.
 */
export function periodStartUtc(rotation: string, epochMs: number): string {
  const date = new Date(epochMs);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();

  if (rotation === 'day') {
    return new Date(Date.UTC(year, month, day)).toUTCString();
  }

  if (rotation === 'week') {
    // date-fns `startOfWeek` defaults to Sunday (weekStartsOn: 0).
    const weekday = date.getUTCDay();
    return new Date(Date.UTC(year, month, day - weekday)).toUTCString();
  }

  return new Date(Date.UTC(year, month, 1)).toUTCString();
}

export async function visitorSalt(rotation: string, epochMs: number): Promise<string> {
  return hashHex(periodStartUtc(rotation, epochMs));
}

/**
 * Cookieless visitor token, from `handler.ts`:
 *   hash(websiteId, ip || 'unknown', userAgent || 'unknown', salt, secret())
 */
export async function deriveVisitorToken(input: {
  websiteId: string;
  ip: string;
  userAgent: string;
  saltRotation: string;
  occurredAt: number;
  appSecret: string;
}): Promise<string> {
  const salt = await visitorSalt(input.saltRotation, input.occurredAt);
  const token = await hashHex(
    input.websiteId,
    input.ip || 'unknown',
    input.userAgent || 'unknown',
    salt,
    await secretFrom(input.appSecret),
  );
  return truncateToken(token);
}

/** Server-side callers without session state: deterministic 30-minute bucket. */
export async function deriveSessionToken(
  visitorToken: string,
  occurredAt: number,
): Promise<string> {
  const bucket = String(Math.floor(occurredAt / SESSION_BUCKET_MS));
  return truncateToken(await hashHex(visitorToken, bucket));
}

export const IDENTITY_CONSTANTS = {
  DNS_NAMESPACE,
  TRACKING_TOKEN_MAX_LENGTH,
  SESSION_BUCKET_MS,
} as const;
