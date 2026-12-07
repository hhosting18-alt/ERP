// The instance's Postiz connection, read from env. Social Media is off (every route
// answers 503, the sync does nothing) until all of it is set.
export interface SocialMediaConfig {
  // Where the api reaches the Postiz backend over the private network.
  internalApiUrl: string;
  // The Postiz backend as the browser reaches it, for the SSO start redirect.
  publicApiUrl: string;
  // The Postiz frontend origin; its /settings page is the only accepted redirect_uri.
  frontendUrl: string;
  // Bearer token of the Postiz erp-bridge module (POSTIZ_ERP_BRIDGE_TOKEN there).
  bridgeToken: string;
  // The OAuth client Postiz signs in with (POSTIZ_OAUTH_CLIENT_ID/SECRET there).
  clientId: string;
  clientSecret: string;
  // The parent domain Postiz sets its cookies on (".zescorp.com").
  cookieDomain: string;
}

const trim = (value: string | undefined) => (value ?? '').trim().replace(/\/+$/, '');

export function socialMediaConfig(): SocialMediaConfig | null {
  const config: SocialMediaConfig = {
    internalApiUrl: trim(process.env.POSTIZ_INTERNAL_API_URL),
    publicApiUrl: trim(process.env.POSTIZ_PUBLIC_API_URL),
    frontendUrl: trim(process.env.POSTIZ_FRONTEND_URL),
    bridgeToken: (process.env.POSTIZ_ERP_BRIDGE_TOKEN ?? '').trim(),
    clientId: (process.env.SOCIAL_MEDIA_OAUTH_CLIENT_ID ?? '').trim(),
    clientSecret: (process.env.SOCIAL_MEDIA_OAUTH_CLIENT_SECRET ?? '').trim(),
    cookieDomain: (process.env.SOCIAL_MEDIA_COOKIE_DOMAIN ?? '').trim(),
  };
  return Object.values(config).every(Boolean) ? config : null;
}
