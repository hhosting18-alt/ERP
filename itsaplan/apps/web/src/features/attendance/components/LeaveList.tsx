'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { Leave } from '@/lib/api/endpoints/attendance';
import { useCancelLeave } from '@/services/attendance.service';
import ConfirmDialog from '@/components/common/overlay/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDay } from '../dates';

// A list of leaves: your own on My attendance, everyone's on Team attendance (with
// the person's name). Cancel shows where the API allows it: your own before it
// starts, and any leave for an owner, the admin or HR.
export default function LeaveList({
  leaves,
  today,
  canManage,
  showPerson = false,
  emptyText,
}: {
  leaves: Leave[];
  today: string;
  canManage: boolean;
  showPerson?: boolean;
  emptyText: string;
}) {
  const t = useTranslations('attendance.leave');
  const format = useFormatter();
  const cancel = useCancelLeave();
  const [confirming, setConfirming] = useState<Leave | null>(null);
  const day = (d: string) => formatDay(format, d, { day: 'numeric', month: 'short', year: 'numeric' });

  if (leaves.length === 0)
    return <p className="rounded-lg bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;

  return (
    <>
      <ul className="divide-y rounded-lg border">
        {leaves.map((l) => {
          const cancellable = l.status === 'approved' && (canManage || l.startDate > today);
          return (
            <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <div className="min-w-0 flex-1">
                {showPerson && <p className="truncate text-sm font-medium">{l.userName ?? l.userEmail}</p>}
                <p className={showPerson ? 'text-xs text-muted-foreground' : 'text-sm font-medium'}>
                  {l.startDate === l.endDate ? day(l.startDate) : `${day(l.startDate)} – ${day(l.endDate)}`}
                  {' · '}
                  {t('count', { count: l.days })}
                </p>
                {l.reason && <p className="truncate text-xs text-muted-foreground">{l.reason}</p>}
              </div>
              <Badge variant="secondary" className="font-normal">
                {t(`types.${l.leaveType}`)}
              </Badge>
              {l.status === 'cancelled' ? (
                <Badge variant="outline" className="font-normal text-muted-foreground">
                  {t('cancelled')}
                </Badge>
              ) : (
                cancellable && (
                  <Button variant="ghost" size="sm" className="h-7" onClick={() => setConfirming(l)}>
                    {t('cancelLeave')}
                  </Button>
                )
              )}
            </li>
          );
        })}
      </ul>
      {confirming && (
        <ConfirmDialog
          title={t('cancelTitle')}
          confirmLabel={t('cancelLeave')}
          confirmDisabled={cancel.isPending}
          onConfirm={async () => {
            await cancel.mutateAsync(confirming.id);
            setConfirming(null);
            toast.success(t('cancelDone'));
          }}
          onClose={() => setConfirming(null)}
        >
          <p className="text-sm text-muted-foreground">
            {t('cancelHint', { from: day(confirming.startDate), to: day(confirming.endDate) })}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
