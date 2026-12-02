import { describe, expect, it } from 'vitest';
import {
  clientLocation,
  decodeHeaderValue,
  getBrowser,
  getDevice,
  getOs,
  getRegionCode,
  locationFromCf,
  locationFromHeaders,
} from './geo';

const CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

describe('getDevice', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', '', 'mobile'],
    ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', '', 'tablet'],
    ['Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0)', '', 'smarttv'],
    ['Mozilla/5.0 (X11; Linux x86_64)', '', 'desktop'],
    ['Mozilla/5.0 (X11; Linux x86_64)', '1440x900', 'laptop'],
    ['Mozilla/5.0 (X11; Linux x86_64)', '2560x1440', 'desktop'],
    ['Mozilla/5.0 (PlayStation 5)', '', 'console'],
  ])('%s with screen %s is %s', (ua, screen, expected) => {
    expect(getDevice(ua, screen)).toBe(expected);
  });
});

describe('geo precedence', () => {
  it('maps cf regionCode to a country-region code', () => {
    expect(locationFromCf({ country: 'US', regionCode: 'CA', city: 'San Jose' })).toEqual({
      country: 'US',
      region: 'US-CA',
      city: 'San Jose',
    });
  });

  it('falls back to the cf region name when no regionCode exists', () => {
    expect(locationFromCf({ country: 'DE', region: 'Bavaria' })?.region).toBe('DE-Bavaria');
  });

  it('does not double-prefix a region that already contains a dash', () => {
    expect(getRegionCode('US', 'US-CA')).toBe('US-CA');
  });

  it('returns null without a country', () => {
    expect(locationFromCf({ city: 'Nowhere' })).toBeNull();
    expect(locationFromCf(undefined)).toBeNull();
    expect(getRegionCode(undefined, 'CA')).toBeUndefined();
  });

  it('reads the cf-* headers as a fallback', () => {
    const headers = new Headers({
      'cf-ipcountry': 'FR',
      'cf-region-code': 'IDF',
      'cf-ipcity': 'Paris',
    });

    expect(locationFromHeaders(headers)).toEqual({
      country: 'FR',
      region: 'FR-IDF',
      city: 'Paris',
    });
  });

  it('decodes the latin-1 city encoding the providers use', () => {
    // UTF-8 bytes for "München" read as latin-1.
    const headers = new Headers({
      'x-vercel-ip-country': 'DE',
      'x-vercel-ip-city': 'MÃ¼nchen',
    });

    expect(locationFromHeaders(headers)?.city).toBe('München');
    expect(decodeHeaderValue(undefined)).toBeUndefined();
  });

  it('prefers request.cf over headers', () => {
    const headers = new Headers({ 'cf-ipcountry': 'FR', 'cf-ipcity': 'Paris' });
    expect(clientLocation({ cf: { country: 'JP', city: 'Tokyo' }, headers })).toEqual({
      country: 'JP',
      region: undefined,
      city: 'Tokyo',
    });
  });

  it('ignores headers when the payload carries its own IP', () => {
    const headers = new Headers({ 'cf-ipcountry': 'FR' });
    expect(clientLocation({ headers, skipHeaders: true })).toBeNull();
  });

  it('returns null when no location signal exists', () => {
    expect(clientLocation({ headers: new Headers() })).toBeNull();
  });
});

describe('user-agent labels', () => {
  it('labels common browsers and operating systems', () => {
    expect(getBrowser(CHROME_UA)).toBe('Chrome');
    expect(getBrowser('Mozilla/5.0 (Windows NT 10.0) Firefox/121.0')).toBe('Firefox');
    expect(getBrowser('Mozilla/5.0 (Macintosh) Version/17.0 Safari/605.1.15')).toBe('Safari');
    expect(getBrowser('Mozilla/5.0 (Windows NT 10.0) Edg/120.0')).toBe('Edge');
    expect(getBrowser('')).toBeNull();

    expect(getOs(CHROME_UA)).toBe('macOS');
    expect(getOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows');
    expect(getOs('Mozilla/5.0 (X11; CrOS x86_64)')).toBe('ChromeOS');
    expect(getOs('')).toBeNull();
  });
});
