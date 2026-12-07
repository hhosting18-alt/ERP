import { Elysia } from 'elysia';
import { authContext } from '#shared/auth-context';
import { requireUser } from '#shared/access';
import { commonErrors, errors } from '#shared/responses';
import {
  TeamWeekResponse,
  WeekResponse,
  exportQuery,
  personParams,
  saveBody,
  teamQuery,
  weekQuery,
} from './model';
import { personWeek, saveEntries, teamWeek, weekFor } from './service';
import { exportTimesheets } from './export';
import { resolveRange } from '#modules/attendance/service';

// Timesheets (Zescorp, timesheet.patch). Everyone fills in their own hours per
// project per day. The admin, HR and owners read everyone's; HR team roles read the
// people Attendance shows them; anyone reads the people the admin granted them in god
// mode (service.ts). Owners, HR and the admin also export everyone they cover to
// Excel (timesheet-export.patch). Not exposed as MCP tools.
export const timesheetRoutes = new Elysia({ name: 'timesheet', detail: { tags: ['Timesheet'] } })
  .use(authContext)
  .get(
    '/timesheet/me',
    ({ user, query }) => {
      const me = requireUser(user).id;
      return weekFor(me, me, query.day);
    },
    {
      query: weekQuery,
      response: { 200: WeekResponse, ...errors(400, 401) },
      detail: {
        summary: 'Your timesheet for a week',
        description:
          'The Monday-to-Sunday week holding `day` (default today): your project cards and the hours on each day, with day and week totals.',
      },
    },
  )
  .put(
    '/timesheet/me',
    async ({ user, body }) => {
      const me = requireUser(user).id;
      await saveEntries(me, body.entries);
      const first = body.entries[0]?.day;
      return weekFor(me, me, first);
    },
    {
      body: saveBody,
      response: { 200: WeekResponse, ...commonErrors },
      detail: {
        summary: 'Save your hours',
        description:
          'Hours per project card and day (0 clears it). Only your own cards, days up to TIMESHEET_EDIT_DAYS back and not ahead, at most 24 hours a day. All or nothing.',
      },
    },
  )
  .get(
    '/timesheet/team',
    ({ user, query }) => teamWeek(requireUser(user).id, query.day, query.teamId),
    {
      query: teamQuery,
      response: { 200: TeamWeekResponse, ...commonErrors },
      detail: { summary: 'Week totals of the people you cover' },
    },
  )
  .get(
    '/timesheet/people/:userId',
    ({ user, params, query }) => personWeek(requireUser(user).id, params.userId, query.day),
    {
      params: personParams,
      query: weekQuery,
      response: { 200: WeekResponse, ...commonErrors },
      detail: { summary: "Someone's timesheet for a week (read-only)" },
    },
  )
  .get(
    '/timesheet/export',
    async ({ user, query }) => {
      const { from, to } = resolveRange(query.from, query.to);
      const { buffer, filename } = await exportTimesheets(requireUser(user).id, { from, to });
      return new Response(buffer, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    },
    {
      query: exportQuery,
      // A raw Response (bytes): no typed 200 body.
      response: { ...commonErrors },
      detail: {
        summary: 'Export timesheets to Excel (owners, HR, admin)',
        description:
          'Everyone the caller covers, from `from` to `to` (default: this month, at most 400 days): ' +
          'all together, by workspace, by project, every entry, and one sheet per workspace. ' +
          '403 for anyone who is not an owner, HR or the admin.',
      },
    },
  );
