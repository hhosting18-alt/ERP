'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { LeaveBalance } from '@/lib/api/endpoints/attendance';
import { useSetLeaveBalance } from '@/services/attendance.service';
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

// An owner, HR or the admin sets how many paid leave days a person has available now
// (leave-balance.patch). The API keeps the difference as a correction for the year,
// so later months keep adding 2 days on top of it.
export default function LeaveBalanceDialog({
  person,
  balance,
  onClose,
}: {
  person: { userId: string; name: string } | null;
  balance: LeaveBalance | null;
  onClose: () => void;
}) {
  const t = useTranslations('attendance.balance');
  const save = useSetLeaveBalance();
  const [available, setAvailable] = useState('');
  const [note, setNote] = useState('');
  const open = person != null && balance != null;

  useEffect(() => {
    if (!open || !balance) return;
    setAvailable(String(balance.available));
    setNote(balance.adjustmentNote ?? '');
  }, [open, balance]);

  const value = Number(available);
  const valid = available.trim() !== '' && Number.isInteger(value) && value >= -366 && value <= 732;
  const nextAdjustment = balance && valid ? balance.adjustment + (value - balance.available) : null;

  async function submit() {
    if (!person || !balance || !valid) return;
    try {
      await save.mutateAsync({
        userId: person.userId,
        year: balance.year,
        available: value,
        note: note.trim() || undefined,
      });
      toast.success(t('saved'));
      onClose();
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('editTitle', { name: person?.name ?? '' })}</DialogTitle>
          <DialogDescription>
            {t('editHint', { name: person?.name ?? '', year: balance?.year ?? '' })}
          </DialogDescription>
        </DialogHeader>

        {balance && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center text-sm">
              {(
                [
                  ['earned', balance.earned],
                  ['taken', balance.taken],
                  ['booked', balance.booked],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-muted/50 p-2">
                  <div className="font-semibold tabular-nums">{v}</div>
                  <div className="text-[11px] text-muted-foreground">{t(k)}</div>
                </div>
              ))}
            </div>

            <div className="space-y-1">
              <Label htmlFor="leave-balance-available">{t('setAvailable')}</Label>
              <Input
                id="leave-balance-available"
                type="number"
                step={1}
                min={-366}
                max={732}
                value={available}
                onChange={(e) => setAvailable(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {nextAdjustment == null
                  ? t('badNumber')
                  : t('adjustmentPreview', {
                      value: `${nextAdjustment > 0 ? '+' : ''}${nextAdjustment}`,
                      year: balance.year,
                    })}
              </p>
            </div>

            <div className="space-y-1">
              <Label htmlFor="leave-balance-note">{t('note')}</Label>
              <Input
                id="leave-balance-note"
                maxLength={300}
                placeholder={t('notePlaceholder')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button disabled={!valid || save.isPending} onClick={() => void submit()}>
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
