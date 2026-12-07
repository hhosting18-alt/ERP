import { db, appSecret, userOutlookAccount } from '@repo/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import { encryptSecret, decryptSecret } from '@repo/crypto';
import { randomBytes } from 'node:crypto';
import {
  GraphClient,
  authorizeUrl,
  exchangeCode,
  refreshTokens,
  type EntraApp,
  type FetchLike,
  graphFetch,
  type TokenSet,
} from './graph';

// The instance's Outlook (Microsoft 365) calendar integration.
//
// The administrator registers one app in Microsoft Entra ID and stores its tenant,
// client id and client secret here — encrypted in app_secret under 'outlook.entra'
// with a `redacted` mirror for the settings UI, the same shape as the Telegram bot
// and the instance mail provider. Users then connect their own mailbox through the
// OAuth authorization-code flow (delegated permissions), so the app only ever
// touches calendars whose owners clicked Connect.

const ENTRA_SECRET_KEY = 'outlook.entra';

// How long an authorization can stay pending between "Connect" and the callback.
const STATE_TTL_MINUTES = 15;

// Refresh an access token this close to its expiry rather than risk a 401 mid-sync.
const TOKEN_REFRESH_MARGIN_MS = 2 * 60_000;

export interface InstanceOutlookConfig {
  enabled: boolean;
  tenantId: string;
  clientId: string;
  clientSecret: string; // secret
}

export interface InstanceOutlookDto {
  enabled: boolean;
  tenantId: string;
  clientId: string;
  hasClientSecret: boolean;
  // What the administrator must register as the app's Web redirect URI.
  redirectUri: string;
}

export interface InstanceOutlookPatch {
  enabled?: boolean;
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
}

function defaultConfig(): InstanceOutlookConfig {
  return { enabled: false, tenantId: '', clientId: '', clientSecret: '' };
}

export function outlookRedirectUri(): string {
  const base = (process.env.API_URL ?? '').replace(/\/+$/, '');
  return `${base}/outlook/callback`;
}

function toDto(config: InstanceOutlookConfig): InstanceOutlookDto {
  return {
    enabled: config.enabled,
    tenantId: config.tenantId,
    clientId: config.clientId,
    hasClientSecret: config.clientSecret.length > 0,
    redirectUri: outlookRedirectUri(),
  };
}

export async function getInstanceOutlookConfig(): Promise<InstanceOutlookConfig> {
  const rows = await db
    .select({ ciphertext: appSecret.ciphertext, iv: appSecret.iv, authTag: appSecret.authTag })
    .from(appSecret)
    .where(eq(appSecret.key, ENTRA_SECRET_KEY));
  const row = rows[0];
  if (!row) return defaultConfig();
  return { ...defaultConfig(), ...(JSON.parse(decryptSecret(row)) as InstanceOutlookConfig) };
}

export async function getInstanceOutlookSettings(): Promise<InstanceOutlookDto> {
  return toDto(await getInstanceOutlookConfig());
}

export function isOutlookUsable(config: InstanceOutlookConfig): boolean {
  return (
    config.enabled &&
    config.tenantId.length > 0 &&
    config.clientId.length > 0 &&
    config.clientSecret.length > 0
  );
}

export function entraApp(config: InstanceOutlookConfig): EntraApp {
  return {
    tenantId: config.tenantId,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  };
}

export async function setInstanceOutlookSettings(
  patch: InstanceOutlookPatch,
): Promise<InstanceOutlookDto> {
  const current = await getInstanceOutlookConfig();
  const next: InstanceOutlookConfig = {
    enabled: patch.enabled ?? current.enabled,
    tenantId: (patch.tenantId ?? current.tenantId).trim(),
    clientId: (patch.clientId ?? current.clientId).trim(),
    // A masked field the administrator did not edit arrives empty and keeps the
    // stored value.
    clientSecret:
      patch.clientSecret && patch.clientSecret.length > 0
        ? patch.clientSecret
        : current.clientSecret,
  };
  const enc = encryptSecret(JSON.stringify(next));
  const redacted = toDto(next);
  await db
    .insert(appSecret)
    .values({
      key: ENTRA_SECRET_KEY,
      ciphertext: enc.ciphertext,
      iv: enc.iv,
      authTag: enc.authTag,
      redacted,
    })
    .onConflictDoUpdate({
      target: appSecret.key,
      set: {
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        authTag: enc.authTag,
        redacted,
        updatedAt: sql`now()`,
      },
    });
  return redacted;
}

// ── Account connections ───────────────────────────────────────────────────────

export interface OutlookConnection {
  email: string | null;
  displayName: string | null;
  connectedAt: string;
  lastSyncedAt: string | null;
  status: 'ok' | 'error';
  lastError: string | null;
}

export async function getOutlookConnection(userId: string): Promise<OutlookConnection | null> {
  const rows = await db
    .select({
      email: userOutlookAccount.email,
      displayName: userOutlookAccount.displayName,
      connectedAt: userOutlookAccount.connectedAt,
      lastSyncedAt: userOutlookAccount.lastSyncedAt,
      status: userOutlookAccount.status,
      lastError: userOutlookAccount.lastError,
    })
    .from(userOutlookAccount)
    .where(eq(userOutlookAccount.userId, userId));
  const row = rows[0];
  if (!row?.connectedAt) return null;
  return {
    email: row.email,
    displayName: row.displayName,
    connectedAt: row.connectedAt.toISOString(),
    lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
    status: row.status === 'error' ? 'error' : 'ok',
    lastError: row.lastError,
  };
}

// Starts a connection: mints a one-time state, stores it on the user's row and
// returns the Microsoft sign-in URL. An existing connection stays in place until the
// new one completes.
export async function startOutlookConnect(
  userId: string,
  config: InstanceOutlookConfig,
): Promise<{ url: string; expiresAt: string }> {
  const state = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + STATE_TTL_MINUTES * 60_000);
  await db
    .insert(userOutlookAccount)
    .values({ userId, state, stateExpiresAt: expiresAt })
    .onConflictDoUpdate({
      target: userOutlookAccount.userId,
      set: { state, stateExpiresAt: expiresAt },
    });
  return {
    url: authorizeUrl(entraApp(config), outlookRedirectUri(), state),
    expiresAt: expiresAt.toISOString(),
  };
}

function encryptTokens(tokens: TokenSet) {
  const enc = encryptSecret(JSON.stringify(tokens));
  return { ciphertext: enc.ciphertext, iv: enc.iv, authTag: enc.authTag };
}

// Completes a connection from the OAuth callback: resolves the state to a user,
// exchanges the code, asks Graph who the mailbox belongs to, and stores the tokens.
// Returns the user id, or null when the state is unknown or expired.
export async function completeOutlookConnect(
  state: string,
  code: string,
  config: InstanceOutlookConfig,
  fetchImpl: FetchLike = graphFetch(),
): Promise<string | null> {
  const rows = await db
    .select({ userId: userOutlookAccount.userId })
    .from(userOutlookAccount)
    .where(
      and(eq(userOutlookAccount.state, state), gt(userOutlookAccount.stateExpiresAt, sql`now()`)),
    );
  const row = rows[0];
  if (!row) return null;

  const tokens = await exchangeCode(entraApp(config), code, outlookRedirectUri(), fetchImpl);
  const me = await new GraphClient(tokens.accessToken, fetchImpl).me();
  await db
    .update(userOutlookAccount)
    .set({
      ...encryptTokens(tokens),
      email: me.mail ?? me.userPrincipalName,
      displayName: me.displayName,
      microsoftUserId: me.id,
      state: null,
      stateExpiresAt: null,
      // A reconnect starts the inbound feed over: the old cursor belonged to the old
      // grant.
      deltaLink: null,
      deltaWindowStart: null,
      status: 'ok',
      lastError: null,
      connectedAt: sql`now()`,
    })
    .where(eq(userOutlookAccount.userId, row.userId));
  return row.userId;
}

// Removes the connection with its event links (cascade). The events already in the
// user's calendar are left alone: the user chose to stop syncing, not to lose their
// calendar entries.
export async function disconnectOutlook(userId: string): Promise<void> {
  await db.delete(userOutlookAccount).where(eq(userOutlookAccount.userId, userId));
}

// A valid access token for the user, refreshing (and re-storing) when the stored one
// is about to expire. Throws a GraphError with `needsReconnect` when Microsoft no
// longer honours the grant.
export async function accessTokenFor(
  userId: string,
  config: InstanceOutlookConfig,
  fetchImpl: FetchLike = graphFetch(),
): Promise<string> {
  const rows = await db
    .select({
      ciphertext: userOutlookAccount.ciphertext,
      iv: userOutlookAccount.iv,
      authTag: userOutlookAccount.authTag,
    })
    .from(userOutlookAccount)
    .where(eq(userOutlookAccount.userId, userId));
  const row = rows[0];
  if (!row?.ciphertext || !row.iv || !row.authTag) {
    throw new Error('Outlook is not connected for this user');
  }
  const tokens = JSON.parse(
    decryptSecret({ ciphertext: row.ciphertext, iv: row.iv, authTag: row.authTag }),
  ) as TokenSet;
  if (new Date(tokens.expiresAt).getTime() - Date.now() > TOKEN_REFRESH_MARGIN_MS) {
    return tokens.accessToken;
  }
  const fresh = await refreshTokens(entraApp(config), tokens.refreshToken, fetchImpl);
  await db
    .update(userOutlookAccount)
    .set(encryptTokens(fresh))
    .where(eq(userOutlookAccount.userId, userId));
  return fresh.accessToken;
}

export async function markSyncResult(
  userId: string,
  result: { ok: true } | { ok: false; error: string },
): Promise<void> {
  await db
    .update(userOutlookAccount)
    .set(
      result.ok
        ? { status: 'ok', lastError: null, lastSyncedAt: sql`now()` }
        : { status: 'error', lastError: result.error.slice(0, 500), lastSyncedAt: sql`now()` },
    )
    .where(eq(userOutlookAccount.userId, userId));
}
