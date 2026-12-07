'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useTranslations } from 'next-intl';
import { downloadTimesheetExport } from '@/lib/api/endpoints/timesheet';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { daysBetween, formatDay, monthEnd, monthStart } from '@/features/attendance/dates';

type Period = 'week' | 'month' | 'custom';
const MAX_DAYS = 400;

// The Export button of the timesheet Team view (Zescorp, timesheet-export.patch).
// Rendered only when the API says the viewer may export (owners, HR and the admin,
// worked out from the database on every load, so a promotion shows up on the next
// open); the API checks again and answers 403 to anyone else.
export default function TimesheetExport({ week }: { week: { from: string; to: string } }) {
  const t = useTranslations('attendance.timesheet.export');
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState<Period>('week');
  const [custom, setCustom] = useState({ from: monthStart(week.from), to: week.to });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setCustom({ from: monthStart(week.from), to: week.to });
  }, [open, week.from, week.to]);

  const range =
    period === 'week'
      ? { from: week.from, to: week.to }
      : period === 'month'
        ? { from: monthStart(week.from), to: monthEnd(week.from) }
        : custom;
  const valid =
    !!range.from &&
    !!range.to &&
    range.from <= range.to &&
    daysBetween(range.from, range.to).length <= MAX_DAYS;

  async function run() {
    if (!valid) return;
    setBusy(true);
    try {
      await downloadTimesheetExport(range.from, range.to);
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8">
          <Download />
          {t('button')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3">
        <div>
          <p className="text-sm font-medium">{t('title')}</p>
          <p className="text-xs text-muted-foreground">{t('description')}</p>
        </div>
        <div className="flex rounded-lg bg-muted p-0.5">
          {(['week', 'month', 'custom'] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
              className={cn(
                'flex-1 rounded-md px-2 py-1 text-sm',
                period === p
                  ? 'bg-background font-medium text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`period.${p}`)}
            </button>
          ))}
        </div>
        {period === 'custom' ? (
          <div className="flex items-center gap-1">
            <Input
              type="date"
              className="h-8"
              aria-label={t('from')}
              value={custom.from}
              onChange={(e) => setCustom({ ...custom, from: e.target.value })}
            />
            <span className="text-muted-foreground">–</span>
            <Input
              type="date"
              className="h-8"
              aria-label={t('to')}
              value={custom.to}
              min={custom.from}
              onChange={(e) => setCustom({ ...custom, to: e.target.value })}
            />
          </div>
        ) : (
          <p className="text-center text-sm font-medium">
            {formatDay(format, range.from, { day: 'numeric', month: 'short' })} –{' '}
            {formatDay(format, range.to, { day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
        )}
        {!valid && <p className="text-xs text-destructive">{t('badRange', { max: MAX_DAYS })}</p>}
        <p className="text-xs text-muted-foreground">{t('sheets')}</p>
        <Button size="sm" className="w-full" disabled={!valid || busy} onClick={() => void run()}>
          <Download />
          {busy ? t('exporting') : t('download')}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
