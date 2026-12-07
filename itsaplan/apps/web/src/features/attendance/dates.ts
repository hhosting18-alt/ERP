import type { DateTimeFormatOptions, useFormatter } from 'next-intl';
import type { DayStatus } from '@/lib/api/endpoints/attendance';

// Calendar-day helpers for attendance. Days are YYYY-MM-DD strings computed on UTC
// midnights, so the viewer's own clock never shifts them; "today" comes from the
// API (India time), never from the browser.

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// 0 = Sunday.
export function weekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export function addMonths(day: string, n: number): string {
  const d = new Date(`${monthStart(day)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

export function monthEnd(day: string): string {
  return addDays(addMonths(day, 1), -1);
}

// Weeks run Monday to Sunday.
export function weekStart(day: string): string {
  return addDays(day, -((weekday(day) + 6) % 7));
}

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function toDate(day: string): Date {
  // Local midnight, for date pickers and formatters that work in local time.
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// A day for display. next-intl formats in the server's time zone (UTC in the
// container), not the browser's, so a local midnight from toDate() printed one day
// early in India: "Today" said Tuesday on Wednesday and October said "September".
// Noon UTC formatted in UTC is the same calendar day everywhere.
export function formatDay(
  format: ReturnType<typeof useFormatter>,
  day: string,
  options: DateTimeFormatOptions,
): string {
  return format.dateTime(new Date(`${day}T12:00:00Z`), { ...options, timeZone: 'UTC' });
}

export function fromDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Working days between two days: not Sundays, not company holidays.
export function workingDays(from: string, to: string, holidays: Set<string>): number {
  if (!from || !to || to < from) return 0;
  return daysBetween(from, to).filter((d) => weekday(d) !== 0 && !holidays.has(d)).length;
}

export const STATUS_STYLE: Record<DayStatus, { dot: string; cell: string }> = {
  present: { dot: 'bg-emerald-500', cell: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  absent: { dot: 'bg-red-500', cell: 'bg-red-500/15 text-red-700 dark:text-red-300' },
  leave: { dot: 'bg-sky-500', cell: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  holiday: { dot: 'bg-violet-400', cell: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  weekend: { dot: 'bg-zinc-400', cell: 'bg-muted text-muted-foreground' },
  today: { dot: 'bg-amber-500', cell: 'ring-2 ring-amber-500/60' },
  upcoming: { dot: 'bg-transparent border', cell: '' },
  before_join: { dot: 'bg-transparent border border-dashed', cell: 'text-muted-foreground/60' },
};

// The statuses the legend explains, in reading order.
export const LEGEND: DayStatus[] = ['present', 'absent', 'leave', 'holiday', 'weekend', 'today'];
