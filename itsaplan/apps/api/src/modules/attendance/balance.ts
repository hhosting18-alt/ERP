import { db, leaveBalanceAdjustment, leaveRequest, user } from '@repo/db';
import { and, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import {
  assertCanEditPerson,
  dayInZone,
  daysBetween,
  listHolidays,
  today,
  weekday,
  type AttendanceAccess,
} from './service';

// Leave balance (Zescorp, leave-balance.patch).
//
//   * Everyone earns LEAVE_DAYS_PER_MONTH (2) paid leave days at the start of every
//     month, from the month their account was created.
//   * Unused days carry over from month to month: 2 unused in October means 4 can
//     be taken in November, and so on.
//   * The days earned in a year can only be taken in that year. On 1 January the
//     balance starts again from zero (plus the new January days).
//   * A leave can never borrow from a month that has not started: a leave in month
//     M may use only what was earned up to M, less what is taken or booked by then.
//   * Unpaid leave does not use the balance. Sundays and company holidays inside a
//     leave are not counted, as everywhere else in attendance.
//   * An owner, HR or the admin can correct anyone they cover: the correction
//     (leave_balance_adjustment.days) is added to what the person earned that year.
//
// Nothing here is stored except the corrections: the balance is always worked out
// from the leaves themselves, so a cancelled leave gives its days back at once.

export const LEAVE_DAYS_PER_MONTH = (() => {
  const n = Number(process.env.LEAVE_DAYS_PER_MONTH);
  return Number.isFinite(n) && n >= 0 ? n : 2;
})();

// The leave types that use the balance. Unpaid leave is the way to take time off
// once the balance is used up.
export const PAID_LEAVE_TYPES = ['casual', 'sick', 'earned', 'other'] as const;
export const isPaidLeave = (type: string) => (PAID_LEAVE_TYPES as readonly string[]).includes(type);

const MAX_ADJUSTMENT = 366;

export interface LeaveBalance {
  year: number;
  asOf: string; // the day the balance is worked out for
  perMonth: number;
  accrualStartMonth: number | null; // 1-12, null when the account is newer than the year
  earned: number; // earned so far this year (up to and including asOf's month)
  earnedYear: number; // what the whole year earns, by December
  taken: number; // paid leave days on or before asOf this year
  booked: number; // paid leave days after asOf this year
  adjustment: number; // owner / HR / admin correction for the year
  adjustmentNote: string | null;
  // What can still be taken now, this month or later, without borrowing from a
  // month that has not started. Negative when more was taken than earned.
  available: number;
  // Of everything the year earns, what is not taken or booked. Lapses on 31 Dec.
  leftForYear: number;
  // available for a leave starting in each month (index 0 = January); null for a
  // month already over.
  availableByMonth: (number | null)[];
}

interface Usage {
  byMonth: number[]; // 12 entries, paid leave days per month of the year
}

const yearOf = (day: string) => Number(day.slice(0, 4));
const monthOf = (day: string) => Number(day.slice(5, 7));

function accrualStart(joinDay: string, year: number): number | null {
  const joinYear = yearOf(joinDay);
  if (joinYear < year) return 1;
  if (joinYear > year) return null;
  return monthOf(joinDay);
}

// What a person may have taken by the end of month m (1-12), corrections included.
function capThrough(m: number, start: number | null, adjustment: number): number {
  const months = start == null ? 0 : Math.max(0, m - start + 1);
  return months * LEAVE_DAYS_PER_MONTH + adjustment;
}

function cumulative(byMonth: number[]): number[] {
  const out: number[] = [];
  let sum = 0;
  for (const n of byMonth) out.push((sum += n));
  return out;
}

// The days a person can still add to month `from` (1-12) and later, given what is
// already used: the tightest month from there to December.
function headroom(from: number, start: number | null, adjustment: number, used: number[]): number {
  let min = Infinity;
  for (let m = from; m <= 12; m++) min = Math.min(min, capThrough(m, start, adjustment) - used[m - 1]);
  return min;
}

// Paid leave days per month of `year`, for each person.
async function usageFor(
  userIds: string[],
  year: number,
  opts: { excludeLeaveId?: number } = {},
): Promise<{ usage: Map<string, Usage>; holidays: Set<string> }> {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const [leaves, holidayRows] = await Promise.all([
    userIds.length
      ? db
          .select({
            id: leaveRequest.id,
            userId: leaveRequest.userId,
            startDate: leaveRequest.startDate,
            endDate: leaveRequest.endDate,
            leaveType: leaveRequest.leaveType,
          })
          .from(leaveRequest)
          .where(
            and(
              inArray(leaveRequest.userId, userIds),
              eq(leaveRequest.status, 'approved'),
              ne(leaveRequest.leaveType, 'unpaid'),
              lte(leaveRequest.startDate, to),
              gte(leaveRequest.endDate, from),
            ),
          )
      : Promise.resolve([]),
    listHolidays(from, to),
  ]);
  const holidays = new Set(holidayRows.map((h) => h.day));
  const usage = new Map<string, Usage>(userIds.map((id) => [id, { byMonth: Array(12).fill(0) }]));
  for (const l of leaves) {
    if (l.id === opts.excludeLeaveId || !isPaidLeave(l.leaveType)) continue;
    const u = usage.get(l.userId);
    if (!u) continue;
    const s = l.startDate < from ? from : l.startDate;
    const e = l.endDate > to ? to : l.endDate;
    for (const d of daysBetween(s, e)) {
      if (weekday(d) === 0 || holidays.has(d)) continue;
      u.byMonth[monthOf(d) - 1]++;
    }
  }
  return { usage, holidays };
}

async function adjustmentsFor(userIds: string[], year: number) {
  if (!userIds.length) return new Map<string, { days: number; note: string | null }>();
  const rows = await db
    .select({
      userId: leaveBalanceAdjustment.userId,
      days: leaveBalanceAdjustment.days,
      note: leaveBalanceAdjustment.note,
    })
    .from(leaveBalanceAdjustment)
    .where(and(inArray(leaveBalanceAdjustment.userId, userIds), eq(leaveBalanceAdjustment.year, year)));
  return new Map(rows.map((r) => [r.userId, { days: r.days, note: r.note }]));
}

function balanceOf(
  joinDay: string,
  asOf: string,
  byMonth: number[],
  adj: { days: number; note: string | null } | undefined,
): LeaveBalance {
  const year = yearOf(asOf);
  const month = monthOf(asOf);
  const start = accrualStart(joinDay, year);
  const adjustment = adj?.days ?? 0;
  const used = cumulative(byMonth);
  const earned = capThrough(month, start, 0);
  const earnedYear = capThrough(12, start, 0);
  const total = used[11];
  return {
    year,
    asOf,
    perMonth: LEAVE_DAYS_PER_MONTH,
    accrualStartMonth: start,
    earned,
    earnedYear,
    // Split per day by the caller (takenAndBooked): a month cannot say which of its
    // days are before asOf.
    taken: 0,
    booked: 0,
    adjustment,
    adjustmentNote: adj?.note ?? null,
    available: headroom(month, start, adjustment, used),
    leftForYear: earnedYear + adjustment - total,
    availableByMonth: Array.from({ length: 12 }, (_, i) =>
      i + 1 < month ? null : headroom(i + 1, start, adjustment, used),
    ),
  };
}

// Taken (on or before asOf) and booked (after it) paid leave days in asOf's year.
async function takenAndBooked(userIds: string[], asOf: string, holidays: Set<string>) {
  const year = yearOf(asOf);
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const out = new Map<string, { taken: number; booked: number }>(
    userIds.map((id) => [id, { taken: 0, booked: 0 }]),
  );
  if (!userIds.length) return out;
  const leaves = await db
    .select({
      userId: leaveRequest.userId,
      startDate: leaveRequest.startDate,
      endDate: leaveRequest.endDate,
      leaveType: leaveRequest.leaveType,
    })
    .from(leaveRequest)
    .where(
      and(
        inArray(leaveRequest.userId, userIds),
        eq(leaveRequest.status, 'approved'),
        ne(leaveRequest.leaveType, 'unpaid'),
        lte(leaveRequest.startDate, to),
        gte(leaveRequest.endDate, from),
      ),
    );
  for (const l of leaves) {
    if (!isPaidLeave(l.leaveType)) continue;
    const row = out.get(l.userId);
    if (!row) continue;
    const s = l.startDate < from ? from : l.startDate;
    const e = l.endDate > to ? to : l.endDate;
    for (const d of daysBetween(s, e)) {
      if (weekday(d) === 0 || holidays.has(d)) continue;
      if (d <= asOf) row.taken++;
      else row.booked++;
    }
  }
  return out;
}

// The balance of each person as of a day (default today), for the year of that day.
export async function leaveBalances(
  people: { userId: string; joinDay: string }[],
  asOf: string = today(),
): Promise<Map<string, LeaveBalance>> {
  const year = yearOf(asOf);
  const ids = people.map((p) => p.userId);
  const [{ usage, holidays }, adjustments] = await Promise.all([
    usageFor(ids, year),
    adjustmentsFor(ids, year),
  ]);
  const split = await takenAndBooked(ids, asOf, holidays);
  const out = new Map<string, LeaveBalance>();
  for (const p of people) {
    const b = balanceOf(p.joinDay, asOf, usage.get(p.userId)!.byMonth, adjustments.get(p.userId));
    const s = split.get(p.userId)!;
    b.taken = s.taken;
    b.booked = s.booked;
    out.set(p.userId, b);
  }
  return out;
}

export async function leaveBalance(userId: string, joinDay: string, asOf?: string) {
  return (await leaveBalances([{ userId, joinDay }], asOf)).get(userId)!;
}

// The day a balance is shown for, for a register range: today, or the end of the
// range when the range is over.
export function balanceDayFor(to: string): string {
  const now = today();
  return to < now ? to : now;
}

async function joinDayOf(userId: string): Promise<string> {
  const [row] = await db.select({ createdAt: user.createdAt }).from(user).where(eq(user.id, userId));
  if (!row) throw new HttpError(404, 'User not found');
  return dayInZone(row.createdAt);
}

// The balance of one person, looking up when they joined.
export async function leaveBalanceFor(userId: string, asOf?: string): Promise<LeaveBalance> {
  return leaveBalance(userId, await joinDayOf(userId), asOf);
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

// Refuses a paid leave the person has not earned yet. Checked per calendar year: a
// leave across New Year uses each year's own balance.
export async function assertLeaveFits(
  userId: string,
  input: { startDate: string; endDate: string; leaveType: string },
): Promise<void> {
  if (!isPaidLeave(input.leaveType)) return;
  const joinDay = await joinDayOf(userId);
  for (let year = yearOf(input.startDate); year <= yearOf(input.endDate); year++) {
    const [{ usage, holidays }, adjustments] = await Promise.all([
      usageFor([userId], year),
      adjustmentsFor([userId], year),
    ]);
    const s = input.startDate < `${year}-01-01` ? `${year}-01-01` : input.startDate;
    const e = input.endDate > `${year}-12-31` ? `${year}-12-31` : input.endDate;
    const extra: number[] = Array(12).fill(0);
    for (const d of daysBetween(s, e)) {
      if (weekday(d) === 0 || holidays.has(d)) continue;
      extra[monthOf(d) - 1]++;
    }
    const wanted = extra.reduce((a, b) => a + b, 0);
    if (!wanted) continue;
    const start = accrualStart(joinDay, year);
    const adjustment = adjustments.get(userId)?.days ?? 0;
    const before = cumulative(usage.get(userId)!.byMonth);
    const after = cumulative(usage.get(userId)!.byMonth.map((n, i) => n + extra[i]));
    const first = monthOf(s);
    for (let m = first; m <= 12; m++) {
      if (after[m - 1] <= capThrough(m, start, adjustment)) continue;
      const left = Math.max(0, headroom(first, start, adjustment, before));
      throw new HttpError(
        409,
        `Not enough leave balance: you have ${left} paid leave day${left === 1 ? '' : 's'} ` +
          `available for ${MONTH_NAMES[first - 1]} ${year} and this leave needs ${wanted}. ` +
          `You earn ${LEAVE_DAYS_PER_MONTH} a month and unused days carry over until 31 December. ` +
          'Apply for fewer days, or choose Unpaid leave.',
        'LEAVE_BALANCE_EXCEEDED',
      );
    }
  }
}

// An owner, HR or the admin corrects a person's balance for a year. Either the
// correction itself (`adjustment`, added to what the year earns) or the number of
// days the person should have available now (`available`; the correction is worked
// out from it).
export async function setLeaveBalance(
  access: AttendanceAccess,
  editorId: string,
  userId: string,
  input: { year?: number; adjustment?: number; available?: number; note?: string },
): Promise<LeaveBalance> {
  await assertCanEditPerson(access, userId);
  const now = today();
  const year = input.year ?? yearOf(now);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, 'Unknown year');
  // The balance is shown as of today in the current year, and as of 31 December
  // for a year that is over (or 1 January for one ahead).
  const asOf = year === yearOf(now) ? now : year < yearOf(now) ? `${year}-12-31` : `${year}-01-01`;
  const joinDay = await joinDayOf(userId);
  const current = await leaveBalance(userId, joinDay, asOf);

  let days: number;
  if (input.adjustment != null) days = input.adjustment;
  else if (input.available != null) days = current.adjustment + (input.available - current.available);
  else throw new HttpError(400, 'Send either adjustment or available');
  if (!Number.isInteger(days) || Math.abs(days) > MAX_ADJUSTMENT)
    throw new HttpError(400, `A correction must be a whole number of days, at most ${MAX_ADJUSTMENT}`);

  const note = input.note?.trim() || null;
  await db
    .insert(leaveBalanceAdjustment)
    .values({ userId, year, days, note, updatedBy: editorId, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [leaveBalanceAdjustment.userId, leaveBalanceAdjustment.year],
      set: { days, note, updatedBy: editorId, updatedAt: new Date() },
    });
  return leaveBalance(userId, joinDay, asOf);
}
