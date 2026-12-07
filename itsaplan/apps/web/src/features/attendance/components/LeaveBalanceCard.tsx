'use client';

import { useTranslations } from 'next-intl';
import { Wallet } from 'lucide-react';
import type { LeaveBalance } from '@/lib/api/endpoints/attendance';
import { cn } from '@/lib/utils';

// The paid leave a person can still take (leave-balance.patch): 2 days earned each
// month, unused days carried over, everything lapsing on 31 December. The big
// number is what can be taken now; the row below explains where it comes from.
export default function LeaveBalanceCard({
  balance,
  compact = false,
}: {
  balance: LeaveBalance;
  compact?: boolean;
}) {
  const t = useTranslations('attendance.balance');
  const stats: { key: string; label: string; value: string }[] = [
    { key: 'earned', label: t('earned'), value: String(balance.earned) },
    ...(balance.adjustment
      ? [
          {
            key: 'adjustment',
            label: t('adjustment'),
            value: `${balance.adjustment > 0 ? '+' : ''}${balance.adjustment}`,
          },
        ]
      : []),
    { key: 'taken', label: t('taken'), value: String(balance.taken) },
    { key: 'booked', label: t('booked'), value: String(balance.booked) },
    { key: 'left', label: t('leftForYear', { year: balance.year }), value: String(balance.leftForYear) },
  ];

  return (
    <div
      className={cn(
        'flex flex-col gap-4 rounded-xl border bg-card sm:flex-row sm:items-center sm:justify-between',
        compact ? 'p-3' : 'p-5',
      )}
    >
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300">
          <Wallet className="size-5" />
        </div>
        <div>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t('title')}</p>
          <p
            className={cn(
              'text-lg font-semibold',
              balance.available < 0 && 'text-destructive',
            )}
          >
            {t('availableValue', { count: balance.available })}
            <span className="ml-1.5 text-sm font-normal text-muted-foreground">{t('available')}</span>
          </p>
          {!compact && (
            <p className="text-xs text-muted-foreground">
              {balance.available < 0
                ? t('overdrawn')
                : t('rule', { perMonth: balance.perMonth, year: balance.year })}
            </p>
          )}
        </div>
      </div>

      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {stats.map((s) => (
          <div key={s.key} className="flex flex-col">
            <dt className="text-[11px] text-muted-foreground">{s.label}</dt>
            <dd className="font-medium tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
