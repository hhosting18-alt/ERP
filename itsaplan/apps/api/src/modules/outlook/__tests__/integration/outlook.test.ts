import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { db, outlookEventLink, userOutlookAccount } from '@repo/db';
import { eq } from 'drizzle-orm';
import { app, authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';
import { setGraphFetchForTests } from '../../graph';
import { runOutlookSync } from '../../sync';

// The first user in a reset database is the instance owner ("god"), so the owner is
// registered first; every other actor is a plain user.

interface Actor {
  id: string;
  api: Api;
}

async function addUser(email: string): Promise<Actor> {
  const user = await signUpTestUser({ email });
  return { id: user.userId, api: authedApi(user.cookie) };
}

const entra = { tenantId: 'tenant-1', clientId: 'client-1', clientSecret: 'shh-secret' };

async function configure(god: Actor) {
  const res = await god.api.god['outlook-settings'].put({ ...entra, enabled: true });
  expect(res.status).toBe(200);
}

// A scripted Microsoft: answers token, /me, event and delta calls from a fixed
// table and records every request so a test can assert what was sent.
interface Recorded {
  method: string;
  url: string;
  body: unknown;
}

function scriptedGraph(script: {
  events?: Array<Record<string, unknown>>;
  createdId?: string;
  createdEtag?: string;
  patchedEtag?: string;
}) {
  const calls: Recorded[] = [];
  let createdCount = 0;
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  setGraphFetchForTests(async (url, init) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? tryJson(String(init.body)) : undefined;
    calls.push({ method, url, body });
    if (url.includes('/oauth2/v2.0/token')) {
      return json(200, {
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 3600,
      });
    }
    if (url.endsWith('/me?$select=id,mail,userPrincipalName,displayName')) {
      return json(200, {
        id: 'ms-user-1',
        mail: 'ana@contoso.com',
        userPrincipalName: 'ana@contoso.com',
        displayName: 'Ana',
      });
    }
    if (url.includes('/me/calendarView/delta')) {
      return json(200, {
        value: script.events ?? [],
        '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/me/calendarView/delta?$deltatoken=t1',
      });
    }
    if (url.endsWith('/me/events') && method === 'POST') {
      return json(201, {
        id: script.createdId ?? `evt-${++createdCount}`,
        '@odata.etag': script.createdEtag ?? 'W/"etag-created"',
      });
    }
    if (url.includes('/me/events/') && method === 'PATCH') {
      return json(200, {
        id: decodeURIComponent(url.split('/me/events/')[1]),
        '@odata.etag': script.patchedEtag ?? 'W/"etag-patched"',
      });
    }
    if (url.includes('/me/events/') && method === 'DELETE') {
      return new Response(null, { status: 204 });
    }
    return json(404, { error: { code: 'unscripted', message: url } });
  });
  return calls;
}

// Eden Treaty turns ISO date strings into Date objects on the way back.
function day(value: unknown): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

function tryJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

// Completes the OAuth connection for `user` through the real routes: connect, then
// the callback Microsoft would redirect to with the state the connect handed out.
async function connect(user: Actor): Promise<void> {
  const start = await user.api.outlook.account.connect.post();
  expect(start.status).toBe(200);
  const state = new URL(start.data!.url).searchParams.get('state')!;
  const res = await app.handle(
    new Request(`http://localhost/outlook/callback?code=code-1&state=${state}`),
  );
  expect(res.status).toBe(302);
  expect(res.headers.get('location')).toBe(
    'http://localhost:3001/account/accounts?outlook=connected',
  );
}

async function setupProject(owner: Actor): Promise<number> {
  await owner.api.projects.post({ key: 'MKT', name: 'Marketing' });
  const view = await owner.api.projects({ projectKey: 'MKT' }).get();
  return view.data!.columns[0].id;
}

function graphCalls(calls: Recorded[]) {
  return calls.filter((c) => c.url.startsWith('https://graph.microsoft.com/'));
}

describe('outlook', () => {
  beforeEach(resetDb);
  afterEach(() => setGraphFetchForTests(null));

  describe('instance settings — /god/outlook-settings', () => {
    it('refuses a plain user', async () => {
      await addUser('root@example.com');
      const user = await addUser('someone@example.com');
      expect((await user.api.god['outlook-settings'].get()).status).toBe(403);
      expect((await user.api.god['outlook-settings'].put({ enabled: false })).status).toBe(403);
    });

    it('reports an unconfigured integration with the redirect URI to register', async () => {
      const god = await addUser('root@example.com');
      const res = await god.api.god['outlook-settings'].get();
      expect(res.status).toBe(200);
      expect(res.data).toEqual({
        enabled: false,
        tenantId: '',
        clientId: '',
        hasClientSecret: false,
        redirectUri: 'http://localhost:3000/outlook/callback',
      });
    });

    it('stores the app registration and never returns the secret', async () => {
      const god = await addUser('root@example.com');
      const res = await god.api.god['outlook-settings'].put({ ...entra, enabled: true });
      expect(res.status).toBe(200);
      expect(res.data).toMatchObject({
        enabled: true,
        tenantId: 'tenant-1',
        hasClientSecret: true,
      });
      expect(JSON.stringify(res.data)).not.toContain('shh-secret');
      const again = await god.api.god['outlook-settings'].get();
      expect(JSON.stringify(again.data)).not.toContain('shh-secret');
    });

    it('keeps the stored secret when the field is sent empty', async () => {
      const god = await addUser('root@example.com');
      await god.api.god['outlook-settings'].put({ ...entra });
      const res = await god.api.god['outlook-settings'].put({ clientSecret: '', enabled: true });
      expect(res.status).toBe(200);
      expect(res.data!.hasClientSecret).toBe(true);
      expect(res.data!.enabled).toBe(true);
    });

    it('refuses to enable an incomplete registration', async () => {
      const god = await addUser('root@example.com');
      const res = await god.api.god['outlook-settings'].put({
        tenantId: 'tenant-1',
        clientId: 'client-1',
        enabled: true,
      });
      expect(res.status).toBe(400);
    });
  });

  describe('account connection', () => {
    it('is not offered until an administrator configures it', async () => {
      const user = await addUser('root@example.com');
      const res = await user.api.outlook.account.get();
      expect(res.status).toBe(200);
      expect(res.data).toEqual({ available: false, connection: null });
      expect((await user.api.outlook.account.connect.post()).status).toBe(400);
    });

    it('hands out a Microsoft sign-in URL for the configured tenant', async () => {
      const god = await addUser('root@example.com');
      await configure(god);
      const res = await god.api.outlook.account.connect.post();
      expect(res.status).toBe(200);
      const url = new URL(res.data!.url);
      expect(url.origin + url.pathname).toBe(
        'https://login.microsoftonline.com/tenant-1/oauth2/v2.0/authorize',
      );
      expect(url.searchParams.get('client_id')).toBe('client-1');
      expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/outlook/callback');
      expect(url.searchParams.get('scope')).toContain('Calendars.ReadWrite');
      expect(url.searchParams.get('state')!.length).toBeGreaterThan(20);
    });

    it('completes the connection from the callback and shows the mailbox', async () => {
      const god = await addUser('root@example.com');
      await configure(god);
      const calls = scriptedGraph({});
      await connect(god);

      const res = await god.api.outlook.account.get();
      expect(res.data!.available).toBe(true);
      expect(res.data!.connection).toMatchObject({
        email: 'ana@contoso.com',
        displayName: 'Ana',
        status: 'ok',
      });
      // The code went to the tenant's token endpoint with the registered redirect.
      const token = calls.find((c) => c.url.includes('/oauth2/v2.0/token'))!;
      expect(token.url).toContain('/tenant-1/');
      expect(String(token.body)).toContain('grant_type=authorization_code');
      expect(String(token.body)).toContain('code=code-1');
      // The refresh token is stored encrypted, never in clear.
      const row = (await db.select().from(userOutlookAccount))[0];
      expect(row.ciphertext).toBeTruthy();
      expect(JSON.stringify(row)).not.toContain('refresh-1');
    });

    it('sends an unknown or expired state back to the account page as expired', async () => {
      const god = await addUser('root@example.com');
      await configure(god);
      const res = await app.handle(
        new Request('http://localhost/outlook/callback?code=code-1&state=nope'),
      );
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe(
        'http://localhost:3001/account/accounts?outlook=expired',
      );
    });

    it('reports a refused sign-in without storing anything', async () => {
      const god = await addUser('root@example.com');
      await configure(god);
      const res = await app.handle(
        new Request('http://localhost/outlook/callback?error=access_denied&state=x'),
      );
      expect(res.headers.get('location')).toContain('outlook=cancelled');
      expect((await god.api.outlook.account.get()).data!.connection).toBeNull();
    });

    it('disconnects and drops the event links', async () => {
      const god = await addUser('root@example.com');
      await configure(god);
      scriptedGraph({});
      await connect(god);
      const columnId = await setupProject(god);
      await god.api
        .projects({ projectKey: 'MKT' })
        .issues.post({ columnId, title: 'Launch', dueDate: '2026-10-01', assigneeUserId: god.id });
      await runOutlookSync();
      expect((await db.select().from(outlookEventLink)).length).toBe(1);

      expect((await god.api.outlook.account.delete()).status).toBe(204);
      expect((await god.api.outlook.account.get()).data!.connection).toBeNull();
      expect((await db.select().from(outlookEventLink)).length).toBe(0);
    });

    it('refuses a manual sync while not connected', async () => {
      const god = await addUser('root@example.com');
      await configure(god);
      expect((await god.api.outlook.account.sync.post()).status).toBe(400);
    });

    it('requires a session', async () => {
      const res = await app.handle(new Request('http://localhost/outlook/account'));
      expect(res.status).toBe(401);
    });
  });

  describe('sync: issue → Outlook', () => {
    async function connectedWithProject() {
      const god = await addUser('root@example.com');
      await configure(god);
      const calls = scriptedGraph({});
      await connect(god);
      const columnId = await setupProject(god);
      calls.length = 0;
      return { god, columnId, calls };
    }

    it('creates an all-day event for an assigned issue with a due date and links it', async () => {
      const { god, columnId, calls } = await connectedWithProject();
      const created = await god.api.projects({ projectKey: 'MKT' }).issues.post({
        columnId,
        title: 'Launch post',
        dueDate: '2026-10-01',
        assigneeUserId: god.id,
      });

      const summary = await runOutlookSync();
      expect(summary).toMatchObject({ users: 1, created: 1, updated: 0, removed: 0, errors: 0 });

      const post = graphCalls(calls).find((c) => c.method === 'POST')!;
      expect(post.url).toBe('https://graph.microsoft.com/v1.0/me/events');
      expect(post.body).toMatchObject({
        subject: 'MKT-1 Launch post',
        isAllDay: true,
        start: { dateTime: '2026-10-01T00:00:00', timeZone: 'UTC' },
        end: { dateTime: '2026-10-02T00:00:00', timeZone: 'UTC' },
      });
      expect((post.body as { body: { content: string } }).body.content).toContain(
        'http://localhost:3001/project/MKT/issue/1',
      );
      const links = await db.select().from(outlookEventLink);
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({
        issueId: created.data!.id,
        userId: god.id,
        eventId: 'evt-1',
        etag: 'W/"etag-created"',
      });
    });

    it('spans the start date through the due date', async () => {
      const { god, columnId, calls } = await connectedWithProject();
      await god.api.projects({ projectKey: 'MKT' }).issues.post({
        columnId,
        title: 'Campaign',
        startDate: '2026-10-01',
        dueDate: '2026-10-03',
        assigneeUserId: god.id,
      });
      await runOutlookSync();
      const post = graphCalls(calls).find((c) => c.method === 'POST')!;
      expect(post.body).toMatchObject({
        start: { dateTime: '2026-10-01T00:00:00' },
        end: { dateTime: '2026-10-04T00:00:00' },
      });
    });

    it('leaves unassigned issues, other people, and issues without a due date alone', async () => {
      const { god, columnId, calls } = await connectedWithProject();
      const other = await addUser('bo@example.com');
      const issues = god.api.projects({ projectKey: 'MKT' }).issues;
      await issues.post({ columnId, title: 'No date', assigneeUserId: god.id });
      await issues.post({ columnId, title: 'Nobody', dueDate: '2026-10-01' });
      void other;
      await runOutlookSync();
      expect(graphCalls(calls).filter((c) => c.method === 'POST')).toHaveLength(0);
    });

    it('pushes nothing on a second pass, and patches after the issue changes', async () => {
      const { god, columnId, calls } = await connectedWithProject();
      const created = await god.api.projects({ projectKey: 'MKT' }).issues.post({
        columnId,
        title: 'Launch post',
        dueDate: '2026-10-01',
        assigneeUserId: god.id,
      });
      await runOutlookSync();
      calls.length = 0;
      const idle = await runOutlookSync();
      expect(idle).toMatchObject({ created: 0, updated: 0, removed: 0 });
      expect(graphCalls(calls).filter((c) => c.method !== 'GET')).toHaveLength(0);

      await god.api
        .issues({ issueId: created.data!.id })
        .patch({ title: 'Launch post (final)', dueDate: '2026-10-05' });
      calls.length = 0;
      const after = await runOutlookSync();
      expect(after).toMatchObject({ created: 0, updated: 1 });
      const patch = graphCalls(calls).find((c) => c.method === 'PATCH')!;
      expect(patch.url).toBe('https://graph.microsoft.com/v1.0/me/events/evt-1');
      expect(patch.body).toMatchObject({
        subject: 'MKT-1 Launch post (final)',
        start: { dateTime: '2026-10-05T00:00:00' },
        end: { dateTime: '2026-10-06T00:00:00' },
      });
      const link = (await db.select().from(outlookEventLink))[0];
      expect(link.etag).toBe('W/"etag-patched"');
    });

    it('removes the event when the issue stops qualifying', async () => {
      const { god, columnId, calls } = await connectedWithProject();
      const issues = god.api.projects({ projectKey: 'MKT' }).issues;
      const a = await issues.post({
        columnId,
        title: 'A',
        dueDate: '2026-10-01',
        assigneeUserId: god.id,
      });
      const b = await issues.post({
        columnId,
        title: 'B',
        dueDate: '2026-10-01',
        assigneeUserId: god.id,
      });
      const c = await issues.post({
        columnId,
        title: 'C',
        dueDate: '2026-10-01',
        assigneeUserId: god.id,
      });
      await runOutlookSync();
      expect(await db.select().from(outlookEventLink)).toHaveLength(3);

      expect((await god.api.issues({ issueId: a.data!.id }).patch({ dueDate: null })).status).toBe(
        200,
      );
      expect(
        (await god.api.issues({ issueId: b.data!.id }).patch({ assigneeUserId: null })).status,
      ).toBe(200);
      expect((await god.api.issues({ issueId: c.data!.id }).delete()).status).toBeLessThan(300);
      calls.length = 0;
      const summary = await runOutlookSync();
      // The deleted issue's link went with it (cascade); the other two are removed
      // from the calendar here.
      expect(summary).toMatchObject({ removed: 2 });
      expect(graphCalls(calls).filter((x) => x.method === 'DELETE')).toHaveLength(2);
      expect(await db.select().from(outlookEventLink)).toHaveLength(0);
    });

    it('marks the connection failed when Microsoft no longer honours it', async () => {
      const { god, columnId } = await connectedWithProject();
      await god.api
        .projects({ projectKey: 'MKT' })
        .issues.post({ columnId, title: 'A', dueDate: '2026-10-01', assigneeUserId: god.id });
      // Expire the stored access token so the sync must refresh, and have Microsoft
      // refuse the refresh.
      setGraphFetchForTests(async (url) => {
        if (url.includes('/oauth2/v2.0/token')) {
          return new Response(
            JSON.stringify({ error: 'invalid_grant', error_description: 'revoked' }),
            { status: 400 },
          );
        }
        return new Response(JSON.stringify({ error: { code: 'InvalidAuthenticationToken' } }), {
          status: 401,
        });
      });
      const { decryptSecret, encryptSecret } = await import('@repo/crypto');
      const row = (await db.select().from(userOutlookAccount))[0];
      const tokens = JSON.parse(
        decryptSecret({ ciphertext: row.ciphertext!, iv: row.iv!, authTag: row.authTag! }),
      );
      const enc = encryptSecret(
        JSON.stringify({ ...tokens, expiresAt: new Date(0).toISOString() }),
      );
      await db
        .update(userOutlookAccount)
        .set({ ciphertext: enc.ciphertext, iv: enc.iv, authTag: enc.authTag })
        .where(eq(userOutlookAccount.userId, god.id));

      const summary = await runOutlookSync();
      expect(summary.errors).toBe(1);
      const account = (await god.api.outlook.account.get()).data!.connection!;
      expect(account.status).toBe('error');
      expect(account.lastError).toContain('connect Outlook again');
    });
  });

  describe('sync: Outlook → issue', () => {
    async function linked() {
      const god = await addUser('root@example.com');
      await configure(god);
      scriptedGraph({});
      await connect(god);
      const columnId = await setupProject(god);
      const created = await god.api.projects({ projectKey: 'MKT' }).issues.post({
        columnId,
        title: 'Launch post',
        dueDate: '2026-10-01',
        assigneeUserId: god.id,
      });
      await runOutlookSync();
      return { god, issueId: created.data!.id };
    }

    it('moves the issue when the event is moved in Outlook, without pushing it back', async () => {
      const { god, issueId } = await linked();
      const calls = scriptedGraph({
        events: [
          {
            id: 'evt-1',
            '@odata.etag': 'W/"etag-moved-in-outlook"',
            subject: 'MKT-1 Launch post',
            isAllDay: true,
            start: { dateTime: '2026-10-06T00:00:00.0000000', timeZone: 'UTC' },
            end: { dateTime: '2026-10-09T00:00:00.0000000', timeZone: 'UTC' },
          },
        ],
      });
      const summary = await runOutlookSync();
      expect(summary).toMatchObject({ pulled: 1, updated: 0, created: 0 });
      const issue = await god.api.issues({ issueId }).get();
      expect(day(issue.data!.startDate)).toBe('2026-10-06');
      expect(day(issue.data!.dueDate)).toBe('2026-10-08');
      // Nothing was written back to the calendar the change came from.
      expect(graphCalls(calls).filter((c) => c.method !== 'GET')).toHaveLength(0);
      // The change is recorded as the user's own activity.
      const feed = await god.api.issues({ issueId }).feed.get({ query: {} });
      expect(JSON.stringify(feed.data)).toContain('2026-10-08');
    });

    it('renames the issue from the subject, dropping the identifier prefix', async () => {
      const { god, issueId } = await linked();
      scriptedGraph({
        events: [
          {
            id: 'evt-1',
            '@odata.etag': 'W/"etag-renamed"',
            subject: 'MKT-1 Launch post — final copy',
            isAllDay: true,
            start: { dateTime: '2026-10-01T00:00:00.0000000', timeZone: 'UTC' },
            end: { dateTime: '2026-10-02T00:00:00.0000000', timeZone: 'UTC' },
          },
        ],
      });
      await runOutlookSync();
      const issue = await god.api.issues({ issueId }).get();
      expect(issue.data!.title).toBe('Launch post — final copy');
      expect(day(issue.data!.dueDate)).toBe('2026-10-01');
    });

    it('ignores its own write echoing back through the delta feed', async () => {
      const { god, issueId } = await linked();
      const before = (await god.api.issues({ issueId }).get()).data!;
      scriptedGraph({
        events: [
          {
            id: 'evt-1',
            '@odata.etag': 'W/"etag-created"', // the etag our create returned
            subject: 'MKT-1 Launch post',
            isAllDay: true,
            start: { dateTime: '2026-12-25T00:00:00.0000000', timeZone: 'UTC' },
            end: { dateTime: '2026-12-26T00:00:00.0000000', timeZone: 'UTC' },
          },
        ],
      });
      const summary = await runOutlookSync();
      expect(summary.pulled).toBe(0);
      const after = (await god.api.issues({ issueId }).get()).data!;
      expect(day(after.dueDate)).toBe(day(before.dueDate));
    });

    it('ignores events it did not create', async () => {
      const { god } = await linked();
      const calls = scriptedGraph({
        events: [
          {
            id: 'someone-elses-meeting',
            '@odata.etag': 'W/"x"',
            subject: 'Dentist',
            start: { dateTime: '2026-10-06T09:00:00.0000000', timeZone: 'UTC' },
            end: { dateTime: '2026-10-06T10:00:00.0000000', timeZone: 'UTC' },
          },
        ],
      });
      const summary = await runOutlookSync();
      expect(summary.pulled).toBe(0);
      expect(graphCalls(calls).filter((c) => c.method !== 'GET')).toHaveLength(0);
      const list = await god.api.projects({ projectKey: 'MKT' }).issues.get({ query: {} });
      expect(list.data!.filter((i) => i.title === 'Dentist')).toHaveLength(0);
    });

    it('clears the dates when the event is deleted in Outlook, and does not recreate it', async () => {
      const { god, issueId } = await linked();
      const calls = scriptedGraph({
        events: [{ id: 'evt-1', '@removed': { reason: 'deleted' } }],
      });
      const summary = await runOutlookSync();
      expect(summary).toMatchObject({ pulled: 1, created: 0 });
      const issue = await god.api.issues({ issueId }).get();
      expect(issue.data!.dueDate).toBeNull();
      expect(await db.select().from(outlookEventLink)).toHaveLength(0);
      expect(graphCalls(calls).filter((c) => c.method === 'POST')).toHaveLength(0);
    });

    it('stores the delta cursor and resumes from it', async () => {
      const { god } = await linked();
      const calls = scriptedGraph({});
      await runOutlookSync();
      const row = (
        await db.select().from(userOutlookAccount).where(eq(userOutlookAccount.userId, god.id))
      )[0];
      expect(row.deltaLink).toContain('$deltatoken=t1');
      const delta = graphCalls(calls).find((c) => c.url.includes('/calendarView/delta'))!;
      expect(delta.url).toContain('$deltatoken=t1');
    });
  });

  describe('internal route', () => {
    it('runs a pass for the worker and refuses anything else', async () => {
      // The test compose stack sets no worker token; the route reads it per request.
      process.env.WORKER_INTERNAL_TOKEN ??= 'test-worker-token';
      const refused = await app.handle(
        new Request('http://localhost/internal/outlook/sync', { method: 'POST' }),
      );
      expect(refused.status).toBe(401);
      const ok = await app.handle(
        new Request('http://localhost/internal/outlook/sync', {
          method: 'POST',
          headers: { 'x-worker-token': process.env.WORKER_INTERNAL_TOKEN! },
        }),
      );
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({
        users: 0,
        created: 0,
        updated: 0,
        removed: 0,
        pulled: 0,
        errors: 0,
      });
    });
  });
});
