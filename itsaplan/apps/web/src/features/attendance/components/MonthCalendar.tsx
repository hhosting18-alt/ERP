'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { AttendanceDay, AttendanceSummary, Holiday } from '@/lib/api/endpoints/attendance';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { LEGEND, STATUS_STYLE, addDays, formatDay, monthStart, weekday } from '../dates';

const WEEK = ['1', '2', '3', '4', '5', '6', '0'] as const; // Monday first

// One month of your own register: each day coloured by its status, with the check-in
// time on present days and the holiday's name on holidays. Read-only: leave is
// applied for only through the "Apply for leave" button, so clicking a day does
// nothing (it used to start picking a leave range, which opened the form by accident).
export default function MonthCalendar({
  month,
  today,
  days,
  summary,
  holidays,
  onMonthChange,
}: {
  month: string; // any day of the month shown
  today: string;
  days: AttendanceDay[];
  summary: AttendanceSummary;
  holidays: Holiday[];
  onMonthChange: (next: string) => void;
}) {
  const t = useTranslations('attendance');
  const format = useFormatter();
  const byDay = new Map(days.map((d) => [d.day, d]));
  const holidayName = new Map(holidays.map((h) => [h.day, h.name]));

  const first = monthStart(month);
  const lead = (weekday(first) + 6) % 7; // blanks before the 1st, Monday first
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push(null);

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t('calendar.previous')}
            onClick={() => onMonthChange(addDays(first, -1))}
          >
            <ChevronLeft />
          </Button>
          <h3 className="min-w-36 text-center text-sm font-semibold">
            {formatDay(format, first, { month: 'long', year: 'numeric' })}
          </h3>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t('calendar.next')}
            onClick={() => onMonthChange(addDays(first, 40))}
          >
            <ChevronRight />
          </Button>
          {monthStart(today) !== first && (
            <Button variant="outline" size="sm" className="h-7" onClick={() => onMonthChange(today)}>
              {t('calendar.thisMonth')}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{t('summary.present', { count: summary.present })}</span>
          <span>{t('summary.absent', { count: summary.absent })}</span>
          <span>{t('summary.leave', { count: summary.leave })}</span>
          <span>{t('summary.off', { count: summary.holidays })}</span>
          {summary.attendancePct != null && (
            <span className="font-medium text-foreground">
              {t('summary.pct', { pct: summary.attendancePct })}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted-foreground">
        {WEEK.map((w) => (
          <div key={w} className="py-1">
            {t(`weekdays.${w}`)}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (!d) return <div key={`blank-${i}`} />;
          const info = byDay.get(d);
          const status = info?.status ?? 'upcoming';
          const title = [
            t(`status.${status}`),
            holidayName.get(d),
            info?.checkInTime ? t('calendar.inAt', { time: info.checkInTime }) : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <div
              key={d}
              title={title}
              className={cn(
                'flex min-h-14 flex-col items-start gap-0.5 rounded-md border border-transparent p-1.5 text-left text-xs',
                STATUS_STYLE[status].cell,
              )}
            >
              <span className={cn('font-semibold', d === today && 'underline underline-offset-2')}>
                {Number(d.slice(8, 10))}
              </span>
              <span className="truncate text-[10px] leading-tight">
                {status === 'present'
                  ? (info?.checkInTime ?? t('status.present'))
                  : status === 'holiday'
                    ? holidayName.get(d)
                    : status === 'upcoming' || status === 'before_join'
                      ? ''
                      : t(`status.${status}`)}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        {LEGEND.map((s) => (
          <span key={s} className="flex items-center gap-1">
            <span className={cn('inline-block size-2.5 rounded-full', STATUS_STYLE[s].dot)} />
            {t(`status.${s}`)}
          </span>
        ))}
      </div>
    </div>
  );
}
