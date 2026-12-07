import { describe, it, expect, beforeEach } from 'bun:test';
import ExcelJS from 'exceljs';
import { db, user } from '@repo/db';
import { eq } from 'drizzle-orm';
import { app, authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser, type TestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';
import { addDays, instantInZone, today, weekday } from '../../service';
import { listProjectRoles } from '#tests/helpers/roles';

// Attendance (Zescorp): one register per person; owners, the admin and HR see the
// people they cover; leaves need no approval; Sundays are always off.

async function invite(asOwner: Api, projectKey: string, email: string, cookie: string) {
  const inv = await asOwner.projects({ projectKey }).invites.post({ email, role: 'member' });
  await authedApi(cookie).invites({ token: inv.data!.token }).accept.post();
}

// Makes an account look like it joined `days` ago, so past days count.
async function joinedDaysAgo(u: TestUser, days: number) {
  await db
    .update(user)
    .set({ createdAt: new Date(Date.now() - days * 86_400_000) })
    .where(eq(user.id, u.userId));
}

// Eden Treaty turns date-looking strings ("2026-10-08") into Date objects on the way
// back; the web app reads plain JSON. Turn them back into the API's day strings.
const asDay = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

// The most recent past day that is not a Sunday.
function lastWorkingDay(): string {
  let d = addDays(today(), -1);
  while (weekday(d) === 0) d = addDays(d, -1);
  return d;
}

// The next day from tomorrow on that is not a Sunday.
function nextWorkingDay(after = today()): string {
  let d = addDays(after, 1);
  while (weekday(d) === 0) d = addDays(d, 1);
  return d;
}

// god (first account), an owner A with project AGN, a member of AGN, and an outsider
// with their own project OUT in another team.
async function company() {
  const god = await signUpTestUser();
  const owner = await signUpTestUser();
  const member = await signUpTestUser();
  const outsider = await signUpTestUser();
  const asOwner = authedApi(owner.cookie);
  await asOwner.projects.post({ key: 'AGN', name: 'Agency' });
  await invite(asOwner, 'AGN', member.email, member.cookie);
  await authedApi(outsider.cookie).projects.post({ key: 'OUT', name: 'Outside' });
  for (const u of [god, owner, member, outsider]) await joinedDaysAgo(u, 40);
  return { god, owner, member, outsider, asOwner, asGod: authedApi(god.cookie), asMember: authedApi(member.cookie) };
}

describe('attendance', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('marks today once, checks out, and shows the day as present', async () => {
    await signUpTestUser(); // the first account is the admin; use an ordinary one
    const u = await signUpTestUser();
    const api = authedApi(u.cookie);
    expect((await api.attendance.me['check-out'].post()).status).toBe(409);

    const first = await api.attendance.me['check-in'].post({ note: 'office' });
    expect(first.status).toBe(200);
    expect(asDay(first.data!.day)).toBe(today());
    expect(first.data).toMatchObject({ source: 'self', note: 'office' });
    const again = await api.attendance.me['check-in'].post({});
    expect(String(again.data!.checkedInAt)).toBe(String(first.data!.checkedInAt)); // the first time stays

    const out = await api.attendance.me['check-out'].post();
    expect(out.data!.checkedOutAt).not.toBeNull();

    const me = (await api.attendance.me.get({ query: { from: today(), to: today() } })).data!;
    expect(asDay(me.today)).toBe(today());
    expect(asDay(me.days[0].day)).toBe(today());
    expect(me.days[0].status).toBe('present');
    expect(me.summary.present).toBe(1);
    expect(me.timezone).toBe('Asia/Kolkata');
    expect(me.canManage).toBe(false);
  });

  it('counts Sundays as off, missed working days as absent, and nothing before joining', async () => {
    const u = await signUpTestUser();
    await joinedDaysAgo(u, 20);
    const api = authedApi(u.cookie);
    const from = addDays(today(), -14);
    const to = addDays(today(), -1);
    const me = (await api.attendance.me.get({ query: { from, to } })).data!;
    for (const d of me.days) expect(d.status).toBe(weekday(asDay(d.day)) === 0 ? 'weekend' : 'absent');
    expect(me.summary.present).toBe(0);
    expect(me.summary.absent).toBe(me.days.filter((d) => weekday(asDay(d.day)) !== 0).length);
    expect(me.summary.attendancePct).toBe(0);

    await joinedDaysAgo(u, 3);
    const later = (await api.attendance.me.get({ query: { from, to } })).data!;
    const early = later.days.filter(
      (d) => asDay(d.day) < addDays(today(), -4) && weekday(asDay(d.day)) !== 0,
    );
    for (const d of early) expect(d.status).toBe('before_join');
  });

  it('applies leave without approval, refuses overlaps, and lets the person cancel before it starts', async () => {
    const u = await signUpTestUser();
    const api = authedApi(u.cookie);
    const start = nextWorkingDay();
    const end = nextWorkingDay(start);
    const leave = await api.attendance.leaves.post({
      startDate: start,
      endDate: end,
      leaveType: 'sick',
      reason: 'Fever',
    });
    expect(leave.status).toBe(201);
    expect(leave.data).toMatchObject({ status: 'approved', leaveType: 'sick', days: 2 });

    const overlap = await api.attendance.leaves.post({ startDate: end, endDate: end });
    expect(overlap.status).toBe(409);
    expect((await api.attendance.leaves.post({ startDate: end, endDate: start })).status).toBe(400);

    const me = (await api.attendance.me.get({ query: { from: start, to: end } })).data!;
    expect(me.days.map((d) => d.status)).toEqual(['leave', 'leave']);
    expect(me.leaves[0]).toMatchObject({ id: leave.data!.id, reason: 'Fever' });

    // Someone else cannot cancel it.
    const stranger = authedApi((await signUpTestUser()).cookie);
    expect((await stranger.attendance.leaves({ leaveId: leave.data!.id }).cancel.post()).status).toBe(403);
    const cancelled = await api.attendance.leaves({ leaveId: leave.data!.id }).cancel.post();
    expect(cancelled.data!.status).toBe('cancelled');
    const after = (await api.attendance.me.get({ query: { from: start, to: end } })).data!;
    expect(after.days.map((d) => d.status)).not.toContain('leave');
  });

  it('refuses a leave of only Sundays and holidays', async () => {
    const { asGod } = await company();
    let sunday = addDays(today(), 1);
    while (weekday(sunday) !== 0) sunday = addDays(sunday, 1);
    const res = await asGod.attendance.leaves.post({ startDate: sunday, endDate: sunday });
    expect(res.status).toBe(400);
  });

  it('keeps other people private from members, and scopes an owner to their teams', async () => {
    const { asOwner, asGod, asMember, member, outsider } = await company();
    expect((await asMember.attendance.overview.get({ query: {} })).status).toBe(403);
    expect((await asMember.attendance.export.get({ query: {} })).status).toBe(403);
    expect((await asMember.attendance.people({ userId: outsider.userId }).get({ query: {} })).status).toBe(403);

    const mine = (await asOwner.attendance.overview.get({ query: {} })).data!;
    const emails = mine.members.map((m) => m.email);
    expect(emails).toContain(member.email);
    expect(emails).not.toContain(outsider.email);
    expect(mine.allPeople).toBe(false);
    expect(mine.members.find((m) => m.email === member.email)!.teams.length).toBe(1);

    const all = (await asGod.attendance.overview.get({ query: {} })).data!;
    expect(all.allPeople).toBe(true);
    expect(all.members.map((m) => m.email)).toEqual(expect.arrayContaining([member.email, outsider.email]));
  });

  it('gives HR the full view, and lets owners, admin and HR correct days and cancel leave', async () => {
    const { god, asOwner, asGod, member, outsider } = await company();
    const hr = await signUpTestUser();
    const asHr = authedApi(hr.cookie);
    expect((await asHr.attendance.overview.get({ query: {} })).status).toBe(403);
    await asGod.god.users({ userId: hr.userId }).role.put({ role: 'hr' });
    expect((await asHr.attendance.overview.get({ query: {} })).status).toBe(200);

    const day = lastWorkingDay();
    const fix = await asOwner.attendance.records.put({ userId: member.userId, day, present: true, note: 'Client visit' });
    expect(fix.status).toBe(200);
    expect(fix.data!.record).toMatchObject({ source: 'manager', note: 'Client visit' });
    // An owner cannot touch someone outside their teams; HR can.
    expect((await asOwner.attendance.records.put({ userId: outsider.userId, day, present: true })).status).toBe(403);
    expect((await asHr.attendance.records.put({ userId: outsider.userId, day, present: true })).status).toBe(200);
    // Not ahead of today.
    expect(
      (await asHr.attendance.records.put({ userId: outsider.userId, day: nextWorkingDay(), present: true })).status,
    ).toBe(400);

    const detail = (await asOwner.attendance.people({ userId: member.userId }).get({ query: { from: day, to: day } })).data!;
    expect(detail.days[0]).toMatchObject({ status: 'present', source: 'manager' });
    await asOwner.attendance.records.put({ userId: member.userId, day, present: false });
    const cleared = (await asOwner.attendance.people({ userId: member.userId }).get({ query: { from: day, to: day } })).data!;
    expect(cleared.days[0].status).toBe('absent');

    // A started leave: the person cannot cancel it, a manager can.
    const asMember = authedApi(member.cookie);
    const started = (await asMember.attendance.leaves.post({ startDate: day, endDate: day })).data!;
    expect((await asMember.attendance.leaves({ leaveId: started.id }).cancel.post()).status).toBe(409);
    expect((await asHr.attendance.leaves({ leaveId: started.id }).cancel.post()).data!.status).toBe('cancelled');
    void god;
  });

  it('gives every team an HR role whose holders edit any day of the team, with times', async () => {
    const { asOwner, member, outsider } = await company();
    const hrUser = await signUpTestUser();
    await joinedDaysAgo(hrUser, 40);
    await invite(asOwner, 'AGN', hrUser.email, hrUser.cookie);
    const asHrRole = authedApi(hrUser.cookie);
    // Before the role: an ordinary member sees nobody else.
    expect((await asHrRole.attendance.overview.get({ query: {} })).status).toBe(403);

    const roles = (await listProjectRoles(asOwner, 'AGN')).data!;
    const hr = roles.find((r) => r.name === 'HR')!;
    expect(hr).toBeDefined();
    expect(hr.permissions.attendance).toMatchObject({ read: true, edit: true });
    expect(hr.permissions.work_items).toMatchObject({ read: true, edit: true, create: false, delete: false });
    await asOwner.projects({ projectKey: 'AGN' }).members({ userId: hrUser.userId }).patch({ role: 'member', roleId: hr.id });

    const overview = (await asHrRole.attendance.overview.get({ query: {} })).data!;
    expect(overview.canEdit).toBe(true);
    expect(overview.members.find((m) => m.userId === member.userId)?.canEdit).toBe(true);
    expect(overview.members.some((m) => m.userId === outsider.userId)).toBe(false);

    // Present with times, on an old day.
    const day = addDays(lastWorkingDay(), -7);
    const put = asHrRole.attendance.records.put;
    const set = await put({ userId: member.userId, day, status: 'present', checkIn: '09:15', checkOut: '18:40' });
    expect(set.status).toBe(200);
    expect(set.data!.record).toMatchObject({ checkInTime: '09:15', checkOutTime: '18:40', source: 'manager' });
    expect(new Date(set.data!.record!.checkedInAt).toISOString()).toBe(instantInZone(day, '09:15').toISOString()); // 03:45 UTC
    expect((await put({ userId: member.userId, day, status: 'present', checkIn: '10:00', checkOut: '09:00' })).status).toBe(400);
    // Outside the team: refused.
    expect((await put({ userId: outsider.userId, day, status: 'present' })).status).toBe(403);

    // Leave on that day replaces the record; absent removes both.
    expect((await put({ userId: member.userId, day, status: 'leave', leaveType: 'sick' })).status).toBe(200);
    const asLeave = (await asHrRole.attendance.people({ userId: member.userId }).get({ query: { from: day, to: day } })).data!;
    expect(asLeave.canEdit).toBe(true);
    expect(asLeave.days[0]).toMatchObject({ status: 'leave', leaveType: 'sick', checkInTime: null });
    await put({ userId: member.userId, day, status: 'absent' });
    const absent = (await asHrRole.attendance.people({ userId: member.userId }).get({ query: { from: day, to: day } })).data!;
    expect(absent.days[0].status).toBe('absent');

    // Days ahead: leave yes, present no. Marking present inside a longer leave splits it.
    const a = nextWorkingDay();
    const b = nextWorkingDay(a);
    const c = nextWorkingDay(b);
    expect((await put({ userId: member.userId, day: a, status: 'present' })).status).toBe(400);
    await authedApi(member.cookie).attendance.leaves.post({ startDate: a, endDate: c });
    await put({ userId: member.userId, day: b, status: 'absent' });
    const range = (await asHrRole.attendance.people({ userId: member.userId }).get({ query: { from: a, to: c } })).data!;
    const byDay = new Map(range.days.map((d) => [asDay(d.day), d.status]));
    expect([byDay.get(a), byDay.get(b), byDay.get(c)]).toEqual(['leave', 'upcoming', 'leave']);

    // The HR role also keeps the company holidays.
    expect((await asHrRole.attendance.holidays.post({ day: c, name: 'Office day off' })).status).toBe(201);
  });

  it('lets only the admin and HR edit company holidays, which then count as off', async () => {
    const { asOwner, asGod, asMember } = await company();
    const day = nextWorkingDay();
    expect((await asOwner.attendance.holidays.post({ day, name: 'Diwali' })).status).toBe(403);
    expect((await asGod.attendance.holidays.post({ day, name: 'Diwali' })).status).toBe(201);
    const list = (await asMember.attendance.holidays.get({ query: { from: day, to: day } })).data!;
    expect(list.map((h) => ({ day: asDay(h.day), name: h.name }))).toEqual([{ day, name: 'Diwali' }]);
    const me = (await asMember.attendance.me.get({ query: { from: day, to: day } })).data!;
    expect(me.days[0].status).toBe('holiday');
    // A leave on only that holiday covers no working day.
    expect((await asMember.attendance.leaves.post({ startDate: day, endDate: day })).status).toBe(400);
    expect((await asGod.attendance.holidays({ day }).delete()).status).toBe(204);
  });

  it('exports a workbook with a summary, register, leaves, holidays and a sheet per person', async () => {
    const { owner, member } = await company();
    const asMember = authedApi(member.cookie);
    await asMember.attendance.me['check-in'].post({});
    await asMember.attendance.leaves.post({ startDate: nextWorkingDay(), endDate: nextWorkingDay(), reason: 'Trip' });

    const from = addDays(today(), -6);
    const to = addDays(today(), 7);
    const res = await app.handle(
      new Request(`http://localhost/attendance/export?from=${from}&to=${to}`, {
        headers: { cookie: owner.cookie },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('spreadsheetml');
    expect(res.headers.get('content-disposition')).toContain(`attendance_${from}_to_${to}.xlsx`);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    const names = wb.worksheets.map((s) => s.name);
    expect(names.slice(0, 4)).toEqual(['Summary', 'Register', 'Leaves', 'Holidays']);
    expect(names.length).toBe(4 + 2); // owner and member
    const summary = wb.getWorksheet('Summary')!;
    const memberRow = summary.getSheetValues().find((r) => Array.isArray(r) && r.includes(member.email)) as unknown[];
    expect(memberRow).toBeDefined();
    const leaves = wb.getWorksheet('Leaves')!;
    expect(leaves.rowCount).toBe(2);
    expect(leaves.getRow(2).getCell(7).value).toBe('Trip');
    const register = wb.getWorksheet('Register')!;
    expect(register.getRow(1).cellCount).toBe(1 + 14);
  });
});
