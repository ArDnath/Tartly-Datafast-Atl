import { describe, expect, test } from 'vitest';
import { isLocalOrPrivateIp } from './ip';

/**
 * `isLocalOrPrivateIp` replaced `is-localhost-ip`, which bound a UDP socket for
 * every public address. On Cloudflare Workers that bind never settles, so the
 * request was cancelled as hung (production `/api/send`, 2026-12-04). These
 * cases pin the parsing-only contract.
 */
describe('isLocalOrPrivateIp', () => {
  test.each([
    ['127.0.0.1'],
    ['::1'],
    ['10.1.2.3'],
    ['172.16.0.1'],
    ['172.31.255.255'],
    ['192.168.1.10'],
    ['169.254.1.1'],
    ['100.64.0.1'],
    ['::ffff:127.0.0.1'],
    ['::ffff:10.0.0.1'],
    ['fe80::1'],
    ['fc00::1'],
  ])('treats %s as local/private', ip => {
    expect(isLocalOrPrivateIp(ip)).toBe(true);
  });

  test.each([['8.8.8.8'], ['1.1.1.1'], ['93.184.216.34'], ['2606:4700:4700::1111']])(
    'treats %s as public',
    ip => {
      expect(isLocalOrPrivateIp(ip)).toBe(false);
    },
  );

  test('missing or unparseable input is not looked up', () => {
    expect(isLocalOrPrivateIp(undefined)).toBe(true);
    expect(isLocalOrPrivateIp(null)).toBe(true);
    expect(isLocalOrPrivateIp('')).toBe(true);
    expect(isLocalOrPrivateIp('not-an-ip')).toBe(false);
  });

  test('strips a port before parsing', () => {
    expect(isLocalOrPrivateIp('127.0.0.1:3000')).toBe(true);
    expect(isLocalOrPrivateIp('8.8.8.8:443')).toBe(false);
    expect(isLocalOrPrivateIp('[::1]:3000')).toBe(true);
  });
});
