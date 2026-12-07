// The ERP side of the Postiz integration (docs/integrations/postiz.md). Postiz keeps
// its own database; these tables only map ERP projects and users to the Postiz ids
// and track the sync. Nothing here references the Postiz database.
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { project } from './app';

// One Postiz organization per project with Social Media enabled. The organization id
// is generated here before Postiz is called, so a retried provisioning call addresses
// the same organization and never creates a second one. project_id is set to NULL when
// the project is deleted; the sync then archives the organization instead of losing
// track of it. `enabled` is the requested state, `status` the state last applied to
// Postiz. synced_member_ids are the ERP users Postiz last confirmed as members.
export const projectSocialMedia = pgTable(
  'project_social_media',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .unique()
      .references(() => project.id, { onDelete: 'set null' }),
    postizOrganizationId: uuid('postiz_organization_id').notNull().unique().defaultRandom(),
    enabled: boolean('enabled').notNull().default(true),
    status: text('status').notNull().default('PENDING'),
    syncRequestedAt: timestamp('sync_requested_at', { withTimezone: true }).notNull().defaultNow(),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    syncedMemberIds: text('synced_member_ids')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'project_social_media_status_check',
      sql`${t.status} IN ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED', 'DISABLED', 'ARCHIVED')`,
    ),
    index('project_social_media_due_idx').on(t.nextAttemptAt),
  ],
);

// The Postiz user an ERP user signs in as. The OIDC subject Postiz stores is the ERP
// user id, so this row is written from what Postiz reports back, never guessed.
export const socialMediaUser = pgTable('social_media_user', {
  erpUserId: text('erp_user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  postizUserId: text('postiz_user_id').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Authorization codes and access tokens of the single-client OAuth provider Postiz
// signs in through. Only a SHA-256 of each token is stored; codes are single use.
export const socialMediaOauthGrant = pgTable(
  'social_media_oauth_grant',
  {
    tokenHash: text('token_hash').primaryKey(),
    kind: text('kind').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    redirectUri: text('redirect_uri').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('social_media_oauth_grant_kind_check', sql`${t.kind} IN ('code', 'access')`),
    index('social_media_oauth_grant_expires_idx').on(t.expiresAt),
  ],
);
