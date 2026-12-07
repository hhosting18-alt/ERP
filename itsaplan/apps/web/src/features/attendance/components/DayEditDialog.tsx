'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { LEAVE_TYPES, type DayEdit, type LeaveType } from '@/lib/api/endpoints/attendance';
import { cn } from '@/lib/utils';
import { usePersonDetailQuery, useSetDay } from '@/services/attendance.service';
import { Button } from '@/components/ui/button';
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
import { STATUS_STYLE, formatDay, weekday } from '../dates';

const CHOICES: DayEdit[] = ['present', 'absent', 'leave', 'auto'];

// Change any day of one person (Zescorp, hr-role-attendance.patch): an owner, HR or
// the admin sets it to present with the in and out times, absent, a day of leave, or
// back to automatic. Times are India time. A day ahead can be leave or absent but not
// present. It reads the day itself, so it works for any date, not just the period
// on screen.
export default function DayEditDialog({
  person,
  day,
  today,
  onClose,
}: {
  person: { userId: string; name: string } | null;
  day: string | null;
  today: string;
  onClose: () => void;
}) {
  const t = useTranslations('attendance');
  const format = useFormatter();
  const open = person != null && day != null;
  const current = usePersonDetailQuery(open ? person.userId : null, day ?? '', day ?? '');
  const info = current.data?.days[0];
  const setDay = useSetDay();

  const [status, setStatus] = useState<DayEdit>('present');
  const [checkIn, setCheckIn] = useState('09:30');
  const [checkOut, setCheckOut] = useState('');
  const [leaveType, setLeaveType] = useState<LeaveType>('casual');
  const [note, setNote] = useState('');

  // Start from what the day is now, once it has loaded.
  useEffect(() => {
    if (!open || !info) return;
    setStatus(
      info.status === 'present'
        ? 'present'
        : info.status === 'leave'
          ? 'leave'
          : day! > today
            ? 'leave'
            : info.status === 'absent'
              ? 'absent'
              : 'present',
    );
    setCheckIn(info.checkInTime ?? '09:30');
    setCheckOut(info.checkOutTime ?? '');
    setLeaveType(info.leaveType ?? 'casual');
    setNote(info.note ?? '');
  }, [open, info, day, today]);

  if (!person || !day) return null;

  const ahead = day > today;
  const offDay = weekday(day) === 0 || !!info?.holiday;
  const disabled = (c: DayEdit) => (c === 'present' && ahead) || (c === 'leave' && offDay);
  const badTimes = status === 'present' && !!checkOut && checkOut <= checkIn;

  async function save() {
    if (!person || !day) return;
    try {
      await setDay.mutateAsync({
        userId: person.userId,
        day,
        status,
        ...(status === 'present' ? { checkIn, checkOut: checkOut || null } : {}),
        ...(status === 'leave' ? { leaveType } : {}),
        note: note.trim() || undefined,
      });
      toast.success(t('edit.saved'));
      onClose();
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('edit.title', { name: person.name })}</DialogTitle>
          <DialogDescription>
            {formatDay(format, day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            {info && (
              <span className="ml-2 inline-flex items-center gap-1.5">
                <span className={cn('inline-block size-2 rounded-full', STATUS_STYLE[info.status].dot)} />
                {t('edit.now', { status: t(`status.${info.status}`) })}
                {info.holiday ? ` · ${info.holiday}` : ''}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {CHOICES.map((c) => (
              <button
                key={c}
                type="button"
                disabled={disabled(c)}
                aria-pressed={status === c}
                onClick={() => setStatus(c)}
                className={cn(
                  'rounded-md border px-2 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                  status === c ? 'border-foreground bg-accent font-medium' : 'hover:bg-accent/50',
                )}
              >
                {t(`edit.choices.${c}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t(`edit.hints.${status}`)}</p>
          {ahead && <p className="text-xs text-muted-foreground">{t('edit.aheadHint')}</p>}

          {status === 'present' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="att-in">{t('edit.checkIn')}</Label>
                <Input id="att-in" type="time" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="att-out">{t('edit.checkOut')}</Label>
                <Input id="att-out" type="time" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
              </div>
              {badTimes && <p className="col-span-2 text-xs text-destructive">{t('edit.badTimes')}</p>}
            </div>
          )}

          {status === 'leave' && (
            <div className="space-y-1.5">
              <Label>{t('leave.type')}</Label>
              <Select value={leaveType} onValueChange={(v) => setLeaveType(v as LeaveType)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEAVE_TYPES.map((lt) => (
                    <SelectItem key={lt} value={lt}>
                      {t(`leave.types.${lt}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {status !== 'auto' && (
            <div className="space-y-1.5">
              <Label htmlFor="att-note">{t('edit.note')}</Label>
              <Textarea
                id="att-note"
                rows={2}
                maxLength={300}
                placeholder={t('leave.reasonPlaceholder')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('leave.cancel')}
          </Button>
          <Button
            onClick={() => void save()}
            disabled={setDay.isPending || !info || disabled(status) || badTimes || (status === 'present' && !checkIn)}
          >
            {t('edit.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
