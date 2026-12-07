// Zescorp (provider-setup): the page Add Channel opens for a network whose
// developer-app keys are not set yet. It explains how to create the app, shows
// the exact redirect URL to register, and lets a Social Media admin paste the
// keys. Saved keys go to the postiz-config volume (provider.settings.ts) and
// take effect in every Postiz process without a rebuild; then the page starts
// the normal connect.
//
// Served by the backend as plain HTML so it ships without a frontend rebuild.
// GET  /provider-setup/:provider   the page
// POST /provider-setup/:provider   save (admins only, one-time form token)
import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { missingProviderCredentials } from '@gitroom/nestjs-libraries/integrations/provider.credentials';
import {
  PROVIDER_SETUP_GUIDES,
  ProviderSetupGuide,
} from '@gitroom/nestjs-libraries/integrations/provider.setup.guide';
import {
  isServerManaged,
  readProviderSettingsFile,
  saveProviderSettings,
} from '@gitroom/nestjs-libraries/integrations/provider.settings';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!)
  );
const trimSlash = (s?: string) => (s || '').replace(/\/+$/, '');
const frontendUrl = () => trimSlash(process.env.FRONTEND_URL);
const backendUrl = () => trimSlash(process.env.NEXT_PUBLIC_BACKEND_URL);
export const providerSetupUrl = (identifier: string) =>
  `${backendUrl()}/provider-setup/${encodeURIComponent(identifier)}`;
export const providerSetupEnabled = () =>
  process.env.PROVIDER_SETUP_UI !== 'false' && !!backendUrl() && !!frontendUrl();

const roleOf = (org: Organization) =>
  ((org as any)?.users?.[0]?.role as string | undefined) || 'USER';
const isAdmin = (user: User, org: Organization) =>
  !!(user as any)?.isSuperAdmin || ['ADMIN', 'SUPERADMIN'].includes(roleOf(org));

const csrfKey = (userId: string, token: string) => `provider-setup-csrf:${userId}:${token}`;

const allowedOrigins = () =>
  [process.env.MAIN_URL, process.env.FRONTEND_URL]
    .filter(Boolean)
    .map((u) => {
      try {
        return new URL(u!).origin;
      } catch {
        return '';
      }
    })
    .filter(Boolean);

@ApiTags('Provider setup')
@Controller('/provider-setup')
export class ProviderSetupController {
  @Get('/:provider')
  async page(
    @Param('provider') provider: string,
    @Query('saved') saved: string,
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Res() res: Response
  ) {
    const guide = PROVIDER_SETUP_GUIDES[provider];
    if (!guide) {
      return this.send(res, 404, layout('Not found', '<p>This network has no setup page.</p>'));
    }
    const admin = isAdmin(user, org);
    let token = '';
    if (admin) {
      token = randomBytes(24).toString('hex');
      await ioRedis.set(csrfKey(user.id, token), '1', 'EX', 1800);
    }
    return this.send(
      res,
      200,
      renderPage(provider, guide, { admin, token, saved: saved === '1', errors: [] })
    );
  }

  @Post('/:provider')
  async save(
    @Param('provider') provider: string,
    @Body() body: Record<string, string>,
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Req() req: Request,
    @Res() res: Response
  ) {
    const guide = PROVIDER_SETUP_GUIDES[provider];
    if (!guide) {
      return this.send(res, 404, layout('Not found', '<p>This network has no setup page.</p>'));
    }
    const origin = req.headers.origin;
    if (origin && !allowedOrigins().includes(origin)) {
      console.warn(`[provider-setup] refused provider=${provider} reason=bad_origin`);
      return this.send(res, 403, layout('Refused', '<p>Request came from another site.</p>'));
    }
    if (!isAdmin(user, org)) {
      console.warn(`[provider-setup] refused provider=${provider} user=${user?.id} reason=not_admin`);
      return this.send(
        res,
        403,
        layout('Admins only', '<p>Only a Social Media admin can save app keys.</p>')
      );
    }
    const token = typeof body?._token === 'string' ? body._token : '';
    const tokenOk =
      /^[0-9a-f]{48}$/.test(token) && (await ioRedis.del(csrfKey(user.id, token))) === 1;
    if (!tokenOk) {
      console.warn(`[provider-setup] refused provider=${provider} user=${user.id} reason=bad_token`);
      return this.send(
        res,
        403,
        layout('Form expired', `<p>The form expired. <a href="${esc(providerSetupUrl(provider))}">Open it again</a>.</p>`)
      );
    }

    const allowed = guide.fields.map((f) => f.name);
    const values: Record<string, string> = {};
    for (const name of allowed) {
      if (typeof body?.[name] === 'string') values[name] = body[name];
    }
    // Nothing is written unless the network ends up complete: every required
    // key is in the form, already saved, or set on the server.
    const stored = readProviderSettingsFile();
    const missingRequired = guide.fields
      .filter((f) => !f.optional)
      .filter(
        (f) =>
          !(values[f.name] || '').trim() && !stored[f.name] && !isServerManaged(f.name)
      );
    let saved: string[] = [];
    let errors: string[] = [];
    if (missingRequired.length) {
      errors = [`Still needed: ${missingRequired.map((f) => f.label).join(', ')}`];
    } else {
      ({ saved, errors } = saveProviderSettings(values, allowed));
    }
    console.log(
      `[provider-setup] save provider=${provider} user=${user.id} org=${org?.id} fields=${saved.join(',') || '-'} ok=${!errors.length}`
    );
    if (errors.length) {
      const fresh = randomBytes(24).toString('hex');
      await ioRedis.set(csrfKey(user.id, fresh), '1', 'EX', 1800);
      return this.send(
        res,
        400,
        renderPage(provider, guide, { admin: true, token: fresh, saved: false, errors })
      );
    }
    return res.redirect(303, `${providerSetupUrl(provider)}?saved=1`);
  }

  private send(res: Response, status: number, page: string | { html: string; nonce: string }) {
    const html = typeof page === 'string' ? { html: page, nonce: randomBytes(16).toString('base64') } : page;
    res
      .status(status)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${html.nonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
      })
      .send(html.html);
  }
}

function fieldStatus(name: string, stored: Record<string, string>) {
  if (isServerManaged(name)) return 'server';
  if (stored[name]) return 'saved';
  return 'missing';
}

export function renderPage(
  provider: string,
  guide: ProviderSetupGuide,
  opts: { admin: boolean; token: string; saved: boolean; errors: string[] }
) {
  const redirectUrl = `${frontendUrl()}/integrations/social/${provider}`;
  const site = trimSlash(process.env.MAIN_URL) || frontendUrl();
  const configured = missingProviderCredentials(provider).length === 0;
  const stored = readProviderSettingsFile();
  const sub = (s: string) =>
    esc(s)
      .replace('{REDIRECT}', `<code class="url">${esc(redirectUrl)}</code>`)
      .replace('{SITE}', `<code>${esc(site)}</code>`);

  const banner = opts.errors.length
    ? `<div class="box err"><b>Not saved.</b><ul>${opts.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`
    : opts.saved && configured && guide.restartRequired
    ? `<div class="box ok"><b>Saved.</b> ${esc(guide.title)} reads its keys only when Postiz starts. Ask the server admin to run <code>docker restart postiz</code>, then come back to Social Media and click ${esc(guide.title)} again.</div>`
    : opts.saved && configured
    ? `<div class="box ok" id="connecting"><b>Saved.</b> Connecting to ${esc(guide.title)}…</div>`
    : configured
    ? `<div class="box ok"><b>${esc(guide.title)} is set up.</b> <a href="#" id="connect">Connect an account now</a> or update the keys below.</div>`
    : `<div class="box info">${esc(guide.title)} needs a developer app before accounts can be connected. Do the steps below once; the keys are shared by every Zescorp project that uses Social Media.</div>`;

  const fields = guide.fields
    .map((f) => {
      const st = fieldStatus(f.name, stored);
      const tag =
        st === 'server'
          ? '<span class="tag">set on server</span>'
          : st === 'saved'
          ? '<span class="tag good">saved</span>'
          : f.optional
          ? '<span class="tag">optional</span>'
          : '<span class="tag need">required</span>';
      const value = !f.secret && st === 'saved' ? stored[f.name] : '';
      const ph =
        st === 'server'
          ? 'Set in docker-compose / .env on the server'
          : st === 'saved' && f.secret
          ? '•••••••• saved - leave empty to keep'
          : f.placeholder || '';
      return `<label><span class="lbl">${esc(f.label)} ${tag}</span>
<input name="${esc(f.name)}" type="${f.secret ? 'password' : 'text'}" autocomplete="off" spellcheck="false" maxlength="4096"
 value="${esc(value)}" placeholder="${esc(ph)}"${st === 'server' || !opts.admin ? ' disabled' : ''}>
<small>${esc(f.name)}${f.help ? ' · ' + esc(f.help) : ''}</small></label>`;
    })
    .join('\n');

  const form = opts.admin
    ? `<form method="post" action="${esc(providerSetupUrl(provider))}" autocomplete="off">
<input type="hidden" name="_token" value="${esc(opts.token)}">
${fields}
<button type="submit">${guide.restartRequired ? 'Save' : 'Save and connect'}</button>
</form>`
    : `<div class="box info">Only a Social Media admin (an ERP project owner, or someone with Social Media edit) can enter these keys. Send them the link to this page.</div>
<div class="readonly">${fields}</div>`;

  const nonce = randomBytes(16).toString('base64');
  const connectUrl = `${backendUrl()}/integrations/social/${encodeURIComponent(provider)}`;
  const script = `<script nonce="${nonce}">
(function(){
  var connectUrl = ${JSON.stringify(connectUrl)};
  function connect(){
    fetch(connectUrl, {credentials:'include'}).then(function(r){return r.json();}).then(function(d){
      if (d && d.url && d.url.indexOf(${JSON.stringify(providerSetupUrl(provider))}) !== 0) { location.href = d.url; return; }
      var el = document.getElementById('connecting'); if (el) el.textContent = 'Saved, but could not start the connect. Go back to Social Media and click the network again.';
    }).catch(function(){ var el = document.getElementById('connecting'); if (el) el.textContent = 'Saved. Go back to Social Media and click the network again.'; });
  }
  if (document.getElementById('connecting')) connect();
  var c = document.getElementById('connect'); if (c) c.addEventListener('click', function(e){ e.preventDefault(); connect(); });
  var b = document.getElementById('copy'); if (b) b.addEventListener('click', function(){
    navigator.clipboard && navigator.clipboard.writeText(${JSON.stringify(redirectUrl)}).then(function(){ b.textContent = 'Copied'; setTimeout(function(){ b.textContent = 'Copy'; }, 1500); });
  });
})();
</script>`;

  const body = `<a class="back" href="${esc(frontendUrl())}/launches">← Back to Social Media</a>
<h1>Set up ${esc(guide.title)}</h1>
${banner}
${
  guide.redirect
    ? `<div class="redirect"><div><b>Redirect URL to register</b><code class="url">${esc(redirectUrl)}</code></div><button type="button" id="copy">Copy</button></div>`
    : ''
}
<h2>1. Create the developer app</h2>
<p><a href="${esc(guide.console)}" target="_blank" rel="noopener noreferrer">Open the ${esc(guide.title)} developer console ↗</a></p>
<ol>${guide.steps.map((s) => `<li>${sub(s)}</li>`).join('')}</ol>
${guide.note ? `<p class="note">${esc(guide.note)}</p>` : ''}
<h2>2. Paste the keys here</h2>
${form}
${script}`;
  return { html: layout(`Set up ${guide.title}`, body), nonce };
}

function layout(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} · Social Media</title>
<style>
:root{color-scheme:dark;--bg:#0e0e10;--card:#1a1a1d;--line:#2c2c31;--text:#ececf1;--muted:#9a9aa6;--accent:#8b5cf6;--ok:#22c55e;--err:#ef4444;--warn:#f59e0b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:760px;margin:0 auto;padding:28px 20px 60px}a{color:#b69cff}h1{font-size:26px;margin:10px 0 16px}h2{font-size:17px;margin:28px 0 8px}
.back{color:var(--muted);text-decoration:none;font-size:14px}ol{padding-left:22px}li{margin:6px 0}code{background:#26262b;border:1px solid var(--line);border-radius:6px;padding:1px 6px;font-size:13px;word-break:break-all}
.box{border-radius:10px;padding:12px 14px;margin:12px 0;border:1px solid var(--line);background:var(--card)}.box ul{margin:6px 0 0;padding-left:20px}
.ok{border-color:#1f6b3a;background:#10251a}.err{border-color:#7a2323;background:#2a1212}.info{border-color:#3b2f6b;background:#17142a}
.redirect{display:flex;gap:12px;align-items:center;justify-content:space-between;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.redirect code{display:block;margin-top:4px}.note{color:var(--muted);font-size:14px}
label{display:block;margin:14px 0}.lbl{display:block;font-weight:600;margin-bottom:6px}small{color:var(--muted);font-size:12px}
input{width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--line);background:#121215;color:var(--text);font:14px ui-monospace,Consolas,monospace}
input:disabled{opacity:.6}button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:10px 18px;font-weight:600;cursor:pointer;font-size:14px}
.tag{font-size:11px;font-weight:600;padding:1px 7px;border-radius:99px;margin-left:6px;background:#2b2b31;color:var(--muted)}.tag.good{background:#123821;color:#6ee7a0}.tag.need{background:#3a2a0e;color:#fbbf24}
</style></head><body><main>${body}</main></body></html>`;
}
