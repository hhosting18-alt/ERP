import { Elysia, t } from 'elysia';
import { safeEqual } from './tokens';
import { SocialMediaSyncResponse } from './model';
import { runSocialMediaSync } from './sync';

// The worker's tick asks the api to run one Postiz sync pass, the same way it drives
// the Outlook sync. Authenticated with the shared WORKER_INTERNAL_TOKEN.
function authorized(headers: Record<string, string | undefined>): boolean {
  const expected = process.env.WORKER_INTERNAL_TOKEN;
  const given = headers['x-worker-token'];
  return Boolean(expected) && Boolean(given) && safeEqual(given!, expected!);
}

export const internalSocialMediaRoutes = new Elysia({
  name: 'internal-social-media',
  detail: { tags: ['Internal'] },
}).post(
  '/internal/social-media/sync',
  async ({ headers, body, set }) => {
    if (!authorized(headers)) {
      set.status = 401;
      return { synced: 0, failed: 0 };
    }
    return runSocialMediaSync(body?.reconcileAll === true);
  },
  {
    body: t.Optional(t.Object({ reconcileAll: t.Optional(t.Boolean()) })),
    response: { 200: SocialMediaSyncResponse, 401: SocialMediaSyncResponse },
    detail: {
      summary: 'Run one Postiz sync pass',
      description: 'Pushes every due project to Postiz. Called by the worker on its schedule.',
    },
  },
);
