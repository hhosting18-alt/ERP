'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { CalendarPlus, CheckCircle2, LogIn, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import type { MyAttendance } from '@/lib/api/endpoints/attendance';
import { useCheckIn, useCheckOut } from '@/services/attendance.service';
import { Button } from '@/components/ui/button';
import { formatDay } from '../dates';

// Today's attendance: one big button to mark it, then the time and a check-out. On a
// Sunday, a holiday or a day of leave it says so, and marking stays possible for
// someone who works anyway.
export default function TodayCard({
  data,
  onApplyLeave,
}: {
  data: MyAttendance;
  onApplyLeave: () => void;
}) {
  const t = useTranslations('attendance.today');
  const format = useFormatter();
  const checkIn = useCheckIn();
  const checkOut = useCheckOut();
  const record = data.todayRecord;
  const holiday = data.holidays.find((h) => h.day === data.today);

  const notice = data.todayLeave
    ? t('onLeave')
    : data.todayOff === 'sunday'
      ? t('sunday')
      : data.todayOff === 'holiday'
        ? t('holiday', { name: holiday?.name ?? '' })
        : null;

  async function markIn() {
    try {
      await checkIn.mutateAsync(undefined);
      toast.success(t('marked'));
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  async function markOut() {
    try {
      await checkOut.mutateAsync();
      toast.success(t('checkedOut'));
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t('title')}
        </p>
        <p className="text-lg font-semibold">
          {formatDay(format, data.today, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </p>
        {record ? (
          <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="size-4" />
            {record.checkOutTime
              ? t('inOut', { in: record.checkInTime ?? '', out: record.checkOutTime })
              : t('presentSince', { time: record.checkInTime ?? '' })}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">{notice ?? t('notMarked')}</p>
        )}
        {record?.source === 'manager' && (
          <p className="text-xs text-muted-foreground">{t('markedByManager')}</p>
        )}
        {record && notice && <p className="text-xs text-muted-foreground">{notice}</p>}
        <p className="text-xs text-muted-foreground">{t('timezone', { zone: data.timezone })}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!record && (
          <Button size="lg" onClick={() => void markIn()} disabled={checkIn.isPending}>
            <LogIn />
            {t('markPresent')}
          </Button>
        )}
        {record && record.source === 'self' && !record.checkOutTime && (
          <Button variant="outline" onClick={() => void markOut()} disabled={checkOut.isPending}>
            <LogOut />
            {t('checkOut')}
          </Button>
        )}
        <Button variant="outline" onClick={onApplyLeave}>
          <CalendarPlus />
          {t('applyLeave')}
        </Button>
      </div>
    </div>
  );
}
