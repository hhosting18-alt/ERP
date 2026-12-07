import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// Pure helpers of the OAuth provider, kept free of the database so unit tests import
// them directly.

export const CODE_TTL_SECONDS = 60;
export const ACCESS_TTL_SECONDS = 300;

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Constant-time comparison of two secrets of any length: both sides are hashed first
// so the lengths always match.
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(
    createHash('sha256').update(a).digest(),
    createHash('sha256').update(b).digest(),
  );
}

// client_secret_basic credentials, or null when the header carries none.
export function basicCredentials(
  header: string | undefined | null,
): { clientId: string; clientSecret: string } | null {
  if (!header?.startsWith('Basic ')) return null;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const sep = decoded.indexOf(':');
  if (sep < 0) return null;
  return {
    clientId: decodeURIComponent(decoded.slice(0, sep)),
    clientSecret: decodeURIComponent(decoded.slice(sep + 1)),
  };
}

export function bearerToken(header: string | undefined | null): string | null {
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

// Postiz's GENERIC provider always sends ${FRONTEND_URL}/settings as its redirect_uri.
export function postizRedirectUri(frontendUrl: string): string {
  return `${frontendUrl}/settings`;
}

// A Set-Cookie value on the parent domain Postiz reads its own cookies from, with the
// attributes Postiz itself uses so this one replaces the Postiz-set one.
export function postizCookie(
  name: string,
  value: string,
  domain: string,
  maxAgeSeconds: number,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Domain=${domain}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'Secure',
    'HttpOnly',
    'SameSite=None',
  ];
  if (maxAgeSeconds <= 0) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  return parts.join('; ');
}
