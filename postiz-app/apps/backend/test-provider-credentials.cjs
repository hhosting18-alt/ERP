// Tests for provider-credentials + provider-setup, run against the COMPILED
// backend (apps/backend/dist), i.e. the JavaScript the postiz container runs.
//   cd apps/backend && node --test test-provider-credentials.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'provider-setup-'));
const SETTINGS = path.join(tmpDir, 'provider-credentials.json');

// The ERP deployment's environment; every network key passed but empty.
process.env.PROVIDER_SETTINGS_FILE = SETTINGS;
process.env.MAIN_URL = 'https://erp.zescorp.com';
process.env.FRONTEND_URL = 'https://erp.zescorp.com/social-media';
process.env.NEXT_PUBLIC_BACKEND_URL = 'https://erp.zescorp.com/social-media/api';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:1';
delete process.env.HIDE_UNCONFIGURED_PROVIDERS;
delete process.env.PROVIDER_SETUP_UI;

const dist = path.join(__dirname, 'dist');
const lib = (p) => require(path.join(dist, 'libraries/nestjs-libraries/src', p));
const app = (p) => require(path.join(dist, 'apps/backend/src', p));

const creds = lib('integrations/provider.credentials');
for (const v of Object.values(creds.PROVIDER_CREDENTIALS).flat(2)) process.env[v] = '';
const settings = lib('integrations/provider.settings');
const { PROVIDER_SETUP_GUIDES } = lib('integrations/provider.setup.guide');
const { IntegrationManager, socialIntegrationList } = lib('integrations/integration.manager');
const { InstagramStandaloneProvider } = lib('integrations/social/instagram.standalone.provider');
const redis = lib('redis/redis.service');
const { IntegrationsController } = app('api/routes/integrations.controller');
const { ProviderSetupController } = app('api/routes/provider.setup.controller');

// In-memory Redis.
const store = new Map();
redis.ioRedis.set = async (k, v) => { store.set(k, v); return 'OK'; };
redis.ioRedis.get = async (k) => store.get(k) ?? null;
redis.ioRedis.del = async (k) => (store.delete(k) ? 1 : 0);

const manager = new IntegrationManager();
const controller = new IntegrationsController(manager, {}, {}, {});
const org = { id: 'org-1', users: [{ role: 'ADMIN', disabled: false }] };
const connect = (id) =>
  controller.getIntegrationUrl(id, undefined, undefined, undefined, undefined, org);

// A fresh process: every network variable empty, no settings file.
const reset = () => {
  try { fs.unlinkSync(SETTINGS); } catch {}
  for (const v of settings.MANAGED_VARIABLES) process.env[v] = '';
  settings.resetProviderSettingsForTests();
  settings.applyProviderSettings();
};
const withEnv = async (vars, fn) => {
  const saved = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; process.env[k] = vars[k]; }
  try { return await fn(); } finally {
    for (const k of Object.keys(vars)) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  }
};
const providerSource = (() => {
  const dir = path.join(__dirname, '../../libraries/nestjs-libraries/src/integrations/social');
  const out = {};
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.provider.ts'))) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    const m = s.match(/identifier\s*=\s*'([^']+)'/);
    if (m) out[m[1]] = s;
  }
  return out;
})();

// ---------------------------------------------------------------- the bug
test('reproduces the reported bug: provider builds client_id= with empty keys', async () => {
  const { url } = await new InstagramStandaloneProvider().generateAuthUrl();
  assert.match(url, /^https:\/\/www\.instagram\.com\/oauth\/authorize\?enable_fb_login=0&client_id=&redirect_uri=/);
});

// ---------------------------------------------------------------- connect
test('unconfigured network: Add Channel gets the setup page URL, never the dead OAuth page', async () => {
  reset();
  store.clear();
  const res = await connect('instagram-standalone');
  assert.deepEqual(res, { url: 'https://erp.zescorp.com/social-media/api/provider-setup/instagram-standalone' });
  assert.equal(store.size, 0, 'no OAuth state stored');
});

test('PROVIDER_SETUP_UI=false falls back to the plain refusal', async () => {
  await withEnv({ PROVIDER_SETUP_UI: 'false' }, async () => {
    const res = await connect('instagram-standalone');
    assert.deepEqual(res, { err: true, reason: 'not_configured', missing: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'] });
  });
});

test('configured network still connects with its real client_id', async () => {
  await withEnv({ INSTAGRAM_APP_ID: '987654321', INSTAGRAM_APP_SECRET: 's3cret' }, async () => {
    const res = await connect('instagram-standalone');
    assert.match(res.url, /^https:\/\/www\.instagram\.com\/oauth\/authorize\?.*client_id=987654321&/);
  });
});

test('key-less networks are never sent to setup', async () => {
  for (const id of ['bluesky', 'nostr', 'lemmy', 'wordpress', 'devto', 'medium', 'hashnode', 'listmonk', 'skool', 'moltbook']) {
    assert.deepEqual(creds.missingProviderCredentials(id, {}), [], id);
  }
});

test('unknown provider is still rejected as before', async () => {
  await assert.rejects(() => connect('not-a-network'), /Integration not allowed/);
});

// ---------------------------------------------------------------- list
test('Add Channel lists every network by default', async () => {
  const { social } = await manager.getAllIntegrations();
  assert.equal(social.length, socialIntegrationList.length);
  assert.ok(social.some((p) => p.identifier === 'instagram-standalone'));
});

test('HIDE_UNCONFIGURED_PROVIDERS=true still hides them when wanted', async () => {
  await withEnv({ HIDE_UNCONFIGURED_PROVIDERS: 'true' }, async () => {
    const ids = (await manager.getAllIntegrations()).social.map((p) => p.identifier);
    assert.ok(!ids.includes('instagram-standalone'));
    assert.ok(ids.includes('bluesky'));
  });
});

// ---------------------------------------------------------------- guides
test('every network that needs keys has a setup guide', () => {
  for (const id of Object.keys(creds.PROVIDER_CREDENTIALS)) assert.ok(PROVIDER_SETUP_GUIDES[id], id);
  for (const id of Object.keys(PROVIDER_SETUP_GUIDES)) assert.ok(providerSource[id], `guide for unknown provider ${id}`);
});

test('each guide asks for every required key, and only keys its provider reads', () => {
  for (const [id, g] of Object.entries(PROVIDER_SETUP_GUIDES)) {
    const names = g.fields.map((f) => f.name);
    for (const req of creds.PROVIDER_CREDENTIALS[id][0]) assert.ok(names.includes(req), `${id} misses ${req}`);
    for (const n of names) assert.ok(providerSource[id].includes(n), `${id} does not read ${n}`);
    assert.ok(g.steps.length >= 2 && /^https:\/\//.test(g.console), id);
  }
});

test('the redirect URL shown is the one each provider really sends', () => {
  for (const [id, g] of Object.entries(PROVIDER_SETUP_GUIDES)) {
    const sends = providerSource[id].includes(`/integrations/social/${id}`);
    assert.equal(g.redirect, sends, `${id}: guide redirect=${g.redirect}, provider sends=${sends}`);
    if (g.redirect) assert.ok(g.steps.some((s) => s.includes('{REDIRECT}')), `${id} never shows the redirect URL`);
  }
});

test('networks that read keys at load time are marked restart-required', () => {
  assert.equal(PROVIDER_SETUP_GUIDES.telegram.restartRequired, true);
  assert.equal(PROVIDER_SETUP_GUIDES.wrapcast.restartRequired, true);
});

test('every table variable is read by its provider (no typos)', () => {
  for (const [id, alts] of Object.entries(creds.PROVIDER_CREDENTIALS)) {
    for (const v of alts.flat()) assert.ok(providerSource[id].includes(v), `${id} does not read ${v}`);
  }
});

// ---------------------------------------------------------------- store
test('save: writes the file (0600), applies to process.env, connect then works', async () => {
  reset();
  const r = settings.saveProviderSettings(
    { INSTAGRAM_APP_ID: ' 111222333 ', INSTAGRAM_APP_SECRET: 'abcSECRET' },
    ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET']
  );
  assert.deepEqual(r, { saved: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'], errors: [] });
  assert.equal(process.env.INSTAGRAM_APP_ID, '111222333');
  assert.equal(fs.statSync(SETTINGS).mode & 0o777, 0o600);
  const res = await connect('instagram-standalone');
  assert.match(res.url, /client_id=111222333&/);
});

test('save: blank keeps the stored value; bad values and foreign keys are refused', () => {
  const allowed = ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'];
  assert.deepEqual(settings.saveProviderSettings({ INSTAGRAM_APP_SECRET: '' }, allowed).errors, []);
  assert.equal(process.env.INSTAGRAM_APP_SECRET, 'abcSECRET');
  assert.equal(settings.saveProviderSettings({ INSTAGRAM_APP_ID: 'a\nb' }, allowed).errors.length, 1);
  assert.equal(settings.saveProviderSettings({ X_API_KEY: 'x' }, allowed).errors.length, 1);
  assert.equal(process.env.X_API_KEY, '');
});

test('server-set values win and cannot be overwritten from the page', async () => {
  reset();
  await withEnv({ X_API_KEY: 'from-compose' }, async () => {
    settings.resetProviderSettingsForTests();
    assert.equal(settings.isServerManaged('X_API_KEY'), true);
    const r = settings.saveProviderSettings({ X_API_KEY: 'from-page' }, ['X_API_KEY']);
    assert.equal(r.errors.length, 1);
    assert.equal(process.env.X_API_KEY, 'from-compose');
  });
  settings.resetProviderSettingsForTests();
});

test('a corrupt or hostile settings file is ignored safely', () => {
  fs.writeFileSync(SETTINGS, JSON.stringify({ values: { PATH: '/evil', NODE_OPTIONS: '--x', X_API_KEY: 'ok' } }));
  const stored = settings.readProviderSettingsFile();
  assert.deepEqual(stored, { X_API_KEY: 'ok' });
  fs.writeFileSync(SETTINGS, '{not json');
  assert.deepEqual(settings.readProviderSettingsFile(), {});
  reset();
});

test('another Postiz process (the orchestrator) picks up a save without a restart', async () => {
  reset();
  const child = spawn(process.execPath, ['-e', `
    process.env.INSTAGRAM_APP_ID = '';
    require(${JSON.stringify(path.join(dist, 'libraries/nestjs-libraries/src/integrations/provider.settings.load'))});
    console.log('READY');
    const t = setInterval(() => { if (process.env.INSTAGRAM_APP_ID === 'live-777') { console.log('SEEN'); process.exit(0); } }, 200);
    setTimeout(() => process.exit(2), 15000);
  `], { env: { ...process.env, PROVIDER_SETTINGS_FILE: SETTINGS } });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  await new Promise((r) => { const i = setInterval(() => { if (out.includes('READY')) { clearInterval(i); r(); } }, 50); });
  settings.saveProviderSettings({ INSTAGRAM_APP_ID: 'live-777' }, ['INSTAGRAM_APP_ID']);
  const code = await new Promise((r) => child.on('exit', r));
  assert.equal(code, 0, `child output: ${out}`);
  assert.ok(out.includes('SEEN'));
});

// ---------------------------------------------------------------- HTTP end to end
// The real controllers in a real Nest HTTP server (body parsing, decorators,
// redirects). A stub middleware stands in for Postiz's AuthMiddleware.
test('end to end over HTTP: click, setup page, save, connect', async (t) => {
  reset();
  store.clear();
  const { NestFactory } = require('@nestjs/core');
  const { Module } = require('@nestjs/common');
  const { IntegrationService } = lib('database/prisma/integrations/integration.service');
  const { PostsService } = lib('database/prisma/posts/posts.service');
  const { RefreshIntegrationService } = lib('integrations/refresh.integration.service');
  class TestModule {}
  Module({
    controllers: [IntegrationsController, ProviderSetupController],
    providers: [
      { provide: IntegrationManager, useValue: manager },
      { provide: IntegrationService, useValue: {} },
      { provide: PostsService, useValue: {} },
      { provide: RefreshIntegrationService, useValue: {} },
    ],
  })(TestModule);
  const nest = await NestFactory.create(TestModule, { logger: false });
  nest.use((req, _res, next) => {
    const role = req.headers['x-test-role'] || 'ADMIN';
    req.user = { id: 'user-1', isSuperAdmin: false };
    req.org = { id: 'org-1', users: [{ role, disabled: false }] };
    next();
  });
  await nest.listen(0, '127.0.0.1');
  t.after(() => nest.close());
  const base = `http://127.0.0.1:${nest.getHttpServer().address().port}`;
  const get = (p, h = {}) => fetch(base + p, { headers: h, redirect: 'manual' });
  const post = (p, form, h = {}) =>
    fetch(base + p, {
      method: 'POST', redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...h },
      body: new URLSearchParams(form).toString(),
    });

  // 1. Click Instagram in Add Channel.
  const click = await (await get('/integrations/social/instagram-standalone')).json();
  assert.equal(click.url, 'https://erp.zescorp.com/social-media/api/provider-setup/instagram-standalone');

  // 2. The setup page (admin).
  let res = await get('/provider-setup/instagram-standalone');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const csp = res.headers.get('content-security-policy');
  let html = await res.text();
  assert.ok(html.includes('Set up Instagram (Standalone)'));
  assert.ok(html.includes('https://erp.zescorp.com/social-media/integrations/social/instagram-standalone'));
  assert.ok(html.includes('name="INSTAGRAM_APP_ID"') && html.includes('name="INSTAGRAM_APP_SECRET"'));
  const nonce = html.match(/<script nonce="([^"]+)"/)[1];
  assert.ok(csp.includes(`'nonce-${nonce}'`) && csp.includes("frame-ancestors 'none'"));
  const token = html.match(/name="_token" value="([0-9a-f]{48})"/)[1];

  // 3. A plain member sees the guide but no form, and cannot save.
  res = await get('/provider-setup/instagram-standalone', { 'x-test-role': 'USER' });
  html = await res.text();
  assert.ok(!html.includes('name="_token"') && html.includes('Only a Social Media admin'));
  res = await post('/provider-setup/instagram-standalone', { _token: token, INSTAGRAM_APP_ID: 'x' }, { 'x-test-role': 'USER' });
  assert.equal(res.status, 403);

  // 4. Forged requests are refused.
  res = await post('/provider-setup/instagram-standalone', { _token: token, INSTAGRAM_APP_ID: 'x' }, { origin: 'https://evil.example' });
  assert.equal(res.status, 403);
  res = await post('/provider-setup/instagram-standalone', { _token: 'f'.repeat(48), INSTAGRAM_APP_ID: 'x' });
  assert.equal(res.status, 403);
  assert.equal(process.env.INSTAGRAM_APP_ID, '');

  // 5. Missing the secret: not saved, told what is still needed, new token issued.
  res = await post('/provider-setup/instagram-standalone', { _token: token, INSTAGRAM_APP_ID: '555', INSTAGRAM_APP_SECRET: '' }, { origin: 'https://erp.zescorp.com' });
  assert.equal(res.status, 400);
  html = await res.text();
  assert.ok(html.includes('Still needed: Instagram app secret'));
  const token2 = html.match(/name="_token" value="([0-9a-f]{48})"/)[1];
  assert.equal(fs.existsSync(SETTINGS), false, 'an incomplete form must not save anything');
  assert.equal(process.env.INSTAGRAM_APP_ID, '');

  // 6. Token is single-use.
  res = await post('/provider-setup/instagram-standalone', { _token: token, INSTAGRAM_APP_ID: '555', INSTAGRAM_APP_SECRET: 'zz' });
  assert.equal(res.status, 403);

  // 7. Proper save: 303 back to the page with saved=1.
  res = await post('/provider-setup/instagram-standalone',
    { _token: token2, INSTAGRAM_APP_ID: '555666777', INSTAGRAM_APP_SECRET: 'TOPSECRET<script>' },
    { origin: 'https://erp.zescorp.com' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), 'https://erp.zescorp.com/social-media/api/provider-setup/instagram-standalone?saved=1');

  // 8. The saved page: auto-connect, secret never shown, ID shown.
  html = await (await get('/provider-setup/instagram-standalone?saved=1')).text();
  assert.ok(html.includes('id="connecting"'));
  assert.ok(!html.includes('TOPSECRET'));
  assert.ok(html.includes('value="555666777"'));

  // 9. Clicking Instagram now goes to the real Instagram sign-in.
  const after = await (await get('/integrations/social/instagram-standalone')).json();
  assert.match(after.url, /^https:\/\/www\.instagram\.com\/oauth\/authorize\?enable_fb_login=0&client_id=555666777&/);
  assert.ok(JSON.parse(fs.readFileSync(SETTINGS, 'utf8')).values.INSTAGRAM_APP_SECRET === 'TOPSECRET<script>');

  // 10. Unknown network: 404.
  assert.equal((await get('/provider-setup/not-a-network')).status, 404);
  reset();
});

test('page escapes stored values (no HTML injection)', async () => {
  reset();
  settings.saveProviderSettings({ MASTODON_URL: '"><img src=x onerror=alert(1)>' }, ['MASTODON_URL']);
  const ctl = new ProviderSetupController();
  let html = '';
  await ctl.page('mastodon', '', org, { id: 'u' }, {
    status() { return this; }, set() { return this; }, send(h) { html = h; },
  });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;'));
  reset();
});

test.after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  setTimeout(() => process.exit(process.exitCode || 0), 50);
});
