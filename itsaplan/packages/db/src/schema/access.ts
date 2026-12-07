// Per-person feature switches (Zescorp, admin-access.patch). Set by the instance admin
// in god mode, one row per person and feature. They grant something no team role
// does: the Pricing engine itself (pricing-access.patch), and its Studio setup
// (salaries, rate cards, terms). The feature column is plain text, so a new switch
// needs no migration.
import { pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth';

export const USER_FEATURES = ['pricing_engine', 'pricing_studio'] as const;
export type UserFeature = (typeof USER_FEATURES)[number];

export const userFeatureGrant = pgTable(
  'user_feature_grant',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    feature: text('feature').notNull(),
    grantedBy: text('granted_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: 'user_feature_grant_pk', columns: [t.userId, t.feature] })],
);
