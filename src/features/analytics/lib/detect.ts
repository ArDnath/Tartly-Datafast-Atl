import path from 'node:path';
import { browserName, detectOS } from 'detect-browser';
import ipaddr from 'ipaddr.js';
import maxmind from 'maxmind';
import { getIpAddress, isLocalOrPrivateIp, stripPort } from '@/lib/ip';
import { logger } from '@/lib/logger';
import { safeDecodeURIComponent } from '@/lib/url';

const MAXMIND = 'maxmind';
const MAXMIND_UNAVAILABLE = 'maxmindUnavailable';

const PROVIDER_HEADERS = [
  // Cloudflare headers
  {
    countryHeader: 'cf-ipcountry',
    regionHeader: 'cf-region-code',
    cityHeader: 'cf-ipcity',
  },
  // Vercel headers
  {
    countryHeader: 'x-vercel-ip-country',
    regionHeader: 'x-vercel-ip-country-region',
    cityHeader: 'x-vercel-ip-city',
  },
  // CloudFront headers
  {
    countryHeader: 'cloudfront-viewer-country',
    regionHeader: 'cloudfront-viewer-country-region',
    cityHeader: 'cloudfront-viewer-city',
  },
  // EdgeOne headers (requires custom request headers in Rule Priorities, see: https://edgeone.ai/document/46151)
  {
    countryHeader: 'eo-ipcountry',
    regionHeader: 'eo-region-code',
    cityHeader: 'eo-ipcity',
  },
];

export function getDevice(userAgent: string, screen: string = '') {
  // Permissive, dependency-free device classification. We deliberately avoid
  // ua-parser-js (AGPL-3.0-or-later) here; only a coarse type is needed for
  // analytics breakdowns, so a small regex heuristic is sufficient and keeps
  // the bundle free of copyleft code.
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

  if (type === 'desktop' && screen && +width <= 1920) {
    return 'laptop';
  }

  return type;
}

function getRegionCode(country: string, region: string) {
  if (!country || !region) {
    return undefined;
  }

  return region.includes('-') ? region : `${country}-${region}`;
}

function decodeHeader(s: string | undefined | null): string | undefined | null {
  if (s === undefined || s === null) {
    return s;
  }

  return Buffer.from(s, 'latin1').toString('utf-8');
}

export async function getLocation(ip: string = '', headers: Headers, skipHeaders: boolean) {
  // Ignore local ips. Pure parsing, never a socket: `is-localhost-ip` binds a
  // UDP socket for public addresses, which hangs on Workers (see lib/ip.ts).
  if (!ip || isLocalOrPrivateIp(ip)) {
    return null;
  }

  if (!skipHeaders && !process.env.SKIP_LOCATION_HEADERS) {
    for (const provider of PROVIDER_HEADERS) {
      const countryHeader = headers.get(provider.countryHeader);
      if (countryHeader) {
        const country = decodeHeader(countryHeader);
        const region = decodeHeader(headers.get(provider.regionHeader));
        const city = decodeHeader(headers.get(provider.cityHeader));

        return {
          country,
          region: getRegionCode(country, region),
          city,
        };
      }
    }
  }

  // Database lookup
  if (globalThis[MAXMIND_UNAVAILABLE]) {
    return null;
  }

  if (!globalThis[MAXMIND]) {
    const dir = path.join(process.cwd(), 'geo');

    try {
      globalThis[MAXMIND] = await maxmind.open(path.resolve(dir, 'GeoLite2-City.mmdb'));
    } catch (error) {
      // The database is optional. Locally it may be missing (ENOENT); on
      // Workers the file is not bundled at all and `fs` can fail with an
      // unsupported-module error. Either way geo enrichment is skipped rather
      // than failing the whole collection request. Cloudflare's own
      // `cf-ipcountry` header is the primary source and is handled above.
      globalThis[MAXMIND_UNAVAILABLE] = true;

      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        logger.warn('geo.database.unavailable', {
          message: error instanceof Error ? error.message : String(error),
        });
      }

      return null;
    }
  }

  const result = globalThis[MAXMIND]?.get(stripPort(ip));

  if (result) {
    const country = result.country?.iso_code ?? result?.registered_country?.iso_code;
    const region = result.subdivisions?.[0]?.iso_code;
    const city = result.city?.names?.en;

    return {
      country,
      region: getRegionCode(country, region),
      city,
    };
  }
}

export async function getClientInfo(request: Request, payload: Record<string, any>) {
  const userAgent = payload?.userAgent || request.headers.get('user-agent');
  const ip = payload?.ip || getIpAddress(request.headers);
  const location = await getLocation(ip, request.headers, !!payload?.ip);
  const country = safeDecodeURIComponent(location?.country);
  const region = safeDecodeURIComponent(location?.region);
  const city = safeDecodeURIComponent(location?.city);
  const browser = payload?.browser ?? browserName(userAgent);
  const os = payload?.os ?? (detectOS(userAgent) as string);
  const device = payload?.device ?? getDevice(userAgent, payload?.screen);

  return { userAgent, browser, os, ip, country, region, city, device };
}

export function hasBlockedIp(clientIp: string) {
  const ignoreIps = process.env.IGNORE_IP;

  if (ignoreIps) {
    const ips = [];

    if (ignoreIps) {
      ips.push(...ignoreIps.split(',').map(n => n.trim()));
    }

    return ips.find(ip => {
      if (ip === clientIp) {
        return true;
      }

      // CIDR notation
      if (ip.indexOf('/') > 0) {
        const addr = ipaddr.parse(clientIp);
        const range = ipaddr.parseCIDR(ip);

        if (addr.kind() === range[0].kind() && addr.match(range)) {
          return true;
        }
      }

      return false;
    });
  }

  return false;
}
