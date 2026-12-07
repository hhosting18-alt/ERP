import { db } from '@repo/db';
import { socialMediaOauthGrant, user as users } from '@repo/db/schema';
import { getSessionFromHeaders } from '@repo/auth';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import { requireConfig, hasActiveSocialMediaAccess } from './service';
import {
  ACCESS_TTL_SECONDS,
  CODE_TTL_SECONDS,
  basicCredentials,
  bearerToken,
  hashToken,
  newToken,
  postizRedirectUri,
  safeEqual,
} from './tokens';

// A single-client OAuth 2.0 authorization-code provider for Postiz's GENERIC sign-in.
// better-auth's mcp() provider is not reused: it requires PKCE from every client, and
// Postiz's GENERIC provider sends none. Only the one client from env is accepted, only
// its fixed redirect_uri, and only users Postiz already holds as a member of an
// ERP-managed organization.

// One line per refused OAuth step, so a failed Postiz sign-in shows why in the api log.
// Only the reason is logged: never a code, token, secret or redirect value.
const refused = (op: string, reason: string, erpUserId?: string) =>
  console.warn(
    `[social-media] op=${op} status=refused reason=${reason}${erpUserId ? ` erpUserId=${erpUserId}` : ''}`,
  );

const appUrl = () => (process.env.APP_URL?.split(',')[0]?.trim() ?? '').replace(/\/+$/, '');

export interface AuthorizeQuery {
  client_id?: string;
  redirect_uri?: string;
  response_type?: string;
  state?: string;
}

// Returns where to send the browser.
export async function authorize(query: AuthorizeQuery, headers: Headers): Promise<string> {
  const config = requireConfig();
  const redirectUri = postizRedirectUri(config.frontendUrl);
  // An unknown client or redirect_uri is answered here, never redirected to.
  if (
    !query.client_id ||
    !safeEqual(query.client_id, config.clientId) ||
    query.redirect_uri !== redirectUri
  ) {
    refused(
      'sso-authorize',
      !query.client_id || !safeEqual(query.client_id, config.clientId)
        ? 'unknown_client_id'
        : 'redirect_uri_mismatch(expected POSTIZ_FRONTEND_URL/settings)',
    );
    throw new HttpError(400, 'invalid_request');
  }
  const back = (error: string) => {
    const url = new URL(redirectUri);
    url.searchParams.set('error', error);
    if (query.state) url.searchParams.set('state', query.state);
    return url.toString();
  };
  if (query.response_type !== 'code') return back('unsupported_response_type');

  const session = await getSessionFromHeaders(headers);
  if (!session) {
    refused('sso-authorize', 'no_erp_session');
    return `${appUrl()}/login`;
  }
  const current = session.user as { id: string; active?: boolean | null };
  if (current.active === false || !(await hasActiveSocialMediaAccess(current.id))) {
    console.warn(`[social-media] op=sso-authorize erpUserId=${current.id} status=denied`);
    return `${appUrl()}/social-media-access?error=no_access`;
  }

  const code = newToken();
  await db.insert(socialMediaOauthGrant).values({
    tokenHash: hashToken(code),
    kind: 'code',
    userId: current.id,
    redirectUri,
    expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000),
  });
  const url = new URL(redirectUri);
  url.searchParams.set('code', code);
  if (query.state) url.searchParams.set('state', query.state);
  return url.toString();
}

export interface TokenBody {
  grant_type?: string;
  code?: string;
  redirect_uri?: string;
  client_id?: string;
  client_secret?: string;
}

export async function exchangeCode(body: TokenBody, authorization: string | undefined) {
  const config = requireConfig();
  const creds =
    basicCredentials(authorization) ??
    (body.client_id && body.client_secret
      ? { clientId: body.client_id, clientSecret: body.client_secret }
      : null);
  if (
    !creds ||
    !safeEqual(creds.clientId, config.clientId) ||
    !safeEqual(creds.clientSecret, config.clientSecret)
  ) {
    refused('sso-token', creds ? 'client_credentials_mismatch' : 'no_client_credentials');
    throw new HttpError(401, 'invalid_client');
  }
  if (body.grant_type !== 'authorization_code') throw new HttpError(400, 'unsupported_grant_type');
  if (!body.code) throw new HttpError(400, 'invalid_request');

  // Consuming and reading in one statement makes the code single use under races.
  const [grant] = await db
    .update(socialMediaOauthGrant)
    .set({ consumedAt: sql`now()` })
    .where(
      and(
        eq(socialMediaOauthGrant.tokenHash, hashToken(body.code)),
        eq(socialMediaOauthGrant.kind, 'code'),
        isNull(socialMediaOauthGrant.consumedAt),
        gt(socialMediaOauthGrant.expiresAt, sql`now()`),
      ),
    )
    .returning({
      userId: socialMediaOauthGrant.userId,
      redirectUri: socialMediaOauthGrant.redirectUri,
    });
  if (!grant || (body.redirect_uri && body.redirect_uri !== grant.redirectUri)) {
    refused('sso-token', grant ? 'redirect_uri_mismatch' : 'code_unknown_expired_or_used');
    throw new HttpError(400, 'invalid_grant');
  }

  const accessToken = newToken();
  await db.insert(socialMediaOauthGrant).values({
    tokenHash: hashToken(accessToken),
    kind: 'access',
    userId: grant.userId,
    redirectUri: grant.redirectUri,
    expiresAt: new Date(Date.now() + ACCESS_TTL_SECONDS * 1000),
  });
  console.log(`[social-media] op=sso-token erpUserId=${grant.userId} status=issued`);
  return { access_token: accessToken, token_type: 'Bearer', expires_in: ACCESS_TTL_SECONDS };
}

export async function userInfo(authorization: string | undefined) {
  requireConfig();
  const token = bearerToken(authorization);
  if (!token) throw new HttpError(401, 'invalid_token');
  const [row] = await db
    .select({ id: users.id, email: users.email, name: users.name, active: users.active })
    .from(socialMediaOauthGrant)
    .innerJoin(users, eq(users.id, socialMediaOauthGrant.userId))
    .where(
      and(
        eq(socialMediaOauthGrant.tokenHash, hashToken(token)),
        eq(socialMediaOauthGrant.kind, 'access'),
        gt(socialMediaOauthGrant.expiresAt, sql`now()`),
      ),
    );
  if (!row || row.active === false || !(await hasActiveSocialMediaAccess(row.id))) {
    refused('sso-userinfo', row ? 'no_active_access' : 'token_unknown_or_expired', row?.id);
    throw new HttpError(401, 'invalid_token');
  }
  return { sub: row.id, email: row.email.toLowerCase(), name: row.name, email_verified: true };
}
