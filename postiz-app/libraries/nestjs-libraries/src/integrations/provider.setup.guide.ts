// Zescorp (provider-setup): what the setup page tells an admin for each network.
// Field names are the environment variables in provider.credentials.ts; the
// labels use the words each network's developer console uses. {REDIRECT} and
// {SITE} in steps are replaced with this instance's real URLs.

export interface SetupField {
  name: string;
  label: string;
  secret?: boolean;
  optional?: boolean;
  placeholder?: string;
  help?: string;
}

export interface ProviderSetupGuide {
  title: string;
  console: string;
  // false for networks that do not redirect back (bots, signers).
  redirect: boolean;
  steps: string[];
  fields: SetupField[];
  // Read once at start-up: Postiz must be restarted after saving.
  restartRequired?: boolean;
  note?: string;
}

const id = (label: string, placeholder = ''): SetupField => ({ name: '', label, placeholder });
const secret = (label: string): SetupField => ({ name: '', label, secret: true });
const f = (name: string, field: SetupField, extra: Partial<SetupField> = {}): SetupField => ({
  ...field,
  ...extra,
  name,
});

const META_BASIC =
  'Open App settings, then Basic. Copy the App ID and click Show next to App secret.';

export const PROVIDER_SETUP_GUIDES: Record<string, ProviderSetupGuide> = {
  x: {
    title: 'X (Twitter)',
    console: 'https://developer.x.com/en/portal/dashboard',
    redirect: true,
    steps: [
      'Sign in to the X Developer Portal and create a Project and an App inside it.',
      'In the App, open User authentication settings and click Set up.',
      'App permissions: Read and write. Type of App: Web App.',
      'Callback URI / Redirect URL: {REDIRECT}',
      'Website URL: {SITE}',
      'Save, then open Keys and tokens and copy the API Key and API Key Secret (Consumer Keys).',
    ],
    fields: [
      f('X_API_KEY', id('API Key (Consumer Key)')),
      f('X_API_SECRET', secret('API Key Secret (Consumer Secret)')),
    ],
  },
  linkedin: {
    title: 'LinkedIn (personal profile)',
    console: 'https://www.linkedin.com/developers/apps',
    redirect: true,
    steps: [
      'Create an app. LinkedIn requires a Company Page to attach it to.',
      'On the Products tab, request "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect".',
      'On the Auth tab, add this Authorized redirect URL: {REDIRECT}',
      'Copy the Client ID and the Primary Client Secret from the Auth tab.',
    ],
    fields: [
      f('LINKEDIN_CLIENT_ID', id('Client ID')),
      f('LINKEDIN_CLIENT_SECRET', secret('Primary Client Secret')),
    ],
    note: 'LinkedIn and LinkedIn Page share one app and the same two keys.',
  },
  'linkedin-page': {
    title: 'LinkedIn Page (company page)',
    console: 'https://www.linkedin.com/developers/apps',
    redirect: true,
    steps: [
      'Create an app (or reuse the LinkedIn one) attached to your Company Page.',
      'On the Products tab, request "Share on LinkedIn", "Sign In with LinkedIn using OpenID Connect" and "Community Management API" (LinkedIn reviews this one).',
      'On the Auth tab, add this Authorized redirect URL: {REDIRECT}',
      'Copy the Client ID and the Primary Client Secret from the Auth tab.',
    ],
    fields: [
      f('LINKEDIN_CLIENT_ID', id('Client ID')),
      f('LINKEDIN_CLIENT_SECRET', secret('Primary Client Secret')),
    ],
    note: 'LinkedIn and LinkedIn Page share one app and the same two keys.',
  },
  reddit: {
    title: 'Reddit',
    console: 'https://www.reddit.com/prefs/apps',
    redirect: true,
    steps: [
      'Click "create another app".',
      'Type: web app. Redirect uri: {REDIRECT}',
      'After creating it, the client ID is the short string under the app name; the secret is labelled "secret".',
    ],
    fields: [
      f('REDDIT_CLIENT_ID', id('Client ID (under the app name)')),
      f('REDDIT_CLIENT_SECRET', secret('Secret')),
    ],
  },
  instagram: {
    title: 'Instagram (Facebook Business)',
    console: 'https://developers.facebook.com/apps',
    redirect: true,
    steps: [
      'Create a Meta app of type Business.',
      'Add the products "Facebook Login for Business" and "Instagram Graph API".',
      'In Facebook Login for Business, Settings, add to Valid OAuth Redirect URIs: {REDIRECT}',
      'The Instagram account must be a Business or Creator account linked to a Facebook Page.',
      'Permissions used: instagram_basic, instagram_content_publish, instagram_manage_comments, instagram_manage_insights, pages_show_list, pages_read_engagement, business_management.',
      META_BASIC,
    ],
    fields: [f('FACEBOOK_APP_ID', id('App ID')), f('FACEBOOK_APP_SECRET', secret('App secret'))],
    note: 'Uses the same Meta app and keys as Facebook Page. In Development mode only app testers can connect; going Live needs Meta app review.',
  },
  'instagram-standalone': {
    title: 'Instagram (Standalone)',
    console: 'https://developers.facebook.com/apps',
    redirect: true,
    steps: [
      'Create a Meta app and add the product "Instagram API with Instagram Login" (use case: manage messaging and content on Instagram).',
      'Under API setup with Instagram login, Set up Instagram business login, add this OAuth redirect URI: {REDIRECT}',
      'The Instagram account must be a Professional account (Business or Creator).',
      'While the app is in Development mode, add the Instagram account under App roles, Roles, Instagram Testers, and accept the invite in Instagram.',
      'Permissions used: instagram_business_basic, instagram_business_content_publish, instagram_business_manage_comments, instagram_business_manage_insights.',
      'Copy the Instagram app ID and Instagram app secret shown on the API setup with Instagram login page (not the Facebook App ID).',
    ],
    fields: [
      f('INSTAGRAM_APP_ID', id('Instagram app ID')),
      f('INSTAGRAM_APP_SECRET', secret('Instagram app secret')),
    ],
    note: 'Going Live for accounts other than testers needs Meta app review.',
  },
  facebook: {
    title: 'Facebook Page',
    console: 'https://developers.facebook.com/apps',
    redirect: true,
    steps: [
      'Create a Meta app of type Business and add "Facebook Login for Business".',
      'In its Settings, add to Valid OAuth Redirect URIs: {REDIRECT}',
      'Permissions used: pages_show_list, business_management, pages_manage_posts, pages_manage_engagement, pages_read_engagement, read_insights.',
      META_BASIC,
    ],
    fields: [f('FACEBOOK_APP_ID', id('App ID')), f('FACEBOOK_APP_SECRET', secret('App secret'))],
    note: 'Uses the same Meta app and keys as Instagram (Facebook Business).',
  },
  threads: {
    title: 'Threads',
    console: 'https://developers.facebook.com/apps',
    redirect: true,
    steps: [
      'Create a Meta app with the use case "Access the Threads API".',
      'In the Threads use case, Settings, add this Redirect Callback URL: {REDIRECT}',
      'Also fill in the Uninstall and Delete callback URLs (any page of your site works, for example {SITE}).',
      'Permissions used: threads_basic, threads_content_publish, threads_manage_replies, threads_manage_insights.',
      'While in Development mode, add the Threads account under App roles as a Threads Tester.',
      'Copy the Threads App ID and Threads App Secret from the same Settings page.',
    ],
    fields: [
      f('THREADS_APP_ID', id('Threads App ID')),
      f('THREADS_APP_SECRET', secret('Threads App Secret')),
    ],
  },
  youtube: {
    title: 'YouTube',
    console: 'https://console.cloud.google.com/apis/credentials',
    redirect: true,
    steps: [
      'In Google Cloud, create or pick a project and enable "YouTube Data API v3" and "YouTube Analytics API".',
      'Configure the OAuth consent screen (External) and add your Google account as a test user while unverified.',
      'Create credentials, OAuth client ID, type Web application.',
      'Authorized redirect URIs: {REDIRECT}',
      'Copy the Client ID and Client secret.',
    ],
    fields: [
      f('YOUTUBE_CLIENT_ID', id('Client ID', '....apps.googleusercontent.com')),
      f('YOUTUBE_CLIENT_SECRET', secret('Client secret')),
    ],
  },
  gmb: {
    title: 'Google My Business',
    console: 'https://console.cloud.google.com/apis/credentials',
    redirect: true,
    steps: [
      'In Google Cloud, enable the Google Business Profile APIs (Google must approve access for the project first).',
      'Create an OAuth client ID of type Web application.',
      'Authorized redirect URIs: {REDIRECT}',
      'Copy the Client ID and Client secret.',
    ],
    fields: [
      f('GOOGLE_GMB_CLIENT_ID', id('Client ID', '....apps.googleusercontent.com')),
      f('GOOGLE_GMB_CLIENT_SECRET', secret('Client secret')),
    ],
    note: 'If YouTube is already set up, its Google app is reused automatically; then just add the redirect URI above to that OAuth client.',
  },
  tiktok: {
    title: 'TikTok',
    console: 'https://developers.tiktok.com/apps',
    redirect: true,
    steps: [
      'Create an app and add the products "Login Kit" and "Content Posting API".',
      'In Login Kit, add this Redirect URI: {REDIRECT}',
      'Scopes used: user.info.basic, user.info.profile, user.info.stats, video.list, video.upload, video.publish (TikTok reviews the app before it works for everyone).',
      'Copy the Client key and Client secret.',
    ],
    fields: [
      f('TIKTOK_CLIENT_ID', id('Client key')),
      f('TIKTOK_CLIENT_SECRET', secret('Client secret')),
    ],
  },
  'tiktok-business': {
    title: 'TikTok (Business)',
    console: 'https://business-api.tiktok.com/portal',
    redirect: true,
    steps: [
      'In the TikTok API for Business portal, create a developer app.',
      'Set the Advertiser redirect URL / Redirect URI to: {REDIRECT}',
      'Copy the App ID and Secret.',
    ],
    fields: [
      f('TIKTOK_BUSINESS_CLIENT_ID', id('App ID')),
      f('TIKTOK_BUSINESS_CLIENT_SECRET', secret('Secret')),
    ],
  },
  pinterest: {
    title: 'Pinterest',
    console: 'https://developers.pinterest.com/apps/',
    redirect: true,
    steps: [
      'Connect a Pinterest business account and create an app.',
      'In the app, add this Redirect URI: {REDIRECT}',
      'New apps get Trial access; request Standard access to post publicly.',
      'Copy the App id and App secret key.',
    ],
    fields: [
      f('PINTEREST_CLIENT_ID', id('App id')),
      f('PINTEREST_CLIENT_SECRET', secret('App secret key')),
    ],
  },
  dribbble: {
    title: 'Dribbble',
    console: 'https://dribbble.com/account/applications/new',
    redirect: true,
    steps: [
      'Register a new application.',
      'Callback URL: {REDIRECT}',
      'Copy the Client ID and Client Secret.',
    ],
    fields: [
      f('DRIBBBLE_CLIENT_ID', id('Client ID')),
      f('DRIBBBLE_CLIENT_SECRET', secret('Client Secret')),
    ],
  },
  discord: {
    title: 'Discord',
    console: 'https://discord.com/developers/applications',
    redirect: true,
    steps: [
      'Create a New Application.',
      'OAuth2 tab: add this Redirect: {REDIRECT}. Copy the Client ID and Client Secret (Reset Secret if needed).',
      'Bot tab: click Reset Token and copy the bot token. Postiz posts to channels as this bot.',
    ],
    fields: [
      f('DISCORD_CLIENT_ID', id('Client ID')),
      f('DISCORD_CLIENT_SECRET', secret('Client Secret')),
      f('DISCORD_BOT_TOKEN_ID', secret('Bot token')),
    ],
  },
  slack: {
    title: 'Slack',
    console: 'https://api.slack.com/apps',
    redirect: true,
    steps: [
      'Create New App, From scratch, and pick a workspace.',
      'OAuth & Permissions: add this Redirect URL: {REDIRECT}',
      'Bot Token Scopes: channels:read, chat:write, users:read, groups:read, channels:join, chat:write.customize.',
      'To use it in other workspaces, turn on Manage Distribution.',
      'Basic Information: copy the Client ID and Client Secret.',
    ],
    fields: [f('SLACK_ID', id('Client ID')), f('SLACK_SECRET', secret('Client Secret'))],
  },
  kick: {
    title: 'Kick',
    console: 'https://kick.com/settings/developer',
    redirect: true,
    steps: [
      'Turn on two-factor authentication on the Kick account, then create an app.',
      'Redirect URL: {REDIRECT}',
      'Copy the Client ID and Client Secret.',
    ],
    fields: [f('KICK_CLIENT_ID', id('Client ID')), f('KICK_SECRET', secret('Client Secret'))],
  },
  twitch: {
    title: 'Twitch',
    console: 'https://dev.twitch.tv/console/apps',
    redirect: true,
    steps: [
      'Register Your Application. Category: Application Integration. Client Type: Confidential.',
      'OAuth Redirect URLs: {REDIRECT}',
      'Open the app, copy the Client ID, and click New Secret to get the Client Secret.',
    ],
    fields: [
      f('TWITCH_CLIENT_ID', id('Client ID')),
      f('TWITCH_CLIENT_SECRET', secret('Client Secret')),
    ],
  },
  mastodon: {
    title: 'Mastodon',
    console: 'https://mastodon.social/settings/applications',
    redirect: true,
    steps: [
      'On your Mastodon server, open Preferences, Development, New application.',
      'Redirect URI: {REDIRECT}',
      'Scopes: write:statuses, write:media, profile.',
      'Submit, open the application and copy the Client key and Client secret.',
      'If your server is not mastodon.social, put its address in Server URL below.',
    ],
    fields: [
      f('MASTODON_CLIENT_ID', id('Client key')),
      f('MASTODON_CLIENT_SECRET', secret('Client secret')),
      f('MASTODON_URL', id('Server URL', 'https://mastodon.social'), {
        optional: true,
        help: 'Leave empty for https://mastodon.social',
      }),
    ],
  },
  wrapcast: {
    title: 'Farcaster (Warpcast)',
    console: 'https://dev.neynar.com',
    redirect: false,
    restartRequired: true,
    steps: [
      'Create a Neynar account and an app in the developer portal.',
      'Copy the app\'s Client ID and API key.',
      'Optional, for posting with your own signer: the app FID and its mnemonic.',
    ],
    fields: [
      f('NEYNAR_CLIENT_ID', id('Client ID')),
      f('NEYNAR_SECRET_KEY', secret('API key')),
      f('NEYNAR_APP_FID', id('App FID'), { optional: true }),
      f('NEYNAR_APP_MNEMONIC', secret('App mnemonic'), { optional: true }),
    ],
  },
  telegram: {
    title: 'Telegram',
    console: 'https://t.me/BotFather',
    redirect: false,
    restartRequired: true,
    steps: [
      'In Telegram, message @BotFather, send /newbot and follow the prompts.',
      'Copy the bot token BotFather gives you (looks like 123456789:AA...).',
      'Add the bot as an administrator of each channel or group you want to post to.',
    ],
    fields: [f('TELEGRAM_TOKEN', secret('Bot token'))],
  },
  vk: {
    title: 'VK',
    console: 'https://id.vk.com/about/business/go',
    redirect: true,
    steps: [
      'Create an app of type Web in VK ID for Business.',
      'Trusted redirect URL: {REDIRECT}',
      'Copy the App ID.',
    ],
    fields: [f('VK_ID', id('App ID'))],
  },
  whop: {
    title: 'Whop',
    console: 'https://whop.com/dashboard/developer',
    redirect: true,
    steps: [
      'Create an app in the Whop developer dashboard.',
      'OAuth redirect URL: {REDIRECT}',
      'Copy the App ID / Client ID.',
    ],
    fields: [f('WHOP_CLIENT_ID', id('Client ID'))],
  },
  mewe: {
    title: 'MeWe',
    console: 'https://mewe.com',
    redirect: true,
    steps: [
      'Request API access from MeWe for a developer app.',
      'Register this redirect URL with MeWe: {REDIRECT}',
      'Copy the App ID and API key MeWe issues.',
    ],
    fields: [
      f('MEWE_APP_ID', id('App ID')),
      f('MEWE_API_KEY', secret('API key')),
      f('MEWE_HOST', id('API host', 'https://mewe.com'), { optional: true }),
    ],
  },
  tumblr: {
    title: 'Tumblr',
    console: 'https://www.tumblr.com/oauth/apps',
    redirect: true,
    steps: [
      'Register an application.',
      'Default callback URL and OAuth2 redirect URLs: {REDIRECT}',
      'Copy the OAuth Consumer Key and Secret Key.',
    ],
    fields: [
      f('TUMBLR_CLIENT_ID', id('OAuth Consumer Key')),
      f('TUMBLR_CLIENT_SECRET', secret('Secret Key')),
    ],
  },
};
