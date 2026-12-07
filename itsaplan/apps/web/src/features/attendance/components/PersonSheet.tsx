'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Pencil, Wallet } from 'lucide-react';
import type { OverviewMember } from '@/lib/api/endpoints/attendance';
import { cn } from '@/lib/utils';
import { usePersonDetailQuery } from '@/services/attendance.service';
import ListSkeleton from '@/components/common/skeleton/ListSkeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { STATUS_STYLE, formatDay } from '../dates';
import DayEditDialog from './DayEditDialog';
import LeaveBalanceCard from './LeaveBalanceCard';
import LeaveBalanceDialog from './LeaveBalanceDialog';

// One person's days in the chosen period, newest first, for an owner, HR or the
// admin. Whoever may change this person's attendance (hr-role-attendance.patch) can
// edit any day: one in the list, or any other date picked at the top.
export default function PersonSheet({
  member,
  from,
  to,
  today,
  onClose,
}: {
  member: OverviewMember | null;
  from: string;
  to: string;
  today: string;
  onClose: () => void;
}) {
  const t = useTranslations('attendance');
  const format = useFormatter();
  const detail = usePersonDetailQuery(member?.userId ?? null, from, to);
  const [editing, setEditing] = useState<string | null>(null);
  const [otherDay, setOtherDay] = useState('');
  const [editingBalance, setEditingBalance] = useState(false);
  const canEdit = detail.data?.canEdit ?? member?.canEdit ?? false;

  const s = detail.data?.summary;
  return (
    <Sheet open={member != null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{member?.name}</SheetTitle>
          <SheetDescription>
            {member?.email}
            {member?.teams.length ? ` · ${member.teams.join(', ')}` : ''}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-6">
          {s && (
            <div className="grid grid-cols-4 gap-2 text-center">
              {(
                [
                  ['present', s.present],
                  ['absent', s.absent],
                  ['leave', s.leave],
                  ['off', s.holidays],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-muted/50 p-2">
                  <div className="text-lg font-semibold">{v}</div>
                  <div className="text-[11px] text-muted-foreground">{t(`team.columns.${k}`)}</div>
                </div>
              ))}
            </div>
          )}

          {detail.data?.balance && (
            <div className="space-y-2">
              <LeaveBalanceCard balance={detail.data.balance} compact />
              {canEdit && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8"
                  onClick={() => setEditingBalance(true)}
                >
                  <Wallet />
                  {t('balance.edit')}
                </Button>
              )}
            </div>
          )}

          {canEdit && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2.5">
              <span className="text-xs text-muted-foreground">{t('edit.otherDay')}</span>
              <Input
                type="date"
                className="h-8 w-40"
                aria-label={t('edit.otherDay')}
                value={otherDay}
                onChange={(e) => setOtherDay(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                className="h-8"
                disabled={!otherDay}
                onClick={() => setEditing(otherDay)}
              >
                <Pencil />
                {t('edit.open')}
              </Button>
            </div>
          )}

          {!detail.data ? (
            <ListSkeleton rows={8} rowClassName="h-10" />
          ) : (
            <ul className="divide-y rounded-lg border">
              {[...detail.data.days].reverse().map((d) => (
                <li key={d.day} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className={cn('size-2.5 shrink-0 rounded-full', STATUS_STYLE[d.status].dot)} />
                  <span className="w-28 shrink-0">
                    {formatDay(format, d.day, { weekday: 'short', day: 'numeric', month: 'short' })}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {t(`status.${d.status}`)}
                    {d.status === 'leave' && d.leaveType ? ` · ${t(`leave.types.${d.leaveType}`)}` : ''}
                    {d.status === 'holiday' && d.holiday ? ` · ${d.holiday}` : ''}
                    {d.checkInTime ? ` · ${d.checkInTime}${d.checkOutTime ? `–${d.checkOutTime}` : ''}` : ''}
                    {d.source === 'manager' ? ` · ${t('team.byManager')}` : ''}
                    {d.note ? ` · ${d.note}` : ''}
                  </span>
                  {canEdit && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7"
                      aria-label={t('edit.open')}
                      onClick={() => setEditing(d.day)}
                    >
                      <Pencil />
                      {t('edit.open')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <DayEditDialog
          person={member && editing ? { userId: member.userId, name: member.name } : null}
          day={editing}
          today={detail.data?.today ?? today}
          onClose={() => setEditing(null)}
        />
        <LeaveBalanceDialog
          person={member && editingBalance ? { userId: member.userId, name: member.name } : null}
          balance={editingBalance ? (detail.data?.balance ?? null) : null}
          onClose={() => setEditingBalance(false)}
        />
      </SheetContent>
    </Sheet>
  );
}
