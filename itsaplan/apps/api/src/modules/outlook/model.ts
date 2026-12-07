import { t } from 'elysia';

export const OutlookAccountResponse = t.Object({
  // Whether the instance offers Outlook at all (an administrator configured the
  // Entra app and turned it on).
  available: t.Boolean(),
  connection: t.Nullable(
    t.Object({
      email: t.Nullable(t.String()),
      displayName: t.Nullable(t.String()),
      connectedAt: t.String(),
      lastSyncedAt: t.Nullable(t.String()),
      status: t.Union([t.Literal('ok'), t.Literal('error')]),
      lastError: t.Nullable(t.String()),
    }),
  ),
});

export const OutlookConnectStartResponse = t.Object({
  url: t.String(),
  expiresAt: t.String(),
});

export const OutlookSyncResponse = t.Object({
  created: t.Number(),
  updated: t.Number(),
  removed: t.Number(),
  pulled: t.Number(),
});

export const OutlookCallbackQuery = t.Object({
  code: t.Optional(t.String()),
  state: t.Optional(t.String()),
  error: t.Optional(t.String()),
  error_description: t.Optional(t.String()),
});
