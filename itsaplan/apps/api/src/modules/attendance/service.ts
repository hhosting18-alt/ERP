import {
  db,
  aiAgent,
  attendanceRecord,
  companyHoliday,
  leaveRequest,
  project,
  projectMember,
  team,
  teamMember,
  teamRole,
  user,
  normalizePermissions,
} from '@repo/db';
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or } from 'drizzle-orm';
import { HttpError, iso } from '#shared/lib';
import { viewerReach } from '#modules/simple-dashboard/service';

// Attendance (Zescorp, team-sidebar-attendance.patch).
//
// One register per person, whichever team's sidebar it is opened from. A day is a
// calendar day in the company's time zone (India, Asia/Kolkata, unless
// ATTENDANCE_TIMEZONE says otherwise), so "today" is the same for everyone.
//
// Who sees what:
//   everyone             their own attendance and leaves, nobody else's
//   team owner           the people in the teams they own (that have a project)
//   HR team role         the people in the team whose project role grants
//                        attendance.read (see) or attendance.edit (see and edit)
//   admin (god), HR      everyone (HR set in god mode, Users)
// Owners, admin, HR and attendance.edit holders correct any day of the people they
// cover (present with times, absent, on leave, or back to automatic) and cancel
// their leaves (hr-role-attendance.patch). Company holidays are instance-wide:
// admin, god-mode HR and attendance.edit holders edit them.
// Sundays are always off. A leave needs no approval.

export const ATTENDANCE_TIMEZONE = process.env.ATTENDANCE_TIMEZONE || 'Asia/Kolkata';
export const LEAVE_TYPES = ['casual', 'sick', 'earned', 'unpaid', 'other'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
// What a correction sets a day to. 'auto' removes the correction's record and lets
// the day fall back to what it would be on its own (absent, leave, ahead...).
export const DAY_EDITS = ['present', 'absent', 'leave', 'auto'] as const;
export type DayEdit = (typeof DAY_EDITS)[number];

const MAX_RANGE_DAYS = 400; // a year and a bit, for "this year" and custom ranges
const MAX_LEAVE_DAYS = 90;
const LEAVE_BACKDATE_DAYS = 31; // a leave may be recorded after the fact, up to a month

export type DayStatus =
  | 'present'
  | 'absent'
  | 'leave'
  | 'holiday'
  | 'weekend'
  | 'today'
  | 'upcoming'
  | 'before_join';

// ── Calendar days ─────────────────────────────────────────────────────────────
// Days travel as YYYY-MM-DD strings and are computed on UTC midnights, so no local
// clock or daylight saving shift can move them.

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: string): boolean {
  if (!DAY_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function dayInZone(at: Date, zone = ATTENDANCE_TIMEZONE): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

export function today(): string {
  return dayInZone(new Date());
}

export function timeInZone(at: Date | null, zone = ATTENDANCE_TIMEZONE): string | null {
  if (!at) return null;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(at);
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

// A wall-clock time on a day in the company's zone ("09:30" on "2026-10-07" in
// India) as the instant it is. Works for any zone, daylight saving included.
export function instantInZone(day: string, time: string, zone = ATTENDANCE_TIMEZONE): Date {
  const m = TIME_RE.exec(time);
  if (!isDay(day) || !m) throw new HttpError(400, 'Times must be HH:MM (24-hour)');
  const [y, mo, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, mo - 1, d, Number(m[1]), Number(m[2]));
  const offsetAt = (at: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
        .formatToParts(new Date(at))
        .map((p) => [p.type, p.value]),
    );
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
    return asUtc - at;
  };
  const first = guess - offsetAt(guess);
  return new Date(guess - offsetAt(first));
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// 0 = Sunday.
export function weekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

function monthBounds(day: string): { from: string; to: string } {
  const from = `${day.slice(0, 7)}-01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { from, to: addDays(next.toISOString().slice(0, 10), -1) };
}

// A from/to pair from the query, defaulting to the current month, validated.
export function resolveRange(from?: string, to?: string): { from: string; to: string } {
  const fallback = monthBounds(today());
  const f = from ?? fallback.from;
  const t = to ?? (from ? f : fallback.to);
  if (!isDay(f) || !isDay(t)) throw new HttpError(400, 'Dates must be YYYY-MM-DD');
  if (t < f) throw new HttpError(400, 'The end date is before the start date');
  if (daysBetween(f, t).length > MAX_RANGE_DAYS)
    throw new HttpError(400, `A range can span at most ${MAX_RANGE_DAYS} days`);
  return { from: f, to: t };
}

// ── Holidays ──────────────────────────────────────────────────────────────────

export interface Holiday {
  day: string;
  name: string;
}

export async function listHolidays(from: string, to: string): Promise<Holiday[]> {
  return db
    .select({ day: companyHoliday.day, name: companyHoliday.name })
    .from(companyHoliday)
    .where(and(gte(companyHoliday.day, from), lte(companyHoliday.day, to)))
    .orderBy(asc(companyHoliday.day));
}

export async function addHoliday(day: string, name: string, by: string): Promise<Holiday> {
  if (!isDay(day)) throw new HttpError(400, 'Dates must be YYYY-MM-DD');
  const trimmed = name.trim();
  if (!trimmed) throw new HttpError(400, 'A holiday needs a name');
  await db
    .insert(companyHoliday)
    .values({ day, name: trimmed, createdBy: by })
    .onConflictDoUpdate({ target: companyHoliday.day, set: { name: trimmed } });
  return { day, name: trimmed };
}

export async function removeHoliday(day: string): Promise<void> {
  if (!isDay(day)) throw new HttpError(400, 'Dates must be YYYY-MM-DD');
  await db.delete(companyHoliday).where(eq(companyHoliday.day, day));
}

// ── Day statuses ──────────────────────────────────────────────────────────────

export interface RecordRow {
  userId: string;
  day: string;
  checkedInAt: Date;
  checkedOutAt: Date | null;
  source: string;
  note: string | null;
}

export interface LeaveRow {
  id: number;
  userId: string;
  startDate: string;
  endDate: string;
  leaveType: string;
  reason: string;
  status: string;
  createdAt: Date;
}

export interface Summary {
  workingDays: number; // days so far that were not a Sunday or holiday, since joining
  present: number;
  absent: number;
  leave: number; // working days on leave (to date and ahead, within the range)
  holidays: number; // Sundays and company holidays in the range
  attendancePct: number | null; // present / (present + absent)
}

export interface DayContext {
  holidays: Set<string>;
  today: string;
}

export function isOffDay(day: string, ctx: DayContext): boolean {
  return weekday(day) === 0 || ctx.holidays.has(day);
}

export function statusOf(
  day: string,
  joinDay: string,
  record: RecordRow | undefined,
  onLeave: boolean,
  ctx: DayContext,
): DayStatus {
  if (record) return 'present';
  if (weekday(day) === 0) return 'weekend';
  if (ctx.holidays.has(day)) return 'holiday';
  if (onLeave) return 'leave';
  if (day < joinDay) return 'before_join';
  if (day > ctx.today) return 'upcoming';
  if (day === ctx.today) return 'today';
  return 'absent';
}

export function summarize(statuses: DayStatus[], days: string[], ctx: DayContext): Summary {
  let present = 0;
  let absent = 0;
  let leave = 0;
  let holidays = 0;
  let workingDays = 0;
  statuses.forEach((s, i) => {
    if (s === 'present') present++;
    else if (s === 'absent') absent++;
    else if (s === 'leave') leave++;
    else if (s === 'holiday' || s === 'weekend') holidays++;
    const d = days[i];
    if (d <= ctx.today && !isOffDay(d, ctx) && s !== 'before_join') workingDays++;
  });
  const counted = present + absent;
  return {
    workingDays,
    present,
    absent,
    leave,
    holidays,
    attendancePct: counted ? Math.round((present / counted) * 1000) / 10 : null,
  };
}

// The working days a leave covers: not Sundays, not company holidays.
export function leaveWorkingDays(start: string, end: string, holidays: Set<string>): number {
  return daysBetween(start, end).filter((d) => weekday(d) !== 0 && !holidays.has(d)).length;
}

function leaveCovers(leaves: LeaveRow[], userId: string, day: string): LeaveRow | undefined {
  return leaves.find(
    (l) => l.userId === userId && l.status === 'approved' && l.startDate <= day && l.endDate >= day,
  );
}

// Everything the register needs for a set of people over a range.
export async function loadRegister(userIds: string[], from: string, to: string) {
  const [records, leaves, holidays] = await Promise.all([
    userIds.length
      ? db
          .select({
            userId: attendanceRecord.userId,
            day: attendanceRecord.day,
            checkedInAt: attendanceRecord.checkedInAt,
            checkedOutAt: attendanceRecord.checkedOutAt,
            source: attendanceRecord.source,
            note: attendanceRecord.note,
          })
          .from(attendanceRecord)
          .where(
            and(
              inArray(attendanceRecord.userId, userIds),
              gte(attendanceRecord.day, from),
              lte(attendanceRecord.day, to),
            ),
          )
      : Promise.resolve([] as RecordRow[]),
    userIds.length
      ? db
          .select({
            id: leaveRequest.id,
            userId: leaveRequest.userId,
            startDate: leaveRequest.startDate,
            endDate: leaveRequest.endDate,
            leaveType: leaveRequest.leaveType,
            reason: leaveRequest.reason,
            status: leaveRequest.status,
            createdAt: leaveRequest.createdAt,
          })
          .from(leaveRequest)
          .where(
            and(
              inArray(leaveRequest.userId, userIds),
              lte(leaveRequest.startDate, to),
              gte(leaveRequest.endDate, from),
            ),
          )
          .orderBy(asc(leaveRequest.startDate))
      : Promise.resolve([] as LeaveRow[]),
    listHolidays(from, to),
  ]);
  const ctx: DayContext = { holidays: new Set(holidays.map((h) => h.day)), today: today() };
  const recordMap = new Map(records.map((r) => [`${r.userId}|${r.day}`, r]));
  return { records, recordMap, leaves, holidays, ctx };
}

export type Register = Awaited<ReturnType<typeof loadRegister>>;

export function personDays(
  reg: Register,
  userId: string,
  joinDay: string,
  days: string[],
): DayStatus[] {
  return days.map((d) =>
    statusOf(d, joinDay, reg.recordMap.get(`${userId}|${d}`), !!leaveCovers(reg.leaves, userId, d), reg.ctx),
  );
}

// ── Access ────────────────────────────────────────────────────────────────────

export interface AttendanceAccess {
  canManage: boolean; // sees other people (the Team attendance tab)
  canEdit: boolean; // corrects at least someone's days
  allPeople: boolean; // admin and god-mode HR: everyone, to see and to edit
  canManageHolidays: boolean;
  teamIds: number[]; // the teams seen (empty for allPeople)
  editTeamIds: number[]; // the teams whose people's days can be corrected
}

// The teams where the caller's project role grants attendance: read sees the team's
// people, edit also corrects them. Only plain memberships count (a project owner
// skips the matrix, so owning a project is not read as attendance access); an
// owner of the team itself gets it through viewerReach instead.
async function attendanceRoleTeams(userId: string): Promise<{ read: number[]; edit: number[] }> {
  const rows = await db
    .select({ teamId: project.teamId, permissions: teamRole.permissions })
    .from(projectMember)
    .innerJoin(project, eq(project.id, projectMember.projectId))
    .innerJoin(teamRole, eq(teamRole.id, projectMember.roleId))
    .where(and(eq(projectMember.userId, userId), eq(projectMember.role, 'member')));
  const read = new Set<number>();
  const edit = new Set<number>();
  for (const r of rows) {
    const p = normalizePermissions(r.permissions).attendance;
    if (p.edit) edit.add(r.teamId);
    if (p.read || p.edit) read.add(r.teamId);
  }
  return { read: [...read], edit: [...edit] };
}

export async function attendanceAccess(userId: string): Promise<AttendanceAccess> {
  const [reach, roles] = await Promise.all([viewerReach(userId), attendanceRoleTeams(userId)]);
  const teamIds = [...new Set([...reach.ownedTeamIds, ...roles.read])];
  const editTeamIds = [...new Set([...reach.ownedTeamIds, ...roles.edit])];
  return {
    canManage: reach.instanceWide || teamIds.length > 0,
    canEdit: reach.instanceWide || editTeamIds.length > 0,
    allPeople: reach.instanceWide,
    canManageHolidays: reach.instanceWide || roles.edit.length > 0,
    teamIds: reach.instanceWide ? [] : teamIds,
    editTeamIds: reach.instanceWide ? [] : editTeamIds,
  };
}

export async function requireManager(userId: string): Promise<AttendanceAccess> {
  const access = await attendanceAccess(userId);
  if (!access.canManage)
    throw new HttpError(403, 'Only a team owner, HR or the admin can see other people');
  return access;
}

export async function requireEditor(userId: string): Promise<AttendanceAccess> {
  const access = await attendanceAccess(userId);
  if (!access.canEdit)
    throw new HttpError(403, 'Only a team owner, HR or the admin can change attendance');
  return access;
}

export interface Person {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  joinDay: string;
  teams: string[];
  teamIds: number[];
}

// The teams a manager can filter by: every team with a project for admin and HR, the
// owned ones for an owner.
export async function manageableTeams(access: AttendanceAccess) {
  const rows = await db
    .selectDistinct({ id: team.id, name: team.name })
    .from(team)
    .innerJoin(project, eq(project.teamId, team.id))
    .where(access.allPeople ? undefined : inArray(team.id, access.teamIds.length ? access.teamIds : [-1]))
    .orderBy(asc(team.name));
  return rows;
}

// The people a manager sees, optionally narrowed to one team. A person belongs to a
// team through the team itself or through any of its projects. AI agents' bot users
// and deactivated accounts are left out.
export async function visiblePeople(access: AttendanceAccess, teamId?: number): Promise<Person[]> {
  let teamIds: number[] | null = access.allPeople ? null : access.teamIds;
  if (teamId != null) {
    if (teamIds && !teamIds.includes(teamId))
      throw new HttpError(403, 'You can only see the teams you cover');
    teamIds = [teamId];
  }

  // Team links: direct membership, and membership of a project in the team.
  const direct = db
    .select({ userId: teamMember.userId, teamId: teamMember.teamId })
    .from(teamMember)
    .where(and(ne(teamMember.role, 'agent'), teamIds ? inArray(teamMember.teamId, teamIds) : undefined));
  const viaProject = db
    .select({ userId: projectMember.userId, teamId: project.teamId })
    .from(projectMember)
    .innerJoin(project, eq(project.id, projectMember.projectId))
    .where(teamIds ? inArray(project.teamId, teamIds) : undefined);
  const [directRows, projectRows] = await Promise.all([direct, viaProject]);
  const links = [...directRows, ...projectRows];

  // Admin and HR see everyone, including people in no team yet.
  const userWhere = and(
    isNull(aiAgent.id),
    or(isNull(user.active), eq(user.active, true)),
    teamIds ? inArray(user.id, [...new Set(links.map((l) => l.userId)), '']) : undefined,
  );
  const users = await db
    .select({ id: user.id, name: user.name, email: user.email, image: user.image, createdAt: user.createdAt })
    .from(user)
    .leftJoin(aiAgent, eq(aiAgent.userId, user.id))
    .where(userWhere)
    .orderBy(asc(user.name));

  // Team names for the "Teams" column: only teams with a project, so nobody's
  // empty personal team shows up.
  const realTeams = await db
    .selectDistinct({ id: team.id, name: team.name })
    .from(team)
    .innerJoin(project, eq(project.teamId, team.id));
  const teamName = new Map(realTeams.map((t) => [t.id, t.name]));
  const byUser = new Map<string, Set<string>>();
  const idsByUser = new Map<string, Set<number>>();
  for (const l of links) {
    if (!idsByUser.has(l.userId)) idsByUser.set(l.userId, new Set());
    idsByUser.get(l.userId)!.add(l.teamId);
    const name = teamName.get(l.teamId);
    if (!name) continue;
    if (!byUser.has(l.userId)) byUser.set(l.userId, new Set());
    byUser.get(l.userId)!.add(name);
  }
  return users.map((u) => ({
    userId: u.id,
    name: u.name,
    email: u.email,
    image: u.image,
    joinDay: dayInZone(u.createdAt),
    teams: [...(byUser.get(u.id) ?? [])].sort(),
    teamIds: [...(idsByUser.get(u.id) ?? [])],
  }));
}

// The teams a person is in: directly, or through a project of the team.
async function teamsOf(userId: string): Promise<Set<number>> {
  const [direct, viaProject] = await Promise.all([
    db
      .select({ teamId: teamMember.teamId })
      .from(teamMember)
      .where(and(eq(teamMember.userId, userId), ne(teamMember.role, 'agent'))),
    db
      .select({ teamId: project.teamId })
      .from(projectMember)
      .innerJoin(project, eq(project.id, projectMember.projectId))
      .where(eq(projectMember.userId, userId)),
  ]);
  return new Set([...direct, ...viaProject].map((r) => r.teamId));
}

export function canEditMember(access: AttendanceAccess, person: Pick<Person, 'teamIds'>): boolean {
  return access.allPeople || person.teamIds.some((id) => access.editTeamIds.includes(id));
}

export async function assertCanSeePerson(access: AttendanceAccess, userId: string) {
  if (access.allPeople) return;
  const teams = await teamsOf(userId);
  if (!access.teamIds.some((id) => teams.has(id)))
    throw new HttpError(403, 'This person is not in a team you cover');
}

export async function assertCanEditPerson(access: AttendanceAccess, userId: string) {
  if (access.allPeople) return;
  const teams = await teamsOf(userId);
  if (!access.editTeamIds.some((id) => teams.has(id)))
    throw new HttpError(403, 'You can only change the attendance of people in the teams you cover');
}

// Kept for callers written before hr-role-attendance.patch: managing a person means
// being allowed to change their days.
export const assertCanManagePerson = assertCanEditPerson;

async function joinDayOf(userId: string): Promise<string> {
  const [row] = await db.select({ createdAt: user.createdAt }).from(user).where(eq(user.id, userId));
  if (!row) throw new HttpError(404, 'User not found');
  return dayInZone(row.createdAt);
}

// ── Records ───────────────────────────────────────────────────────────────────

function recordDto(r: RecordRow | undefined | null) {
  if (!r) return null;
  return {
    day: r.day,
    checkedInAt: iso(r.checkedInAt),
    checkedOutAt: r.checkedOutAt ? iso(r.checkedOutAt) : null,
    checkInTime: timeInZone(r.checkedInAt),
    checkOutTime: timeInZone(r.checkedOutAt),
    source: r.source === 'manager' ? ('manager' as const) : ('self' as const),
    note: r.note,
  };
}

async function findRecord(userId: string, day: string): Promise<RecordRow | undefined> {
  const [row] = await db
    .select({
      userId: attendanceRecord.userId,
      day: attendanceRecord.day,
      checkedInAt: attendanceRecord.checkedInAt,
      checkedOutAt: attendanceRecord.checkedOutAt,
      source: attendanceRecord.source,
      note: attendanceRecord.note,
    })
    .from(attendanceRecord)
    .where(and(eq(attendanceRecord.userId, userId), eq(attendanceRecord.day, day)));
  return row;
}

// Marks today present. Marking twice keeps the first time.
export async function checkIn(userId: string, note?: string) {
  const day = today();
  await db
    .insert(attendanceRecord)
    .values({ userId, day, source: 'self', note: note?.trim() || null })
    .onConflictDoNothing();
  return recordDto(await findRecord(userId, day));
}

export async function checkOut(userId: string) {
  const day = today();
  const existing = await findRecord(userId, day);
  if (!existing) throw new HttpError(409, 'Mark your attendance before checking out');
  await db
    .update(attendanceRecord)
    .set({ checkedOutAt: new Date() })
    .where(and(eq(attendanceRecord.userId, userId), eq(attendanceRecord.day, day)));
  return recordDto(await findRecord(userId, day));
}

// Takes one day out of a person's approved leaves: a one-day leave is cancelled, a
// leave starting or ending on it is shortened, and one spanning it is split in two.
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function carveLeaveDay(tx: Tx, userId: string, day: string, by: string) {
  const covering = await tx
    .select()
    .from(leaveRequest)
    .where(
      and(
        eq(leaveRequest.userId, userId),
        eq(leaveRequest.status, 'approved'),
        lte(leaveRequest.startDate, day),
        gte(leaveRequest.endDate, day),
      ),
    );
  for (const l of covering) {
    if (l.startDate === day && l.endDate === day) {
      await tx
        .update(leaveRequest)
        .set({ status: 'cancelled', decidedBy: by, decidedAt: new Date() })
        .where(eq(leaveRequest.id, l.id));
    } else if (l.startDate === day) {
      await tx.update(leaveRequest).set({ startDate: addDays(day, 1) }).where(eq(leaveRequest.id, l.id));
    } else if (l.endDate === day) {
      await tx.update(leaveRequest).set({ endDate: addDays(day, -1) }).where(eq(leaveRequest.id, l.id));
    } else {
      await tx.update(leaveRequest).set({ endDate: addDays(day, -1) }).where(eq(leaveRequest.id, l.id));
      await tx.insert(leaveRequest).values({
        userId,
        startDate: addDays(day, 1),
        endDate: l.endDate,
        leaveType: l.leaveType,
        reason: l.reason,
        status: 'approved',
        decidedBy: by,
        decidedAt: new Date(),
      });
    }
  }
}

export interface SetDayInput {
  userId: string;
  day: string;
  // Before hr-role-attendance.patch the body carried only `present`; it still works
  // (true = present, false = back to automatic).
  present?: boolean;
  status?: string; // a DayEdit
  checkIn?: string; // HH:MM, India time
  checkOut?: string | null; // HH:MM, India time; null or '' clears it
  leaveType?: string; // a LeaveType
  note?: string;
}

// A correction of any day of a person by an owner, HR or the admin:
//   present  writes the record with the given times (replacing one already there)
//            and takes the day out of any leave. Not for days ahead.
//   absent   removes the record and takes the day out of any leave.
//   leave    removes the record and records a one-day leave, unless one covers it.
//   auto     removes the record only (the day shows what it would on its own).
export async function setDay(access: AttendanceAccess, managerId: string, input: SetDayInput) {
  const { userId, day } = input;
  if (!isDay(day)) throw new HttpError(400, 'Dates must be YYYY-MM-DD');
  const status = (input.status ?? (input.present ? 'present' : 'auto')) as DayEdit;
  if (!DAY_EDITS.includes(status)) throw new HttpError(400, 'Unknown day status');
  const leaveType = input.leaveType as LeaveType | undefined;
  if (leaveType && !LEAVE_TYPES.includes(leaveType)) throw new HttpError(400, 'Unknown leave type');
  await assertCanEditPerson(access, userId);
  const note = input.note?.trim() || null;
  const now = today();

  if (status === 'present') {
    if (day > now) throw new HttpError(400, 'A day ahead cannot be marked present; record leave instead');
    const existing = await findRecord(userId, day);
    const checkedInAt = input.checkIn
      ? instantInZone(day, input.checkIn)
      : (existing?.checkedInAt ?? instantInZone(day, '12:00'));
    let checkedOutAt: Date | null = existing?.checkedOutAt ?? null;
    if (input.checkOut !== undefined) checkedOutAt = input.checkOut ? instantInZone(day, input.checkOut) : null;
    if (checkedOutAt && checkedOutAt <= checkedInAt)
      throw new HttpError(400, 'The check-out time must be after the check-in time');
    await db.transaction(async (tx) => {
      await carveLeaveDay(tx, userId, day, managerId);
      await tx
        .insert(attendanceRecord)
        .values({ userId, day, source: 'manager', markedBy: managerId, note, checkedInAt, checkedOutAt })
        .onConflictDoUpdate({
          target: [attendanceRecord.userId, attendanceRecord.day],
          set: { source: 'manager', markedBy: managerId, note, checkedInAt, checkedOutAt },
        });
    });
  } else {
    if (status === 'leave') {
      if (weekday(day) === 0) throw new HttpError(400, 'That day is a Sunday, already off');
      if ((await holidaySet(day, day)).has(day)) throw new HttpError(400, 'That day is a company holiday, already off');
    }
    await db.transaction(async (tx) => {
      await tx
        .delete(attendanceRecord)
        .where(and(eq(attendanceRecord.userId, userId), eq(attendanceRecord.day, day)));
      if (status === 'absent') await carveLeaveDay(tx, userId, day, managerId);
      if (status === 'leave') {
        const [covered] = await tx
          .select({ id: leaveRequest.id })
          .from(leaveRequest)
          .where(
            and(
              eq(leaveRequest.userId, userId),
              eq(leaveRequest.status, 'approved'),
              lte(leaveRequest.startDate, day),
              gte(leaveRequest.endDate, day),
            ),
          );
        if (covered && leaveType) {
          // Already on leave that day: a one-day leave takes the new type.
          await tx
            .update(leaveRequest)
            .set({ leaveType: leaveType })
            .where(
              and(eq(leaveRequest.id, covered.id), eq(leaveRequest.startDate, day), eq(leaveRequest.endDate, day)),
            );
        } else if (!covered) {
          await tx.insert(leaveRequest).values({
            userId,
            startDate: day,
            endDate: day,
            leaveType: leaveType ?? 'casual',
            reason: note ?? '',
            status: 'approved',
            decidedBy: managerId,
            decidedAt: new Date(),
          });
        }
      }
    });
  }
  return { userId, day, record: recordDto(await findRecord(userId, day)) };
}

// ── Leaves ────────────────────────────────────────────────────────────────────

function leaveDto(l: LeaveRow, holidays: Set<string>, who?: Pick<Person, 'name' | 'email'>) {
  return {
    id: l.id,
    userId: l.userId,
    userName: who?.name ?? null,
    userEmail: who?.email ?? null,
    startDate: l.startDate,
    endDate: l.endDate,
    leaveType: l.leaveType as LeaveType,
    reason: l.reason,
    status: l.status === 'cancelled' ? ('cancelled' as const) : ('approved' as const),
    days: leaveWorkingDays(l.startDate, l.endDate, holidays),
    createdAt: iso(l.createdAt),
  };
}
export type LeaveDto = ReturnType<typeof leaveDto>;

async function holidaySet(from: string, to: string): Promise<Set<string>> {
  return new Set((await listHolidays(from, to)).map((h) => h.day));
}

export async function applyLeave(
  userId: string,
  input: { startDate: string; endDate: string; leaveType: LeaveType; reason?: string },
) {
  const { startDate, endDate } = input;
  if (!isDay(startDate) || !isDay(endDate)) throw new HttpError(400, 'Dates must be YYYY-MM-DD');
  if (endDate < startDate) throw new HttpError(400, 'The leave ends before it starts');
  if (daysBetween(startDate, endDate).length > MAX_LEAVE_DAYS)
    throw new HttpError(400, `A leave can be at most ${MAX_LEAVE_DAYS} days long`);
  if (startDate < addDays(today(), -LEAVE_BACKDATE_DAYS))
    throw new HttpError(400, `A leave can start at most ${LEAVE_BACKDATE_DAYS} days back`);
  const holidays = await holidaySet(startDate, endDate);
  if (leaveWorkingDays(startDate, endDate, holidays) === 0)
    throw new HttpError(400, 'Those days are all Sundays or holidays already');

  const overlap = await db
    .select({ id: leaveRequest.id })
    .from(leaveRequest)
    .where(
      and(
        eq(leaveRequest.userId, userId),
        eq(leaveRequest.status, 'approved'),
        lte(leaveRequest.startDate, endDate),
        gte(leaveRequest.endDate, startDate),
      ),
    );
  if (overlap.length) throw new HttpError(409, 'You already have leave on some of those days');

  const [row] = await db
    .insert(leaveRequest)
    .values({
      userId,
      startDate,
      endDate,
      leaveType: input.leaveType,
      reason: input.reason?.trim() ?? '',
      status: 'approved',
    })
    .returning();
  return leaveDto(row, holidays);
}

// The person cancels their own leave before it starts; a manager who sees them can
// cancel it at any time.
export async function cancelLeave(callerId: string, leaveId: number) {
  const [row] = await db.select().from(leaveRequest).where(eq(leaveRequest.id, leaveId));
  if (!row) throw new HttpError(404, 'Leave not found');
  if (row.userId === callerId) {
    if (row.startDate <= today()) {
      const access = await attendanceAccess(callerId);
      if (!access.canEdit)
        throw new HttpError(409, 'A leave that has started can only be cancelled by an owner, HR or the admin');
      await assertCanEditPerson(access, callerId).catch(() => {
        throw new HttpError(409, 'A leave that has started can only be cancelled by an owner, HR or the admin');
      });
    }
  } else {
    const access = await requireEditor(callerId);
    await assertCanEditPerson(access, row.userId);
  }
  if (row.status === 'cancelled') return leaveDto(row, await holidaySet(row.startDate, row.endDate));
  const [updated] = await db
    .update(leaveRequest)
    .set({ status: 'cancelled', decidedBy: callerId, decidedAt: new Date() })
    .where(eq(leaveRequest.id, leaveId))
    .returning();
  return leaveDto(updated, await holidaySet(row.startDate, row.endDate));
}

// ── The caller's own register ─────────────────────────────────────────────────

export async function myAttendance(userId: string, from: string, to: string) {
  const [joinDay, reg, access, ownLeaves] = await Promise.all([
    joinDayOf(userId),
    loadRegister([userId], from, to),
    attendanceAccess(userId),
    // Every leave of theirs from a month back on, for the "My leaves" list.
    db
      .select({
        id: leaveRequest.id,
        userId: leaveRequest.userId,
        startDate: leaveRequest.startDate,
        endDate: leaveRequest.endDate,
        leaveType: leaveRequest.leaveType,
        reason: leaveRequest.reason,
        status: leaveRequest.status,
        createdAt: leaveRequest.createdAt,
      })
      .from(leaveRequest)
      .where(and(eq(leaveRequest.userId, userId), gte(leaveRequest.endDate, addDays(today(), -60))))
      .orderBy(desc(leaveRequest.startDate))
      .limit(50),
  ]);
  const days = daysBetween(from, to);
  const statuses = personDays(reg, userId, joinDay, days);
  const todayRecord = await findRecord(userId, reg.ctx.today);
  const leaveHolidays = ownLeaves.length
    ? await holidaySet(
        ownLeaves.reduce((m, l) => (l.startDate < m ? l.startDate : m), ownLeaves[0].startDate),
        ownLeaves.reduce((m, l) => (l.endDate > m ? l.endDate : m), ownLeaves[0].endDate),
      )
    : new Set<string>();
  return {
    timezone: ATTENDANCE_TIMEZONE,
    today: reg.ctx.today,
    todayOff: isOffDay(reg.ctx.today, reg.ctx)
      ? weekday(reg.ctx.today) === 0
        ? ('sunday' as const)
        : ('holiday' as const)
      : null,
    todayRecord: recordDto(todayRecord),
    todayLeave: !!leaveCovers(reg.leaves, userId, reg.ctx.today),
    from,
    to,
    days: days.map((d, i) => {
      const r = reg.recordMap.get(`${userId}|${d}`);
      return {
        day: d,
        status: statuses[i],
        checkInTime: timeInZone(r?.checkedInAt ?? null),
        checkOutTime: timeInZone(r?.checkedOutAt ?? null),
      };
    }),
    summary: summarize(statuses, days, reg.ctx),
    leaves: ownLeaves.map((l) => leaveDto(l, leaveHolidays)),
    holidays: reg.holidays,
    canManage: access.canManage,
    canEdit: access.canEdit,
    canManageHolidays: access.canManageHolidays,
  };
}

// ── The manager's overview ────────────────────────────────────────────────────

export async function overview(
  managerId: string,
  opts: { from: string; to: string; teamId?: number; search?: string },
) {
  const access = await requireManager(managerId);
  let people = await visiblePeople(access, opts.teamId);
  const q = opts.search?.trim().toLowerCase();
  if (q) people = people.filter((p) => p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q));
  const ids = people.map((p) => p.userId);
  const reg = await loadRegister(ids, opts.from, opts.to);
  const days = daysBetween(opts.from, opts.to);
  const teams = await manageableTeams(access);
  const byId = new Map(people.map((p) => [p.userId, p]));

  const members = people.map((p) => {
    const statuses = personDays(reg, p.userId, p.joinDay, days);
    return {
      userId: p.userId,
      name: p.name,
      email: p.email,
      image: p.image,
      joinDay: p.joinDay,
      teams: p.teams,
      canEdit: canEditMember(access, p),
      summary: summarize(statuses, days, reg.ctx),
      days: statuses,
    };
  });
  const leaves = reg.leaves.map((l) => leaveDto(l, reg.ctx.holidays, byId.get(l.userId)));
  return {
    from: opts.from,
    to: opts.to,
    today: reg.ctx.today,
    timezone: ATTENDANCE_TIMEZONE,
    dates: days,
    members,
    leaves,
    holidays: reg.holidays,
    teams,
    allPeople: access.allPeople,
    canEdit: access.canEdit,
    canManageHolidays: access.canManageHolidays,
    totals: {
      people: members.length,
      presentToday: members.filter((m) => {
        const i = days.indexOf(reg.ctx.today);
        return i >= 0 && m.days[i] === 'present';
      }).length,
      onLeaveToday: reg.leaves.filter(
        (l) => l.status === 'approved' && l.startDate <= reg.ctx.today && l.endDate >= reg.ctx.today,
      ).length,
    },
  };
}

// One person's days in a range, with times, for the manager's detail panel and the
// export's per-person sheet.
export async function personDetail(managerId: string, userId: string, from: string, to: string) {
  const access = await requireManager(managerId);
  await assertCanSeePerson(access, userId);
  const canEdit = await assertCanEditPerson(access, userId).then(
    () => true,
    () => false,
  );
  const joinDay = await joinDayOf(userId);
  const reg = await loadRegister([userId], from, to);
  const days = daysBetween(from, to);
  const statuses = personDays(reg, userId, joinDay, days);
  return {
    userId,
    from,
    to,
    today: reg.ctx.today,
    canEdit,
    summary: summarize(statuses, days, reg.ctx),
    days: days.map((d, i) => {
      const r = reg.recordMap.get(`${userId}|${d}`);
      const leave = leaveCovers(reg.leaves, userId, d);
      return {
        day: d,
        status: statuses[i],
        checkInTime: timeInZone(r?.checkedInAt ?? null),
        checkOutTime: timeInZone(r?.checkedOutAt ?? null),
        source: r ? (r.source === 'manager' ? ('manager' as const) : ('self' as const)) : null,
        note: r?.note ?? null,
        leaveType: leave ? (leave.leaveType as LeaveType) : null,
        holiday: reg.holidays.find((h) => h.day === d)?.name ?? null,
      };
    }),
  };
}
