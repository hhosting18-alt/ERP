import { useTranslations } from 'next-intl';
import { BadgeCheck, CircleAlert, Clock } from 'lucide-react';
import type { PaymentState } from '@/utils/filters';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const STYLE: Record<PaymentState, string> = {
  paid: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  overdue: 'border-destructive/40 text-destructive',
  pending: 'border-warning/40 text-warning',
};

const ICON = { paid: BadgeCheck, overdue: CircleAlert, pending: Clock };

// A "Project" card's payment as a small pill (Zescorp, payments-timesheet-viewers.patch).
export default function PaymentBadge({
  state,
  className,
}: {
  state: PaymentState;
  className?: string;
}) {
  const t = useTranslations('filters.payment');
  const Icon = ICON[state];
  return (
    <Badge
      variant="outline"
      className={cn('rounded-full px-1.5 py-0.5 text-[10px]', STYLE[state], className)}
    >
      <Icon className="size-2.5" />
      {t(state)}
    </Badge>
  );
}

// Only work items of a type named "Project" carry a payment.
export function isProjectTypeName(name: string | null | undefined): boolean {
  return (name ?? '').trim().toLowerCase() === 'project';
}
