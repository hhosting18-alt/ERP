// Zescorp (provider-credentials): which environment variables each social
// provider needs before it can start an OAuth connect.
//
// Upstream builds every provider's authorize URL straight from process.env.
// When a network's developer-app keys are not set, the URL goes out with an
// empty client_id (for example https://www.instagram.com/oauth/authorize?
// ...&client_id=&...) and the network shows a dead page such as Instagram's
// "Sorry, this page isn't available." With this table the backend refuses to
// build such a URL and, when HIDE_UNCONFIGURED_PROVIDERS=true, leaves the
// provider out of Add Channel altogether.
//
// Each entry is a list of alternatives; a provider is configured when every
// variable of at least one alternative is set to a non-blank value.
// Providers not listed here need no server-side app keys (Bluesky, Nostr,
// Lemmy, WordPress, ...): the user supplies their own credentials.

export const PROVIDER_CREDENTIALS: Record<string, string[][]> = {
  x: [['X_API_KEY', 'X_API_SECRET']],
  linkedin: [['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET']],
  'linkedin-page': [['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET']],
  reddit: [['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET']],
  // "Instagram (Facebook Business)" signs in through a Facebook app.
  instagram: [['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET']],
  // "Instagram (Standalone)": a Meta app with "Instagram API with Instagram Login".
  'instagram-standalone': [['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET']],
  facebook: [['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET']],
  threads: [['THREADS_APP_ID', 'THREADS_APP_SECRET']],
  youtube: [['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET']],
  // Google My Business falls back to the YouTube Google app.
  gmb: [
    ['GOOGLE_GMB_CLIENT_ID', 'GOOGLE_GMB_CLIENT_SECRET'],
    ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'],
  ],
  tiktok: [['TIKTOK_CLIENT_ID', 'TIKTOK_CLIENT_SECRET']],
  'tiktok-business': [
    ['TIKTOK_BUSINESS_CLIENT_ID', 'TIKTOK_BUSINESS_CLIENT_SECRET'],
  ],
  pinterest: [['PINTEREST_CLIENT_ID', 'PINTEREST_CLIENT_SECRET']],
  dribbble: [['DRIBBBLE_CLIENT_ID', 'DRIBBBLE_CLIENT_SECRET']],
  discord: [
    ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_BOT_TOKEN_ID'],
  ],
  slack: [['SLACK_ID', 'SLACK_SECRET']],
  kick: [['KICK_CLIENT_ID', 'KICK_SECRET']],
  twitch: [['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET']],
  mastodon: [['MASTODON_CLIENT_ID', 'MASTODON_CLIENT_SECRET']],
  wrapcast: [['NEYNAR_CLIENT_ID', 'NEYNAR_SECRET_KEY']],
  telegram: [['TELEGRAM_TOKEN']],
  vk: [['VK_ID']],
  whop: [['WHOP_CLIENT_ID']],
  mewe: [['MEWE_APP_ID', 'MEWE_API_KEY']],
  tumblr: [['TUMBLR_CLIENT_ID', 'TUMBLR_CLIENT_SECRET']],
};

const isSet = (name: string, env: NodeJS.ProcessEnv) =>
  typeof env[name] === 'string' && env[name]!.trim() !== '';

// The variables still to set for `identifier`, or [] when it is configured
// (or needs no server-side keys). When no alternative is complete, the
// missing names of the first alternative are returned.
export function missingProviderCredentials(
  identifier: string,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const alternatives = PROVIDER_CREDENTIALS[identifier];
  if (!alternatives?.length) {
    return [];
  }
  if (alternatives.some((names) => names.every((n) => isSet(n, env)))) {
    return [];
  }
  return alternatives[0].filter((n) => !isSet(n, env));
}

export function isProviderConfigured(
  identifier: string,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return missingProviderCredentials(identifier, env).length === 0;
}
