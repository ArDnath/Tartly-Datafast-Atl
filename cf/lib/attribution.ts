/**
 * URL attribution parsing, ported from the Node collector.
 *
 * Sources of truth:
 *   - `src/features/analytics/server/send/handler.ts` (UTM + click-id reads)
 *   - `src/features/analytics/lib/attribution-query.ts` (sensitive-param filter)
 *
 * The filter matters for privacy, not only for tidiness: without it the D1
 * `url_query` column would record OAuth codes, session ids and bearer-ish
 * tokens that land in the landing URL. CF-0 stored the raw query string, so
 * this is a fixed defect, not a new preference.
 */

const SENSITIVE_QUERY_PARAMS = new Set([
  '_tlv',
  'access_token',
  'auth',
  'authorization',
  'code',
  'id_token',
  'password',
  'refresh_token',
  'secret',
  'session_id',
  'session_state',
  'state',
  'token',
]);

/** Postgres column widths (`@db.VarChar`) for the attribution columns. */
const MAX_ATTRIBUTION_LENGTH = 255;
const MAX_URL_PART_LENGTH = 500;
const MAX_REFERRER_DOMAIN_LENGTH = 500;
const MAX_HOSTNAME_LENGTH = 100;

export interface Attribution {
  path: string;
  query: string;
  referrerPath: string;
  referrerQuery: string;
  referrerDomain: string;
  hostname: string;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  gclid: string | null;
  gclsrc: string | null;
  wbraid: string | null;
  gbraid: string | null;
  fbclid: string | null;
  msclkid: string | null;
  ttclid: string | null;
  lifatid: string | null;
  twclid: string | null;
}

function param(url: URL, name: string): string | null {
  const value = url.searchParams.get(name);
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  return trimmed.slice(0, MAX_ATTRIBUTION_LENGTH);
}

function safeDecode(value: string): string {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

export function filteredQuery(url: URL, ignoredQueryParams: string[] = []): string {
  const ignored = new Set([
    ...SENSITIVE_QUERY_PARAMS,
    ...ignoredQueryParams.map(item => item.toLowerCase()),
  ]);
  const params = new URLSearchParams(url.search);

  for (const key of [...params.keys()]) {
    if (ignored.has(key.toLowerCase())) {
      params.delete(key);
    }
  }

  return params.toString();
}

export function normalizeHostname(hostname: string | null | undefined): string {
  return (hostname ?? '')
    .toLowerCase()
    .replace(/^www\./, '')
    .slice(0, MAX_HOSTNAME_LENGTH);
}

/**
 * Parse a beacon URL (and optional referrer) into the columns `website_event`
 * stores. Never throws: a malformed URL degrades to "/" rather than dropping
 * the event.
 */
export function parseAttribution(
  rawUrl: string,
  rawReferrer?: string | null,
  ignoredQueryParams: string[] = [],
): Attribution {
  let current: URL;
  try {
    current = new URL(rawUrl, 'https://placeholder.invalid');
  } catch {
    current = new URL('https://placeholder.invalid/');
  }

  // The product stores `pathname + hash`, and treats the literal "/undefined"
  // (an older tracker bug) as the empty path.
  let path = current.pathname === '/undefined' ? '' : safeDecode(current.pathname + current.hash);
  path = path.slice(0, MAX_URL_PART_LENGTH);

  let referrerPath = '';
  let referrerQuery = '';
  let referrerDomain = '';

  if (rawReferrer) {
    try {
      const referrer = new URL(rawReferrer, current);
      referrerPath = safeDecode(referrer.pathname).slice(0, MAX_URL_PART_LENGTH);
      referrerQuery = filteredQuery(referrer, ignoredQueryParams).slice(0, MAX_URL_PART_LENGTH);
      referrerDomain = normalizeHostname(referrer.hostname).slice(0, MAX_REFERRER_DOMAIN_LENGTH);
    } catch {
      // Unparseable referrer: keep it empty, the event still belongs to the site.
    }
  }

  return {
    path,
    query: filteredQuery(current, ignoredQueryParams).slice(0, MAX_URL_PART_LENGTH),
    referrerPath,
    referrerQuery,
    referrerDomain,
    hostname: normalizeHostname(current.hostname),
    utmSource: param(current, 'utm_source'),
    utmMedium: param(current, 'utm_medium'),
    utmCampaign: param(current, 'utm_campaign'),
    utmContent: param(current, 'utm_content'),
    utmTerm: param(current, 'utm_term'),
    gclid: param(current, 'gclid'),
    gclsrc: param(current, 'gclsrc'),
    wbraid: param(current, 'wbraid'),
    gbraid: param(current, 'gbraid'),
    fbclid: param(current, 'fbclid'),
    msclkid: param(current, 'msclkid'),
    ttclid: param(current, 'ttclid'),
    lifatid: param(current, 'li_fat_id'),
    twclid: param(current, 'twclid'),
  };
}

/** Host equal to, or a subdomain of, one of the owned domains. */
export function isOwnedHostname(hostname: string, ownedDomains: (string | null | undefined)[]) {
  if (!hostname) return false;
  const normalized = normalizeHostname(hostname);

  return ownedDomains.filter(Boolean).some(domain => {
    const owned = normalizeHostname(String(domain));
    return normalized === owned || normalized.endsWith(`.${owned}`);
  });
}

/**
 * The first recorded touch. `direct` when no campaign source exists and the
 * referrer is absent or is one of the site's own domains, matching
 * `handler.ts`:
 *   source: utmSource || (!referrerDomain || ownedReferrer ? 'direct' : undefined)
 */
export function firstTouchSource(input: {
  utmSource: string | null;
  referrerDomain: string;
  siteHostname: string;
  ownedDomains?: string[];
}): string | null {
  if (input.utmSource) return input.utmSource;

  const owned = isOwnedHostname(input.referrerDomain, [
    input.siteHostname,
    ...(input.ownedDomains ?? []),
  ]);

  if (!input.referrerDomain || owned) return 'direct';
  return null;
}
