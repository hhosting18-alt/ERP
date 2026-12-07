import { Elysia, t } from 'elysia';
import { authContext } from '#shared/auth-context';
import { requireUser } from '#shared/access';
import { HttpError } from '#shared/lib';
import { noContent } from '#shared/http';
import { accessErrors, commonErrors, errors } from '#shared/responses';
import {
  HolidayListResponse,
  HolidayResponse,
  LeaveBalanceDto,
  LeaveDto,
  MyAttendanceResponse,
  OverviewResponse,
  PersonDetailResponse,
  RecordResponse,
  SetDayResponse,
  addHolidayBody,
  applyLeaveBody,
  checkInBody,
  exportQuery,
  holidayParams,
  leaveBalanceParams,
  leaveParams,
  overviewQuery,
  personParams,
  rangeQuery,
  setDayBody,
  setLeaveBalanceBody,
} from './model';
import {
  addHoliday,
  applyLeave,
  attendanceAccess,
  cancelLeave,
  checkIn,
  checkOut,
  listHolidays,
  myAttendance,
  overview,
  personDetail,
  removeHoliday,
  requireEditor,
  resolveRange,
  setDay,
} from './service';
import { exportAttendance } from './export';
import {
  assertLeaveFits,
  balanceDayFor,
  leaveBalanceFor,
  leaveBalances,
  setLeaveBalance,
} from './balance';

// Attendance (Zescorp, team-sidebar-attendance.patch). One register per person,
// reached from every team's sidebar. Everyone reads and writes only their own; team
// owners, the admin and HR see and correct the people they cover (see service.ts).
// Not exposed as MCP tools.
export const attendanceRoutes = new Elysia({
  name: 'attendance',
  detail: { tags: ['Attendance'] },
})
  .use(authContext)

  .get(
    '/attendance/me',
    async ({ user, query }) => {
      const { from, to } = resolveRange(query.from, query.to);
      const me = requireUser(user).id;
      // The balance is always today's: what the person can still take.
      const [register, balance] = await Promise.all([myAttendance(me, from, to), leaveBalanceFor(me)]);
      return { ...register, balance };
    },
    {
      query: rangeQuery,
      response: { 200: MyAttendanceResponse, ...errors(400, 401) },
      detail: {
        summary: 'Your attendance',
        description:
          'Each day of the range (default: this month) with its status, a summary, your leaves ' +
          'and the holidays. Sundays are always off.',
      },
    },
  )

  .post('/attendance/me/check-in', ({ user, body }) => checkIn(requireUser(user).id, body?.note), {
    body: checkInBody,
    response: { 200: RecordResponse, ...errors(400, 401) },
    detail: { summary: "Mark today's attendance", description: 'Marking twice keeps the first time.' },
  })

  .post('/attendance/me/check-out', ({ user }) => checkOut(requireUser(user).id), {
    response: { 200: RecordResponse, ...errors(401, 409) },
    detail: { summary: 'Check out for today' },
  })

  .post(
    '/attendance/leaves',
    async ({ user, body, set }) => {
      const me = requireUser(user).id;
      const input = { ...body, leaveType: body.leaveType ?? 'casual' };
      // Paid leave must fit the balance (leave-balance.patch); unpaid leave always fits.
      await assertLeaveFits(me, input);
      set.status = 201;
      return applyLeave(me, input);
    },
    {
      body: applyLeaveBody,
      response: { 201: LeaveDto, ...errors(400, 401, 409) },
      detail: {
        summary: 'Apply for leave',
        description:
          'Takes effect at once (no approval). From and to are inclusive; Sundays and holidays ' +
          'inside the range are not counted as leave days. Paid leave (every type but unpaid) must ' +
          'fit the leave balance: 2 days a month, carried over within the year (409 otherwise).',
      },
    },
  )

  .post(
    '/attendance/leaves/:leaveId/cancel',
    ({ user, params }) => cancelLeave(requireUser(user).id, params.leaveId),
    {
      params: leaveParams,
      response: { 200: LeaveDto, ...errors(401, 403, 404, 409) },
      detail: {
        summary: 'Cancel a leave',
        description:
          'Your own before it starts; an owner, the admin or HR can cancel any leave of the people they see.',
      },
    },
  )

  .get(
    '/attendance/overview',
    async ({ user, query }) => {
      const { from, to } = resolveRange(query.from, query.to);
      const result = await overview(requireUser(user).id, {
        from,
        to,
        teamId: query.teamId,
        search: query.search,
      });
      const balances = await leaveBalances(result.members, balanceDayFor(to));
      return {
        ...result,
        members: result.members.map((m) => ({ ...m, balance: balances.get(m.userId)! })),
      };
    },
    {
      query: overviewQuery,
      response: { 200: OverviewResponse, ...commonErrors },
      detail: {
        summary: "Everyone's attendance (owners, admin, HR)",
        description:
          'The people the caller covers, each day of the range, summaries, leaves and holidays. ' +
          'Admin and HR see everyone; a team owner sees the teams they own.',
      },
    },
  )

  .get(
    '/attendance/people/:userId',
    async ({ user, params, query }) => {
      const { from, to } = resolveRange(query.from, query.to);
      const detail = await personDetail(requireUser(user).id, params.userId, from, to);
      return { ...detail, balance: await leaveBalanceFor(params.userId, balanceDayFor(to)) };
    },
    {
      params: personParams,
      query: rangeQuery,
      response: { 200: PersonDetailResponse, ...commonErrors },
      detail: { summary: "One person's days (owners, admin, HR)" },
    },
  )

  .put(
    '/attendance/records',
    async ({ user, body }) => {
      const me = requireUser(user).id;
      return setDay(await requireEditor(me), me, body);
    },
    {
      body: setDayBody,
      response: { 200: SetDayResponse, ...commonErrors },
      detail: {
        summary: 'Correct any day (owners, HR, admin)',
        description:
          'status present (with checkIn/checkOut HH:MM in India time; not for days ahead), absent, ' +
          'leave (a one-day leave of leaveType) or auto (remove the correction). The older ' +
          'present=true/false body still works.',
      },
    },
  )

  .put(
    '/attendance/leave-balances/:userId',
    async ({ user, params, body }) => {
      const me = requireUser(user).id;
      return setLeaveBalance(await requireEditor(me), me, params.userId, body);
    },
    {
      params: leaveBalanceParams,
      body: setLeaveBalanceBody,
      response: { 200: LeaveBalanceDto, ...commonErrors },
      detail: {
        summary: "Correct someone's leave balance (owners, HR, admin)",
        description:
          'For one year (default: this one). Send `available` (the days the person should have ' +
          'available now; the correction is worked out from it) or `adjustment` (days added to, or ' +
          'taken from, what the year earns). Only for people the caller can edit.',
      },
    },
  )

  .get(
    '/attendance/export',
    async ({ user, query }) => {
      const { from, to } = resolveRange(query.from, query.to);
      const { buffer, filename } = await exportAttendance(requireUser(user).id, {
        from,
        to,
        teamId: query.teamId,
      });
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
        summary: 'Export attendance to Excel (owners, admin, HR)',
        description:
          'Summary, a day-by-day register, leaves, holidays and one sheet per person, for the same ' +
          'people and range as the overview.',
      },
    },
  )

  .get(
    '/attendance/holidays',
    ({ query }) => {
      const { from, to } = resolveRange(query.from, query.to);
      return listHolidays(from, to);
    },
    {
      query: rangeQuery,
      response: { 200: HolidayListResponse, ...errors(400, 401) },
      detail: { summary: 'Company holidays in a range' },
    },
  )

  .post(
    '/attendance/holidays',
    async ({ user, body, set }) => {
      const me = requireUser(user).id;
      if (!(await attendanceAccess(me)).canManageHolidays)
        throw new HttpError(403, 'Only the admin or HR can change holidays');
      set.status = 201;
      return addHoliday(body.day, body.name, me);
    },
    {
      body: addHolidayBody,
      response: { 201: HolidayResponse, ...commonErrors },
      detail: { summary: 'Add a company holiday (admin, HR)' },
    },
  )

  .delete(
    '/attendance/holidays/:day',
    async ({ user, params }) => {
      const me = requireUser(user).id;
      if (!(await attendanceAccess(me)).canManageHolidays)
        throw new HttpError(403, 'Only the admin or HR can change holidays');
      await removeHoliday(params.day);
      return noContent();
    },
    {
      params: holidayParams,
      response: { 204: t.Void(), ...accessErrors },
      detail: { summary: 'Remove a company holiday (admin, HR)' },
    },
  );
