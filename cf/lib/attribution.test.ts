import { describe, expect, it } from 'vitest';
import {
  filteredQuery,
  firstTouchSource,
  isOwnedHostname,
  normalizeHostname,
  parseAttribution,
} from './attribution';

describe('parseAttribution', () => {
  it('reads every UTM parameter', () => {
    const result = parseAttribution(
      'https://example.com/pricing?utm_source=newsletter&utm_medium=email&utm_campaign=launch&utm_content=hero&utm_term=analytics',
    );

    expect(result).toMatchObject({
      utmSource: 'newsletter',
      utmMedium: 'email',
      utmCampaign: 'launch',
      utmContent: 'hero',
      utmTerm: 'analytics',
    });
  });

  it('reads all nine click ids, including li_fat_id', () => {
    const result = parseAttribution(
      'https://example.com/?gclid=g1&gclsrc=aw.ds&wbraid=w1&gbraid=gb1&fbclid=f1&msclkid=m1&ttclid=t1&li_fat_id=l1&twclid=tw1',
    );

    expect(result).toMatchObject({
      gclid: 'g1',
      gclsrc: 'aw.ds',
      wbraid: 'w1',
      gbraid: 'gb1',
      fbclid: 'f1',
      msclkid: 'm1',
      ttclid: 't1',
      lifatid: 'l1',
      twclid: 'tw1',
    });
  });

  it('treats missing and empty parameters as null', () => {
    const result = parseAttribution('https://example.com/?utm_source=&utm_medium=%20&gclid=');

    expect(result.utmSource).toBeNull();
    expect(result.utmMedium).toBeNull();
    expect(result.gclid).toBeNull();
    expect(result.fbclid).toBeNull();
  });

  it('truncates oversized values to the 255-char column width', () => {
    const long = 'x'.repeat(400);
    const result = parseAttribution(`https://example.com/?utm_campaign=${long}&fbclid=${long}`);

    expect(result.utmCampaign).toHaveLength(255);
    expect(result.fbclid).toHaveLength(255);
  });

  it('strips OAuth/session secrets from the stored query string', () => {
    const result = parseAttribution(
      'https://example.com/callback?code=abc123&state=xyz&access_token=secret&utm_source=gh&keep=1',
    );

    expect(result.query).not.toContain('code=');
    expect(result.query).not.toContain('state=');
    expect(result.query).not.toContain('access_token');
    expect(result.query).toContain('utm_source=gh');
    expect(result.query).toContain('keep=1');
    // Attribution itself is still parsed — only the stored query is filtered.
    expect(result.utmSource).toBe('gh');
  });

  it('applies the same filter to the referrer query', () => {
    const result = parseAttribution(
      'https://example.com/',
      'https://google.com/search?q=analytics&token=leak',
    );

    expect(result.referrerDomain).toBe('google.com');
    expect(result.referrerQuery).toBe('q=analytics');
  });

  it('honours a per-site ignored-parameter list', () => {
    const result = parseAttribution(
      'https://example.com/?session=abc&ref=partner&utm_source=x',
      null,
      ['Session'],
    );

    expect(result.query).toBe('ref=partner&utm_source=x');
  });

  it('keeps the hash on the path and normalises the host', () => {
    const result = parseAttribution('https://WWW.Example.COM/Features#pricing');
    expect(result.path).toBe('/Features#pricing');
    expect(result.hostname).toBe('example.com');
  });

  it('drops the legacy "/undefined" path like the Node collector', () => {
    expect(parseAttribution('https://example.com/undefined').path).toBe('');
  });

  it('never throws on malformed input', () => {
    expect(() => parseAttribution('not a url')).not.toThrow();
    const result = parseAttribution('');
    expect(result.path).toBe('/');
    expect(result.hostname).toBe('placeholder.invalid');
  });

  it('ignores an unparseable referrer without losing the event', () => {
    const result = parseAttribution('https://example.com/p', 'http://[invalid');
    expect(result.referrerDomain).toBe('');
    expect(result.path).toBe('/p');
  });

  it('does not decode over-long paths past the 500-char column width', () => {
    const result = parseAttribution(`https://example.com/${'a'.repeat(900)}`);
    expect(result.path).toHaveLength(500);
  });
});

describe('filteredQuery', () => {
  it('is case-insensitive for sensitive names', () => {
    const url = new URL('https://example.com/?TOKEN=1&PassWord=2&ok=3');
    expect(filteredQuery(url)).toBe('ok=3');
  });

  it('returns an empty string when every parameter is filtered', () => {
    expect(filteredQuery(new URL('https://example.com/?code=1&state=2'))).toBe('');
  });
});

describe('hostnames', () => {
  it('normalises www and case', () => {
    expect(normalizeHostname('WWW.Example.COM')).toBe('example.com');
    expect(normalizeHostname(null)).toBe('');
  });

  it('treats the domain and its subdomains as owned', () => {
    expect(isOwnedHostname('example.com', ['example.com'])).toBe(true);
    expect(isOwnedHostname('app.example.com', ['example.com'])).toBe(true);
    expect(isOwnedHostname('notexample.com', ['example.com'])).toBe(false);
    expect(isOwnedHostname('example.com.evil.test', ['example.com'])).toBe(false);
  });
});

describe('firstTouchSource', () => {
  it('prefers an explicit UTM source', () => {
    expect(
      firstTouchSource({
        utmSource: 'newsletter',
        referrerDomain: 'google.com',
        siteHostname: 'example.com',
      }),
    ).toBe('newsletter');
  });

  it('marks a missing referrer as direct', () => {
    expect(
      firstTouchSource({ utmSource: null, referrerDomain: '', siteHostname: 'example.com' }),
    ).toBe('direct');
  });

  it('marks a self-referral as direct', () => {
    expect(
      firstTouchSource({
        utmSource: null,
        referrerDomain: 'app.example.com',
        siteHostname: 'example.com',
      }),
    ).toBe('direct');
  });

  it('leaves an external referrer without a UTM source unset', () => {
    expect(
      firstTouchSource({
        utmSource: null,
        referrerDomain: 'google.com',
        siteHostname: 'example.com',
      }),
    ).toBeNull();
  });
});
