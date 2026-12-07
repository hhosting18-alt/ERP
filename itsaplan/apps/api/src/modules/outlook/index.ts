import { Elysia, t } from 'elysia';
import { authContext } from '#shared/auth-context';
import { requireUser } from '#shared/access';
import { HttpError } from '#shared/lib';
import { errors } from '#shared/responses';
import { noContent } from '#shared/http';
import {
  OutlookAccountResponse,
  OutlookCallbackQuery,
  OutlookConnectStartResponse,
  OutlookSyncResponse,
} from './model';
import {
  completeOutlookConnect,
  disconnectOutlook,
  getInstanceOutlookConfig,
  getOutlookConnection,
  isOutlookUsable,
  startOutlookConnect,
} from './service';
import { syncOneUser } from './sync';

// The session user's Outlook calendar connection.
//
// Connecting starts the Microsoft sign-in in a new tab; Microsoft sends the browser
// back to /outlook/callback, which completes the connection and forwards to the
// account page. The account page learns the result from the `outlook` query flag it
// is sent back with, and from re-reading the connection.

function accountPageUrl(flag: string): string {
  const base = (process.env.APP_URL ?? '').replace(/\/+$/, '');
  return `${base}/account/accounts?outlook=${encodeURIComponent(flag)}`;
}

export const outlookRoutes = new Elysia({ name: 'outlook', detail: { tags: ['Outlook'] } })
  // The callback has no session of its own to rely on: Microsoft's redirect lands in
  // a fresh navigation whose state token is what identifies the user.
  .get(
    '/outlook/callback',
    async ({ query, set }) => {
      const config = await getInstanceOutlookConfig();
      let flag = 'error';
      if (!isOutlookUsable(config)) {
        flag = 'unavailable';
      } else if (query.error) {
        // The user cancelled, or the tenant refused: nothing to store.
        console.warn(`[outlook] sign-in refused: ${query.error} ${query.error_description ?? ''}`);
        flag = query.error === 'access_denied' ? 'cancelled' : 'error';
      } else if (query.code && query.state) {
        try {
          const userId = await completeOutlookConnect(query.state, query.code, config);
          flag = userId ? 'connected' : 'expired';
        } catch (err) {
          console.error('[outlook] completing the connection failed:', err);
          flag = 'error';
        }
      }
      set.status = 302;
      set.headers.location = accountPageUrl(flag);
      return '';
    },
    {
      query: OutlookCallbackQuery,
      detail: {
        summary: 'Complete the Outlook sign-in',
        description:
          'Where Microsoft sends the browser after the user signs in. Stores the connection and redirects to the account page.',
      },
    },
  )

  .use(authContext)

  .get(
    '/outlook/account',
    async ({ user }) => {
      const me = requireUser(user);
      const config = await getInstanceOutlookConfig();
      return {
        available: isOutlookUsable(config),
        connection: await getOutlookConnection(me.id),
      };
    },
    {
      response: { 200: OutlookAccountResponse, ...errors(401) },
      detail: {
        summary: 'Get the connected Outlook calendar',
        description:
          "The session user's Outlook connection, and whether the instance offers Outlook at all.",
      },
    },
  )

  .post(
    '/outlook/account/connect',
    async ({ user }) => {
      const me = requireUser(user);
      const config = await getInstanceOutlookConfig();
      if (!isOutlookUsable(config)) {
        throw new HttpError(400, 'Outlook is not configured on this instance');
      }
      return startOutlookConnect(me.id, config);
    },
    {
      response: { 200: OutlookConnectStartResponse, ...errors(400, 401) },
      detail: {
        summary: 'Start connecting an Outlook calendar',
        description:
          'Mints a one-time state and returns the Microsoft sign-in URL that completes the connection.',
      },
    },
  )

  .post(
    '/outlook/account/sync',
    async ({ user }) => {
      const me = requireUser(user);
      if (!(await getOutlookConnection(me.id))) {
        throw new HttpError(400, 'Outlook is not connected');
      }
      try {
        return await syncOneUser(me.id);
      } catch (err) {
        throw new HttpError(502, err instanceof Error ? err.message : 'Sync failed');
      }
    },
    {
      response: { 200: OutlookSyncResponse, ...errors(400, 401, 502) },
      detail: {
        summary: 'Sync the Outlook calendar now',
        description:
          'Runs one sync pass for the session user without waiting for the next scheduled one.',
      },
    },
  )

  .delete(
    '/outlook/account',
    async ({ user }) => {
      const me = requireUser(user);
      await disconnectOutlook(me.id);
      return noContent();
    },
    {
      response: { 204: t.Void(), ...errors(401) },
      detail: {
        summary: 'Disconnect the Outlook calendar',
        description:
          'Removes the connection and stops syncing. Events already in the calendar are left as they are.',
      },
    },
  );
