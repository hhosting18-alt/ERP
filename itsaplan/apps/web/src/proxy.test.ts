import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { NextRequest, type NextResponse } from 'next/server';
import { proxy } from './proxy';

const COOKIE = 'better-auth.session_token=stale.signature';

let originalApiUrl: string | undefined;

beforeEach(() => {
  originalApiUrl = process.env.API_URL;
});

afterEach(() => {
  if (originalApiUrl === undefined) delete process.env.API_URL;
  else process.env.API_URL = originalApiUrl;
});

function request(path: string, cookie?: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost${path}`, {
    headers: { ...headers, ...(cookie ? { cookie } : {}) },
  });
}

// Every route but /social-media answers synchronously.
function run(path: string, cookie?: string) {
  return proxy(request(path, cookie)) as NextResponse;
}

describe('proxy', () => {
  it('keeps a stale session on the expired screen instead of bouncing it back', () => {
    const res = run('/login?expired=1', COOKIE);
    assert.equal(res.headers.get('location'), null);
  });

  it('expires the stale cookies the api could not clear', () => {
    const res = run('/login?expired=1', `${COOKIE}; __Secure-better-auth.session_data=cached`);
    const cleared = res.headers.getSetCookie();
    assert.equal(cleared.length, 2);
    assert.match(cleared[0]!, /^better-auth\.session_token=;/);
    assert.match(cleared[0]!, /Expires=Thu, 01 Jan 1970/);
    // A `__Secure-` cookie is only accepted back with the attribute its name demands.
    assert.match(cleared[1]!, /^__Secure-better-auth\.session_data=;/);
    assert.match(cleared[1]!, /Secure/);
  });

  it('sends a signed-in user away from the login page', () => {
    const res = run('/login', COOKIE);
    assert.equal(res.headers.get('location'), 'http://localhost/');
  });

  it('sends a visitor without a session to the login page', () => {
    const res = run('/', undefined);
    assert.equal(res.headers.get('location'), 'http://localhost/login');
  });
});

describe('proxy security headers', () => {
  it('serves every page with a content security policy naming the api origin', () => {
    process.env.API_URL = 'http://api.test:3000/';
    const csp = run('/login').headers.get('content-security-policy');
    assert.match(csp!, /(^|; )connect-src 'self' http:\/\/api\.test:3000(;|$)/);
    assert.match(csp!, /(^|; )frame-ancestors 'none'(;|$)/);
    assert.match(csp!, /(^|; )object-src 'none'(;|$)/);
  });

  it('keeps the policy on a redirect and on the expired screen', () => {
    assert.ok(run('/', undefined).headers.get('content-security-policy'));
    assert.ok(run('/login?expired=1', COOKIE).headers.get('content-security-policy'));
  });

  it('leaves the media routes to the headers the api sends', () => {
    assert.equal(run('/media/avatars/u1', COOKIE).headers.get('content-security-policy'), null);
    const document = '/protected-media/projects/KEY/documents/1/assets/x/raw';
    assert.equal(run(document, COOKIE).headers.get('content-security-policy'), null);
  });
});

describe('proxy social media', () => {
  let saved: Record<string, string | undefined>;
  beforeEach(() => {
    saved = {
      POSTIZ_INTERNAL_URL: process.env.POSTIZ_INTERNAL_URL,
      SERVICE_URL_API: process.env.SERVICE_URL_API,
    };
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('sends everyone away while Postiz is not configured', async () => {
    delete process.env.POSTIZ_INTERNAL_URL;
    const res = await proxy(request('/social-media/launches', COOKIE));
    assert.equal(
      res.headers.get('location'),
      'http://localhost/social-media-access?error=not_configured',
    );
  });

  it('sends a visitor without a session to the login page', async () => {
    process.env.POSTIZ_INTERNAL_URL = 'http://postiz.test:4007';
    const res = await proxy(request('/social-media/launches'));
    assert.equal(res.headers.get('location'), 'http://localhost/login');
  });

  it('refuses a page when the api cannot confirm access', async () => {
    process.env.POSTIZ_INTERNAL_URL = 'http://postiz.test:4007';
    process.env.SERVICE_URL_API = 'http://127.0.0.1:9';
    const res = await proxy(
      request('/social-media/launches', COOKIE, { 'sec-fetch-dest': 'document' }),
    );
    assert.equal(
      res.headers.get('location'),
      'http://localhost/social-media-access?error=no_access',
    );
  });

  it('forwards Postiz assets and api calls without the ERP policy', async () => {
    process.env.POSTIZ_INTERNAL_URL = 'http://postiz.test:4007';
    const res = await proxy(
      request('/social-media/_next/static/app.js', COOKIE, { 'sec-fetch-dest': 'script' }),
    );
    assert.equal(
      res.headers.get('x-middleware-rewrite'),
      'http://postiz.test:4007/social-media/_next/static/app.js',
    );
    assert.equal(res.headers.get('content-security-policy'), null);
  });
});
