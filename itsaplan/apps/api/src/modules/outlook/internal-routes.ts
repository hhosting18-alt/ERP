import { Elysia } from 'elysia';
import { runOutlookSync } from './sync';

// The worker's tick asks the api to run one Outlook sync pass here, the same way it
// drives Telegram through /internal/telegram/*. The api holds the encryption key and
// the Graph client; the worker only keeps time. Authenticated with the shared
// WORKER_INTERNAL_TOKEN.

function authorized(headers: Record<string, string | undefined>): boolean {
  const expected = process.env.WORKER_INTERNAL_TOKEN;
  return Boolean(expected) && headers['x-worker-token'] === expected;
}

export const internalOutlookRoutes = new Elysia({
  name: 'internal-outlook',
  detail: { tags: ['Internal'] },
}).post(
  '/internal/outlook/sync',
  async ({ headers, set }) => {
    if (!authorized(headers)) {
      set.status = 401;
      return { users: 0, created: 0, updated: 0, removed: 0, pulled: 0, errors: 0 };
    }
    return runOutlookSync();
  },
  {
    detail: {
      summary: 'Run one Outlook calendar sync pass',
      description:
        'Syncs every connected user in both directions. Called by the worker on its schedule.',
    },
  },
);
