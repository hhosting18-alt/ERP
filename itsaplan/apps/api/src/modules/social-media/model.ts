import { t } from 'elysia';

export const SocialMediaStatusSchema = t.Union([
  t.Literal('PENDING'),
  t.Literal('PROVISIONING'),
  t.Literal('ACTIVE'),
  t.Literal('FAILED'),
  t.Literal('DISABLED'),
  t.Literal('ARCHIVED'),
]);

export const ProjectSocialMediaResponse = t.Object({
  configured: t.Boolean(),
  enabled: t.Boolean(),
  status: t.Nullable(SocialMediaStatusSchema),
  pending: t.Boolean(),
  lastSyncedAt: t.Nullable(t.String()),
  lastError: t.Nullable(t.String()),
  canOpen: t.Boolean(),
  canManage: t.Boolean(),
});

export const ProjectSocialMediaBody = t.Object({ enabled: t.Boolean() });

export const SocialMediaProjectResponse = t.Object({
  key: t.String(),
  name: t.String(),
  canOpen: t.Boolean(),
});

export const SocialMediaAuthorizeQuery = t.Object({
  client_id: t.Optional(t.String()),
  redirect_uri: t.Optional(t.String()),
  response_type: t.Optional(t.String()),
  scope: t.Optional(t.String()),
  state: t.Optional(t.String()),
});

export const SocialMediaAccessResponse = t.Object({ allowed: t.Boolean() });

export const SocialMediaMemberResponse = t.Object({
  userId: t.String(),
  name: t.String(),
  email: t.String(),
  // The Postiz role the member gets: owners and holders of social_media.edit are ADMIN.
  role: t.Union([t.Literal('ADMIN'), t.Literal('USER')]),
  // Postiz already holds the member; false while the change is on its way.
  synced: t.Boolean(),
});

export const SocialMediaSyncResponse = t.Object({ synced: t.Number(), failed: t.Number() });
