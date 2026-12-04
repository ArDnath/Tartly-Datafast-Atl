/**
 * Client geo/device detection for Workers.
 *
 * Ported from `src/features/analytics/lib/detect.ts`. The MaxMind path is
 * deliberately deleted: it reads a `.mmdb` file from disk (`node:fs`), which
 * does not exist on Workers, and `request.cf` already provides country,
 * region and city at the edge for free. The `cf-*` header precedence is kept
 * so the Node side (CF-0..CF-2 dual run) and this Worker classify a request
 * identically.
 */

export interface Location {
  country?: string;
  region?: string;
  city?: string;
}

export interface RequestCf {
  country?: string;
  region?: string;
  regionCode?: string;
  city?: string;
}

export function getDevice(userAgent: string, screen = ''): string {
  const ua = (userAgent || '').toLowerCase();

  let type = 'desktop';
  if (/tablet|ipad|playbook|silk(?!.*mobile)/i.test(ua)) {
    type = 'tablet';
  } else if (
    /mobile|iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|iemobile/i.test(ua)
  ) {
    type = 'mobile';
  } else if (/smarttv|smart-tv|googletv|appletv|hbbtv|pov_tv|netcast/i.test(ua)) {
    type = 'smarttv';
  } else if (/wearable|watch/i.test(ua)) {
    type = 'wearable';
  } else if (/console|xbox|playstation|nintendo/i.test(ua)) {
    type = 'console';
  }

  const [width] = screen.split('x');

  if (type === 'desktop' && screen && Number(width) <= 1920) {
    return 'laptop';
  }

  return type;
}

export function getRegionCode(country?: string, region?: string): string | undefined {
  if (!country || !region) {
    return undefined;
  }

  return region.includes('-') ? region : `${country}-${region}`;
}

/**
 * The provider headers carry UTF-8 bytes interpreted as latin-1 by the runtime
 * (the Node collector does the same conversion). `request.cf` values are
 * already decoded strings and must NOT go through this.
 */
export function decodeHeaderValue(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }

  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i += 1) {
    bytes[i] = value.charCodeAt(i) & 0xff;
  }

  try {
    return new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(bytes);
  } catch {
    return value;
  }
}

const HEADER_PROVIDERS = [
  { country: 'cf-ipcountry', region: 'cf-region-code', city: 'cf-ipcity' },
  {
    country: 'x-vercel-ip-country',
    region: 'x-vercel-ip-country-region',
    city: 'x-vercel-ip-city',
  },
  {
    country: 'cloudfront-viewer-country',
    region: 'cloudfront-viewer-country-region',
    city: 'cloudfront-viewer-city',
  },
  { country: 'eo-ipcountry', region: 'eo-region-code', city: 'eo-ipcity' },
] as const;

/** Country/region/city from the `cf` object Cloudflare attaches to a request. */
export function locationFromCf(cf: RequestCf | undefined): Location | null {
  if (!cf?.country) {
    return null;
  }

  return {
    country: cf.country,
    region: getRegionCode(cf.country, cf.regionCode ?? cf.region),
    city: cf.city,
  };
}

/** Header fallback, used when a request has no `cf` object (plain fetch/local). */
export function locationFromHeaders(headers: Headers): Location | null {
  for (const provider of HEADER_PROVIDERS) {
    const country = headers.get(provider.country);
    if (country) {
      return {
        country: decodeHeaderValue(country),
        region: getRegionCode(
          decodeHeaderValue(country),
          decodeHeaderValue(headers.get(provider.region)),
        ),
        city: decodeHeaderValue(headers.get(provider.city)),
      };
    }
  }

  return null;
}

/**
 * `request.cf` first (authoritative on Workers), provider headers second.
 * `skipHeaders` mirrors the collector's per-payload IP override: a server-side
 * caller that supplies its own IP must not inherit the request's edge location.
 */
export function clientLocation(input: {
  cf?: RequestCf;
  headers: Headers;
  skipHeaders?: boolean;
}): Location | null {
  const fromCf = locationFromCf(input.cf);
  if (fromCf) return fromCf;
  if (input.skipHeaders) return null;
  return locationFromHeaders(input.headers);
}

/** Coarse browser label; `detect-browser` is a Node dependency, not ported. */
export function getBrowser(userAgent: string): string | null {
  const ua = userAgent || '';
  if (!ua) return null;
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\/|CriOS\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return null;
}

export function getOs(userAgent: string): string | null {
  const ua = userAgent || '';
  if (!ua) return null;
  if (/Windows NT/.test(ua)) return 'Windows';
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return null;
}
