// The slice of Microsoft Graph and Entra ID the Outlook calendar sync uses. Kept
// small and explicit rather than pulling in the Graph SDK: token exchange and
// refresh, who-am-I, event create/patch/delete, and the calendarView delta feed.
//
// `fetchImpl` is injectable so the sync engine and routes can be tested against a
// scripted Graph without network access; production uses the global fetch.

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

// The fetch every Outlook call goes through. Tests swap in a scripted one; nothing
// else should.
let currentFetch: FetchLike = (input, init) => fetch(input, init);
export function graphFetch(): FetchLike {
  return currentFetch;
}
export function setGraphFetchForTests(impl: FetchLike | null): void {
  currentFetch = impl ?? ((input, init) => fetch(input, init));
}

const LOGIN_BASE = 'https://login.microsoftonline.com';
export const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

// Delegated scopes: the user's own calendar, a refresh token, and the profile that
// tells us which mailbox was connected.
export const OUTLOOK_SCOPES = ['offline_access', 'User.Read', 'Calendars.ReadWrite'];

export class GraphError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
  // A consent that was revoked, a password change, or a disabled account: the refresh
  // token is dead and only reconnecting helps.
  get needsReconnect(): boolean {
    return (
      this.code === 'invalid_grant' || this.code === 'interaction_required' || this.status === 401
    );
  }
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  // ISO time the access token stops working.
  expiresAt: string;
}

export interface EntraApp {
  tenantId: string;
  clientId: string;
  clientSecret: string;
}

export function authorizeUrl(app: EntraApp, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: app.clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: OUTLOOK_SCOPES.join(' '),
    state,
    prompt: 'select_account',
  });
  return `${LOGIN_BASE}/${encodeURIComponent(app.tenantId)}/oauth2/v2.0/authorize?${q}`;
}

async function tokenRequest(
  app: EntraApp,
  params: Record<string, string>,
  fetchImpl: FetchLike,
): Promise<TokenSet> {
  const body = new URLSearchParams({
    client_id: app.clientId,
    client_secret: app.clientSecret,
    scope: OUTLOOK_SCOPES.join(' '),
    ...params,
  });
  const res = await fetchImpl(
    `${LOGIN_BASE}/${encodeURIComponent(app.tenantId)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(20_000),
    },
  );
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new GraphError(
      res.status,
      json.error ?? 'token_error',
      json.error_description ?? 'Microsoft did not issue a token',
    );
  }
  return {
    accessToken: json.access_token,
    // Microsoft may rotate the refresh token; when it does not send one back the
    // caller keeps the one it already has.
    refreshToken: json.refresh_token ?? params.refresh_token ?? '',
    expiresAt: new Date(Date.now() + (json.expires_in ?? 3600) * 1000).toISOString(),
  };
}

export function exchangeCode(
  app: EntraApp,
  code: string,
  redirectUri: string,
  fetchImpl: FetchLike = graphFetch(),
): Promise<TokenSet> {
  return tokenRequest(
    app,
    { grant_type: 'authorization_code', code, redirect_uri: redirectUri },
    fetchImpl,
  );
}

export function refreshTokens(
  app: EntraApp,
  refreshToken: string,
  fetchImpl: FetchLike = graphFetch(),
): Promise<TokenSet> {
  return tokenRequest(app, { grant_type: 'refresh_token', refresh_token: refreshToken }, fetchImpl);
}

// ── Graph resource calls ──────────────────────────────────────────────────────

export interface GraphEventDate {
  dateTime: string; // "2026-09-08T00:00:00.0000000"
  timeZone: string;
}

export interface GraphEvent {
  id: string;
  '@odata.etag'?: string;
  '@removed'?: { reason: string };
  subject?: string;
  isAllDay?: boolean;
  start?: GraphEventDate;
  end?: GraphEventDate;
  lastModifiedDateTime?: string;
}

export interface GraphEventInput {
  subject: string;
  body: { contentType: 'text' | 'html'; content: string };
  isAllDay: boolean;
  start: GraphEventDate;
  end: GraphEventDate;
}

export interface GraphProfile {
  id: string;
  mail: string | null;
  userPrincipalName: string;
  displayName: string | null;
}

async function graphRequest<T>(
  accessToken: string,
  url: string,
  init: RequestInit,
  fetchImpl: FetchLike,
): Promise<{ status: number; body: T }> {
  const res = await fetchImpl(url, {
    ...init,
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: 'application/json',
      // Timed events come back in UTC so a date can be taken off them predictably.
      prefer: 'outlook.timezone="UTC"',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 204) return { status: 204, body: undefined as T };
  const json = (await res.json().catch(() => ({}))) as T & {
    error?: { code?: string; message?: string };
  };
  if (!res.ok) {
    throw new GraphError(
      res.status,
      json.error?.code ?? `http_${res.status}`,
      json.error?.message ?? `Graph answered ${res.status}`,
    );
  }
  return { status: res.status, body: json };
}

export class GraphClient {
  constructor(
    private readonly accessToken: string,
    private readonly fetchImpl: FetchLike = graphFetch(),
  ) {}

  async me(): Promise<GraphProfile> {
    const { body } = await graphRequest<GraphProfile>(
      this.accessToken,
      `${GRAPH_BASE}/me?$select=id,mail,userPrincipalName,displayName`,
      { method: 'GET' },
      this.fetchImpl,
    );
    return body;
  }

  async createEvent(input: GraphEventInput): Promise<GraphEvent> {
    const { body } = await graphRequest<GraphEvent>(
      this.accessToken,
      `${GRAPH_BASE}/me/events`,
      { method: 'POST', body: JSON.stringify(input) },
      this.fetchImpl,
    );
    return body;
  }

  async updateEvent(eventId: string, input: Partial<GraphEventInput>): Promise<GraphEvent> {
    const { body } = await graphRequest<GraphEvent>(
      this.accessToken,
      `${GRAPH_BASE}/me/events/${encodeURIComponent(eventId)}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      this.fetchImpl,
    );
    return body;
  }

  // Deleting an event the user already removed is a success: the goal is that it is
  // gone.
  async deleteEvent(eventId: string): Promise<void> {
    try {
      await graphRequest<void>(
        this.accessToken,
        `${GRAPH_BASE}/me/events/${encodeURIComponent(eventId)}`,
        { method: 'DELETE' },
        this.fetchImpl,
      );
    } catch (err) {
      if (err instanceof GraphError && err.status === 404) return;
      throw err;
    }
  }

  // One pass over the calendarView delta feed: from the stored delta link when there
  // is one, otherwise a fresh window. Follows nextLink pages until Graph hands back
  // the deltaLink to resume from next time.
  async eventsDelta(
    deltaLink: string | null,
    window: { start: Date; end: Date },
  ): Promise<{ events: GraphEvent[]; deltaLink: string }> {
    let url =
      deltaLink ??
      `${GRAPH_BASE}/me/calendarView/delta?startDateTime=${encodeURIComponent(
        window.start.toISOString(),
      )}&endDateTime=${encodeURIComponent(window.end.toISOString())}`;
    const events: GraphEvent[] = [];
    for (let page = 0; page < 50; page++) {
      const { body } = await graphRequest<{
        value?: GraphEvent[];
        '@odata.nextLink'?: string;
        '@odata.deltaLink'?: string;
      }>(this.accessToken, url, { method: 'GET' }, this.fetchImpl);
      events.push(...(body.value ?? []));
      if (body['@odata.deltaLink']) return { events, deltaLink: body['@odata.deltaLink'] };
      if (!body['@odata.nextLink']) break;
      url = body['@odata.nextLink'];
    }
    throw new GraphError(500, 'delta_incomplete', 'The delta feed did not end in a delta link');
  }
}
