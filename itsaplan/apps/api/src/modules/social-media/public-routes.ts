import { Elysia, t } from 'elysia';
import { SocialMediaAuthorizeQuery } from './model';
import { authorize, exchangeCode, userInfo, type TokenBody } from './oauth';

// The OAuth endpoints Postiz's GENERIC sign-in is configured with
// (POSTIZ_OAUTH_AUTH_URL / _TOKEN_URL / _USERINFO_URL). Mounted on the root app like
// SCIM: the token and userinfo calls come from the Postiz backend with client
// credentials or a bearer token, never with a session, and authorize redirects to
// the login screen instead of answering 401.
export const socialMediaOauthRoutes = new Elysia({
  name: 'social-media-oauth',
  detail: { tags: ['Social Media'] },
})
  .get(
    '/social-media/oauth/authorize',
    async ({ query, request }) => {
      const location = await authorize(query, request.headers);
      return new Response(null, {
        status: 302,
        headers: { location, 'cache-control': 'no-store' },
      });
    },
    {
      query: SocialMediaAuthorizeQuery,
      detail: { summary: 'OAuth authorization endpoint for Postiz sign-in' },
    },
  )
  .post(
    '/social-media/oauth/token',
    async ({ body, headers, set }) => {
      set.headers['cache-control'] = 'no-store';
      return exchangeCode((body ?? {}) as TokenBody, headers.authorization);
    },
    {
      body: t.Any(),
      detail: { summary: 'OAuth token endpoint for Postiz sign-in (client credentials)' },
    },
  )
  .get('/social-media/oauth/userinfo', ({ headers }) => userInfo(headers.authorization), {
    detail: { summary: 'OAuth userinfo endpoint for Postiz sign-in (bearer token)' },
  });
