import { describe, expect, test } from 'bun:test';
import {
  basicCredentials,
  bearerToken,
  hashToken,
  newToken,
  postizCookie,
  postizRedirectUri,
  safeEqual,
} from '../../tokens';

describe('social media OAuth helpers', () => {
  test('tokens are random and hashed deterministically', () => {
    const a = newToken();
    expect(a).not.toBe(newToken());
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).not.toBe(a);
  });

  test('safeEqual compares secrets of any length', () => {
    expect(safeEqual('secret', 'secret')).toBe(true);
    expect(safeEqual('secret', 'secreT')).toBe(false);
    expect(safeEqual('short', 'a much longer value')).toBe(false);
  });

  test('basic credentials are parsed, anything else is refused', () => {
    const header = `Basic ${Buffer.from('client:s3cr:et').toString('base64')}`;
    expect(basicCredentials(header)).toEqual({ clientId: 'client', clientSecret: 's3cr:et' });
    expect(basicCredentials('Bearer x')).toBeNull();
    expect(basicCredentials(`Basic ${Buffer.from('nocolon').toString('base64')}`)).toBeNull();
    expect(basicCredentials(undefined)).toBeNull();
  });

  test('bearer tokens are read from the header only', () => {
    expect(bearerToken('Bearer abc')).toBe('abc');
    expect(bearerToken('Bearer ')).toBeNull();
    expect(bearerToken('Basic abc')).toBeNull();
  });

  test('the redirect uri is the Postiz settings page', () => {
    expect(postizRedirectUri('https://erp.example.com/social-media')).toBe(
      'https://erp.example.com/social-media/settings',
    );
  });

  test('cookies carry the attributes Postiz sets its own with', () => {
    const set = postizCookie('showorg', 'org-1', '.example.com', 60);
    expect(set).toContain('showorg=org-1');
    expect(set).toContain('Domain=.example.com');
    expect(set).toContain('Secure');
    expect(set).toContain('HttpOnly');
    expect(set).toContain('SameSite=None');
    expect(postizCookie('auth', '', '.example.com', 0)).toContain('Expires=Thu, 01 Jan 1970');
  });
});
