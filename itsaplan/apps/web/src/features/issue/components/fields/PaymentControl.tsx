'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { paymentState } from '@/utils/filters';
import { formatShortDate } from '@/utils/dates';
import { useSetIssuePaid } from '@/services/issues.service';
import PaymentBadge from '../shared/PaymentBadge';

// The Paid button of a "Project" card (Zescorp, payments-timesheet-viewers.patch).
// Unpaid cards read as pending, or overdue once the due date has passed.
export default function PaymentControl({
  projectKey,
  issue,
  readOnly,
  compact = true,
}: {
  projectKey: string | null;
  issue: { id: number; paidAt?: string | null; dueDate: string | null };
  readOnly?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations('issue.payment');
  const setPaid = useSetIssuePaid(projectKey);
  const state = paymentState(issue);
  const paid = state === 'paid';

  function toggle() {
    if (paid && !window.confirm(t('unpaidConfirm'))) return;
    setPaid
      .mutateAsync({ id: issue.id, paid: !paid })
      .then(() => toast.success(paid ? t('markedUnpaid') : t('markedPaid')))
      .catch(() => {});
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <PaymentBadge state={state} />
      {paid && issue.paidAt && (
        <span className="text-xs text-muted-foreground">
          {t('paidOn', { date: formatShortDate(issue.paidAt) })}
        </span>
      )}
      {!readOnly && (
        <Button
          variant={paid ? 'ghost' : 'outline'}
          size="sm"
          className={compact ? 'h-6 px-2 text-xs' : undefined}
          disabled={setPaid.isPending}
          onClick={toggle}
        >
          {paid ? t('markUnpaid') : t('markPaid')}
        </Button>
      )}
    </div>
  );
}
