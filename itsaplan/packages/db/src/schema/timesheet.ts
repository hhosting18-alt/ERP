// Timesheets (Zescorp, timesheet.patch): how many hours a person spent on each of
// their projects (work items of the "Project" type they are a working member of),
// per day. One row per person, project and day; minutes, so no rounding drifts.
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { issue } from './app';

export const timesheetEntry = pgTable(
  'timesheet_entry',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    issueId: integer('issue_id')
      .notNull()
      .references(() => issue.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    minutes: integer('minutes').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'timesheet_entry_pk', columns: [t.userId, t.issueId, t.day] }),
    index('timesheet_entry_user_day_idx').on(t.userId, t.day),
    index('timesheet_entry_issue_idx').on(t.issueId),
    check('timesheet_entry_minutes_check', sql`${t.minutes} > 0 AND ${t.minutes} <= 1440`),
  ],
);

// Extra timesheet readers set by the instance admin in god mode (0144): the viewer
// can read the subject's timesheet, on top of what the attendance rule gives them.
export const timesheetViewGrant = pgTable(
  'timesheet_view_grant',
  {
    viewerUserId: text('viewer_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    subjectUserId: text('subject_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    grantedBy: text('granted_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'timesheet_view_grant_pk', columns: [t.viewerUserId, t.subjectUserId] }),
    index('timesheet_view_grant_subject_idx').on(t.subjectUserId),
  ],
);
