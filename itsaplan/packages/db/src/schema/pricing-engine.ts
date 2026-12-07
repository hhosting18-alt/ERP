// The Pricing engine (Zescorp, pricing-engine.patch): the Do It Silly quote tool,
// opened from the dashboard and from a Project card. Its studio setup (team, salaries,
// rate card, terms) is one document per team; a quote is one document per Project
// card, or a person's draft until it becomes a project. Both are stored as the
// engine writes them, with a version number that a save must name, so two people
// editing the same document never overwrite each other unseen.
import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { issue, team } from './app';

export const pricingEngineSetup = pgTable('pricing_engine_setup', {
  teamId: integer('team_id')
    .primaryKey()
    .references(() => team.id, { onDelete: 'cascade' }),
  data: jsonb('data').notNull(),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Exactly one of issue_id (the Project card the quote belongs to) and draft_user_id
// (the person whose draft it is) is set. Each person has one draft per team.
export const pricingEngineQuote = pgTable(
  'pricing_engine_quote',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    issueId: integer('issue_id')
      .unique()
      .references(() => issue.id, { onDelete: 'cascade' }),
    draftUserId: text('draft_user_id').references(() => user.id, { onDelete: 'cascade' }),
    data: jsonb('data').notNull(),
    version: integer('version').notNull().default(1),
    updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'pricing_engine_quote_owner_check',
      sql`(${t.issueId} IS NULL) <> (${t.draftUserId} IS NULL)`,
    ),
    uniqueIndex('pricing_engine_quote_draft_uq')
      .on(t.teamId, t.draftUserId)
      .where(sql`${t.draftUserId} IS NOT NULL`),
  ],
);
