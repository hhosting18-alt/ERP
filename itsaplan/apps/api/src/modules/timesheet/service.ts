import {
  db,
  issue,
  issueWorker,
  project,
  projectColumn,
  projectMember,
  timesheetEntry,
  timesheetViewGrant,
} from '@repo/db';
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import {
  addDays,
  assertCanSeePerson,
  attendanceAccess,
  isDay,
  listHolidays,
  today,
  visiblePeople,
  weekday,
  type AttendanceAccess,
  type Person,
} from '#modules/attendance/service';
import { viewerReach } from '#modules/simple-dashboard/service';

// Timesheets (Zescorp, timesheet.patch).
//
// Everyone fills in their own week: hours per day on each work item they are a
// working member of, Project cards and their tasks and subtasks alike. The rows are
// grouped under the top-level card they belong to (the project). One that is done,
// cancelled or archived drops off, unless hours were already logged on it that week.
//
// Days are company days (the attendance time zone, India by default) and weeks run
// Monday to Sunday. A day can be filled in up to TIMESHEET_EDIT_DAYS back (31 by
// default), never ahead, and holds at most 24 hours in total.
//
// Who sees other people's timesheets, read-only (payments-timesheet-viewers.patch):
//   admin (god), god-mode HR, and every owner (of a team or of a workspace)
//                        everyone
//   HR team role         the people of the teams the attendance rule gives them
//   anyone               the people the admin granted them in god mode
//                        (timesheet_view_grant)
//
// Who exports the Excel workbook (timesheet-export.patch): the admin (god), god-mode
// HR, every owner (of a team or of a workspace) and HR team roles, each for the people
// they see in the Team view. People who only hold a god-mode viewing grant read but do
// not export. Checked from the database on every request (never from the session), so
// someone promoted to owner, HR or admin later can export on their next request, and
// someone demoted loses it just as fast.

const MAX_DAY_MINUTES = 24 * 60;

export function editDays(): number {
  const n = Number(process.env.TIMESHEET_EDIT_DAYS);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 31;
}

// The Monday of the week a day falls in.
export function weekStart(day: string): string {
  return addDays(day, -((weekday(day) + 6) % 7));
}

export function resolveWeek(day?: string) {
  const d = day ?? today();
  if (!isDay(d)) throw new HttpError(400, 'Dates must be YYYY-MM-DD');
  const from = weekStart(d);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  return { from, to: days[6]!, days };
}

const toHours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

export interface TimesheetReach {
  all: boolean;
  access: AttendanceAccess;
  granted: Set<string>;
  canReview: boolean;
  // Owners, HR (god-mode or team role) and the admin; not grant-only viewers.
  canExport: boolean;
}

async function ownsAWorkspace(userId: string): Promise<boolean> {
  const rows = await db
    .select({ one: sql`1` })
    .from(projectMember)
    .where(and(eq(projectMember.userId, userId), eq(projectMember.role, 'owner')))
    .limit(1);
  return rows.length > 0;
}

export async function grantedSubjects(viewerId: string): Promise<string[]> {
  const rows = await db
    .select({ id: timesheetViewGrant.subjectUserId })
    .from(timesheetViewGrant)
    .where(eq(timesheetViewGrant.viewerUserId, viewerId));
  return rows.map((r) => r.id);
}

export async function timesheetReach(viewerId: string): Promise<TimesheetReach> {
  const [access, reach, ownsWorkspace, granted] = await Promise.all([
    attendanceAccess(viewerId),
    viewerReach(viewerId),
    ownsAWorkspace(viewerId),
    grantedSubjects(viewerId),
  ]);
  const all = access.allPeople || reach.ownedTeamIds.length > 0 || ownsWorkspace;
  const grantedSet = new Set(granted.filter((id) => id !== viewerId));
  return {
    all,
    access,
    granted: grantedSet,
    canReview: all || access.canManage || grantedSet.size > 0,
    canExport: all || access.canManage,
  };
}

// The gate of the Excel export: throws unless the viewer is an owner, HR or the admin.
export async function requireExporter(viewerId: string): Promise<TimesheetReach> {
  const reach = await timesheetReach(viewerId);
  if (!reach.canExport)
    throw new HttpError(403, 'Only owners, HR and the admin can export timesheets');
  return reach;
}

const everyoneAccess = (access: AttendanceAccess): AttendanceAccess => ({
  ...access,
  allPeople: true,
  teamIds: [],
});

// The people a viewer reads the timesheets of, optionally narrowed to one team.
export async function timesheetPeople(reach: TimesheetReach, teamId?: number): Promise<Person[]> {
  if (reach.all) return visiblePeople(everyoneAccess(reach.access), teamId);
  const { access } = reach;
  const covered =
    access.canManage && (teamId == null || access.teamIds.includes(teamId))
      ? await visiblePeople(access, teamId)
      : [];
  if (reach.granted.size === 0) return covered;
  const everyone = await visiblePeople(everyoneAccess(access));
  const byId = new Map(covered.map((p) => [p.userId, p]));
  for (const p of everyone)
    if (reach.granted.has(p.userId) && (teamId == null || p.teamIds.includes(teamId)))
      byId.set(p.userId, p);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export interface TimesheetRow {
  issueId: number;
  // The top-level card the item belongs to (itself for a top-level card).
  groupId: number;
  groupIdentifier: string;
  groupTitle: string;
  identifier: string;
  title: string;
  workspaceKey: string;
  workspaceName: string;
  stateName: string;
  stateType: string;
  stateColor: string;
  isWorker: boolean;
  hours: Record<string, number>;
  total: number;
}

export interface TimesheetWeek {
  userId: string;
  week: { from: string; to: string; days: string[] };
  today: string;
  editableFrom: string;
  editable: boolean;
  holidays: { day: string; name: string }[];
  rows: TimesheetRow[];
  dayTotals: Record<string, number>;
  weekTotal: number;
  canReview: boolean;
  canExport: boolean;
}

const cardColumns = {
  issueId: issue.id,
  parentId: issue.parentId,
  sequenceNumber: issue.sequenceNumber,
  title: issue.title,
  workspaceKey: project.key,
  workspaceName: project.name,
  stateName: projectColumn.name,
  stateType: projectColumn.stateType,
  stateColor: projectColumn.color,
};

// The person's work items still in play: working member, not archived, not done.
async function activeCards(userId: string) {
  return db
    .select(cardColumns)
    .from(issueWorker)
    .innerJoin(issue, eq(issue.id, issueWorker.issueId))
    .innerJoin(project, eq(project.id, issue.projectId))
    .leftJoin(projectColumn, eq(projectColumn.id, issue.columnId))
    .where(
      and(
        eq(issueWorker.userId, userId),
        sql`${issue.archivedAt} IS NULL`,
        sql`coalesce(${projectColumn.stateType}, '') NOT IN ('completed', 'canceled')`,
      ),
    );
}

interface Root {
  id: number;
  identifier: string;
  title: string;
}

// The top-level card each item sits under, following parents up (subtasks of
// subtasks included). A top-level item is its own root.
export async function rootsOf(items: { issueId: number; parentId: number | null }[]) {
  const node = new Map<number, { parentId: number | null; identifier: string; title: string }>();
  let pending = [...new Set(items.map((i) => i.parentId).filter((p): p is number => p != null))];
  for (let depth = 0; pending.length && depth < 10; depth++) {
    const rows = await db
      .select({
        id: issue.id,
        parentId: issue.parentId,
        sequenceNumber: issue.sequenceNumber,
        title: issue.title,
        key: project.key,
      })
      .from(issue)
      .innerJoin(project, eq(project.id, issue.projectId))
      .where(inArray(issue.id, pending));
    for (const r of rows)
      node.set(r.id, {
        parentId: r.parentId,
        identifier: `${r.key}-${r.sequenceNumber}`,
        title: r.title,
      });
    pending = [
      ...new Set(rows.map((r) => r.parentId).filter((p): p is number => p != null && !node.has(p))),
    ];
  }
  return (parentId: number | null): Root | null => {
    let id = parentId;
    let last: Root | null = null;
    for (let i = 0; id != null && i < 12; i++) {
      const n = node.get(id);
      if (!n) break;
      last = { id, identifier: n.identifier, title: n.title };
      id = n.parentId;
    }
    return last;
  };
}

async function cardsById(ids: number[]) {
  if (!ids.length) return [];
  return db
    .select(cardColumns)
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .leftJoin(projectColumn, eq(projectColumn.id, issue.columnId))
    .where(inArray(issue.id, ids));
}

async function workerOf(userId: string): Promise<Set<number>> {
  const rows = await db
    .select({ issueId: issueWorker.issueId })
    .from(issueWorker)
    .where(eq(issueWorker.userId, userId));
  return new Set(rows.map((r) => r.issueId));
}

export async function weekFor(
  userId: string,
  viewerId: string,
  day?: string,
): Promise<TimesheetWeek> {
  const week = resolveWeek(day);
  const now = today();
  const editableFrom = addDays(now, -editDays());
  const [entries, active, workers, holidays, reach] = await Promise.all([
    db
      .select({
        issueId: timesheetEntry.issueId,
        day: timesheetEntry.day,
        minutes: timesheetEntry.minutes,
      })
      .from(timesheetEntry)
      .where(
        and(
          eq(timesheetEntry.userId, userId),
          gte(timesheetEntry.day, week.from),
          lte(timesheetEntry.day, week.to),
        ),
      ),
    activeCards(userId),
    workerOf(userId),
    listHolidays(week.from, week.to),
    timesheetReach(viewerId),
  ]);

  const logged = new Set(entries.map((e) => e.issueId));
  const known = new Set(active.map((c) => c.issueId));
  const extra = await cardsById([...logged].filter((id) => !known.has(id)));
  const cards = [...active, ...extra];

  const rootOf = await rootsOf(cards);

  const minutesBy = new Map<number, Map<string, number>>();
  for (const e of entries) {
    if (!minutesBy.has(e.issueId)) minutesBy.set(e.issueId, new Map());
    minutesBy.get(e.issueId)!.set(e.day, e.minutes);
  }

  const dayMinutes: Record<string, number> = Object.fromEntries(week.days.map((d) => [d, 0]));
  const rows: TimesheetRow[] = cards
    .map((c) => {
      const m = minutesBy.get(c.issueId) ?? new Map<string, number>();
      const hours: Record<string, number> = {};
      let total = 0;
      for (const d of week.days) {
        const v = m.get(d) ?? 0;
        hours[d] = toHours(v);
        total += v;
        dayMinutes[d]! += v;
      }
      const identifier = `${c.workspaceKey}-${c.sequenceNumber}`;
      const root = rootOf(c.parentId) ?? { id: c.issueId, identifier, title: c.title };
      return {
        issueId: c.issueId,
        groupId: root.id,
        groupIdentifier: root.identifier,
        groupTitle: root.title,
        identifier,
        title: c.title,
        workspaceKey: c.workspaceKey,
        workspaceName: c.workspaceName,
        stateName: c.stateName ?? '',
        stateType: c.stateType ?? '',
        stateColor: c.stateColor ?? '',
        isWorker: workers.has(c.issueId),
        hours,
        total: toHours(total),
      };
    })
    // By workspace, then project, the project's own card first, then its items in order.
    .sort(
      (a, b) =>
        a.workspaceName.localeCompare(b.workspaceName) ||
        a.groupTitle.localeCompare(b.groupTitle) ||
        a.groupId - b.groupId ||
        Number(b.issueId === b.groupId) - Number(a.issueId === a.groupId) ||
        a.identifier.localeCompare(b.identifier, undefined, { numeric: true }),
    );

  const weekMinutes = Object.values(dayMinutes).reduce((a, b) => a + b, 0);
  return {
    userId,
    week,
    today: now,
    editableFrom,
    editable: userId === viewerId,
    holidays,
    rows,
    dayTotals: Object.fromEntries(week.days.map((d) => [d, toHours(dayMinutes[d]!)])),
    weekTotal: toHours(weekMinutes),
    canReview: reach.canReview,
    canExport: reach.canExport,
  };
}

export interface EntryInput {
  issueId: number;
  day: string;
  hours: number;
}

// Saves the caller's own hours. 0 clears a cell. Only work items they are a working
// member of (or one they already logged on that day), only days in the editing window, and at most 24
// hours in a day across all projects; otherwise nothing is saved.
export async function saveEntries(userId: string, entries: EntryInput[]): Promise<void> {
  if (!entries.length) return;
  const now = today();
  const editableFrom = addDays(now, -editDays());
  const workers = await workerOf(userId);
  const ids = [...new Set(entries.map((e) => e.issueId))];
  const found = await db.select({ id: issue.id }).from(issue).where(inArray(issue.id, ids));
  const exists = new Set(found.map((c) => c.id));
  const existing = await db
    .select({ issueId: timesheetEntry.issueId, day: timesheetEntry.day })
    .from(timesheetEntry)
    .where(and(eq(timesheetEntry.userId, userId), inArray(timesheetEntry.issueId, ids)));
  const had = new Set(existing.map((e) => `${e.issueId}|${e.day}`));

  const seen = new Set<string>();
  for (const e of entries) {
    if (!isDay(e.day)) throw new HttpError(400, 'Dates must be YYYY-MM-DD');
    if (e.day > now) throw new HttpError(400, `${e.day}: hours can't be filled in ahead of time`);
    if (e.day < editableFrom)
      throw new HttpError(400, `${e.day}: only the last ${editDays()} days can be changed`);
    if (!Number.isFinite(e.hours) || e.hours < 0 || e.hours > 24)
      throw new HttpError(400, 'Hours must be between 0 and 24');
    const key = `${e.issueId}|${e.day}`;
    if (seen.has(key)) throw new HttpError(400, 'The same project and day was sent twice');
    seen.add(key);
    if (!exists.has(e.issueId)) throw new HttpError(404, 'That work item no longer exists');
    if (!workers.has(e.issueId) && !had.has(key))
      throw new HttpError(403, "You're not a working member of that work item");
  }

  await db.transaction(async (tx) => {
    for (const e of entries) {
      const minutes = Math.round(e.hours * 60);
      const where = and(
        eq(timesheetEntry.userId, userId),
        eq(timesheetEntry.issueId, e.issueId),
        eq(timesheetEntry.day, e.day),
      );
      if (minutes <= 0) {
        await tx.delete(timesheetEntry).where(where);
        continue;
      }
      await tx
        .insert(timesheetEntry)
        .values({ userId, issueId: e.issueId, day: e.day, minutes, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [timesheetEntry.userId, timesheetEntry.issueId, timesheetEntry.day],
          set: { minutes, updatedAt: new Date() },
        });
    }
    const days = [...new Set(entries.map((e) => e.day))];
    const totals = await tx
      .select({
        day: timesheetEntry.day,
        minutes: sql<number>`sum(${timesheetEntry.minutes})::int`,
      })
      .from(timesheetEntry)
      .where(and(eq(timesheetEntry.userId, userId), inArray(timesheetEntry.day, days)))
      .groupBy(timesheetEntry.day);
    const over = totals.find((t) => t.minutes > MAX_DAY_MINUTES);
    if (over) throw new HttpError(400, `${over.day}: a day can't add up to more than 24 hours`);
  });
}

export interface TeamWeekPerson {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  teams: string[];
  dayTotals: Record<string, number>;
  weekTotal: number;
}

// The week of everyone the viewer may read (see the rules at the top), as totals.
export async function teamWeek(
  viewerId: string,
  day?: string,
  teamId?: number,
): Promise<{ week: { from: string; to: string; days: string[] }; people: TeamWeekPerson[] }> {
  const reach = await timesheetReach(viewerId);
  if (!reach.canReview) throw new HttpError(403, "You can't see other people's timesheets");
  const week = resolveWeek(day);
  const people = await timesheetPeople(reach, teamId);
  const ids = people.map((p) => p.userId);
  const rows = ids.length
    ? await db
        .select({
          userId: timesheetEntry.userId,
          day: timesheetEntry.day,
          minutes: sql<number>`sum(${timesheetEntry.minutes})::int`,
        })
        .from(timesheetEntry)
        .where(
          and(
            inArray(timesheetEntry.userId, ids),
            gte(timesheetEntry.day, week.from),
            lte(timesheetEntry.day, week.to),
          ),
        )
        .groupBy(timesheetEntry.userId, timesheetEntry.day)
    : [];
  const by = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!by.has(r.userId)) by.set(r.userId, new Map());
    by.get(r.userId)!.set(r.day, r.minutes);
  }
  return {
    week,
    people: people.map((p) => {
      const m = by.get(p.userId) ?? new Map<string, number>();
      const dayTotals = Object.fromEntries(week.days.map((d) => [d, toHours(m.get(d) ?? 0)]));
      const total = week.days.reduce((a, d) => a + (m.get(d) ?? 0), 0);
      return {
        userId: p.userId,
        name: p.name,
        email: p.email,
        image: p.image,
        teams: p.teams,
        dayTotals,
        weekTotal: toHours(total),
      };
    }),
  };
}

export async function personWeek(viewerId: string, userId: string, day?: string) {
  if (userId === viewerId) return weekFor(userId, viewerId, day);
  const reach = await timesheetReach(viewerId);
  if (!reach.all && !reach.granted.has(userId)) {
    if (!reach.access.canManage) throw new HttpError(403, "You can't see this person's timesheet");
    await assertCanSeePerson(reach.access, userId);
  }
  return weekFor(userId, viewerId, day);
}
