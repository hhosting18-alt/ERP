'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { DateRange } from 'react-day-picker';
import {
  LEAVE_TYPES,
  PAID_LEAVE_TYPES,
  type Holiday,
  type LeaveBalance,
  type LeaveType,
} from '@/lib/api/endpoints/attendance';
import { cn } from '@/lib/utils';
import { useApplyLeave } from '@/services/attendance.service';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { addDays, formatDay, fromDate, toDate, weekday, workingDays } from '../dates';

// Apply for leave: pick the range on the calendar or type the two dates, choose the
// kind of leave and say why. It takes effect at once; there is no approval step.
// Sundays and holidays inside the range are not counted as leave days. Paid leave
// must fit the balance (leave-balance.patch); the API has the final word, this only
// warns ahead.
export default function LeaveDialog({
  open,
  onClose,
  today,
  holidays,
  balance,
}: {
  open: boolean;
  onClose: () => void;
  today: string;
  holidays: Holiday[];
  balance: LeaveBalance;
}) {
  const t = useTranslations('attendance.leave');
  const tb = useTranslations('attendance.balance');
  const format = useFormatter();
  const apply = useApplyLeave();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [leaveType, setLeaveType] = useState<LeaveType>('casual');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open) return;
    setFrom('');
    setTo('');
    setLeaveType('casual');
    setReason('');
  }, [open]);

  const earliest = addDays(today, -31);
  const holidaySet = new Set(holidays.map((h) => h.day));
  const count = workingDays(from, to || from, holidaySet);
  const invalid = !from || (to !== '' && to < from) || from < earliest || count === 0;

  // What the balance allows for a leave starting on `from`, when it is in the
  // balance's year (a leave in another year uses that year's balance; the API checks).
  const paid = PAID_LEAVE_TYPES.includes(leaveType);
  const startMonth = from ? Number(from.slice(5, 7)) : Number(today.slice(5, 7));
  const sameYear = !from || Number(from.slice(0, 4)) === balance.year;
  const allowed = sameYear ? (balance.availableByMonth[startMonth - 1] ?? balance.available) : null;
  const monthLabel = formatDay(format, from || today, { month: 'long', year: 'numeric' });
  const exceeds = paid && allowed != null && from !== '' && count > allowed;

  const range: DateRange | undefined = from
    ? { from: toDate(from), to: to ? toDate(to) : undefined }
    : undefined;

  async function submit() {
    if (invalid) return;
    try {
      await apply.mutateAsync({
        startDate: from,
        endDate: to || from,
        leaveType,
        reason: reason.trim() || undefined,
      });
      toast.success(t('applied', { count }));
      onClose();
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
          <Calendar
            mode="range"
            selected={range}
            defaultMonth={range?.from ?? toDate(today)}
            onSelect={(r) => {
              setFrom(r?.from ? fromDate(r.from) : '');
              setTo(r?.to ? fromDate(r.to) : '');
            }}
            disabled={(d) => fromDate(d) < earliest || weekday(fromDate(d)) === 0}
            weekStartsOn={1}
            className="rounded-md border"
          />

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="leave-from">{t('from')}</Label>
                <Input
                  id="leave-from"
                  type="date"
                  min={earliest}
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="leave-to">{t('to')}</Label>
                <Input
                  id="leave-to"
                  type="date"
                  min={from || earliest}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>{t('type')}</Label>
              <Select value={leaveType} onValueChange={(v) => setLeaveType(v as LeaveType)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEAVE_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {t(`types.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="leave-reason">{t('reason')}</Label>
              <Textarea
                id="leave-reason"
                rows={3}
                maxLength={1000}
                placeholder={t('reasonPlaceholder')}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>

            <p className="rounded-md bg-muted/60 px-3 py-2 text-sm">
              {from
                ? count > 0
                  ? t('count', { count })
                  : t('noWorkingDays')
                : t('pickDates')}
            </p>

            <p
              className={cn(
                'rounded-md px-3 py-2 text-xs',
                exceeds
                  ? 'bg-destructive/10 text-destructive'
                  : 'bg-sky-500/10 text-sky-800 dark:text-sky-200',
              )}
            >
              {!paid
                ? tb('unpaidFree')
                : exceeds
                  ? tb('dialogExceeds', { count: Math.max(0, allowed ?? 0), month: monthLabel })
                  : allowed != null
                    ? tb('dialogAvailable', { count: Math.max(0, allowed), month: monthLabel })
                    : tb('otherYear')}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button disabled={invalid || apply.isPending} onClick={() => void submit()}>
            {t('submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
