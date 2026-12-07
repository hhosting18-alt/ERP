import { cn } from '@/lib/utils';

// A project's typed-in progress. Empty (null) shows as an unfilled bar with a dash.
export default function ProgressBar({
  value,
  className,
}: {
  value: number | null;
  className?: string;
}) {
  const pct = value ?? 0;
  return (
    <span className={cn('flex items-center gap-2', className)}>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <span
          className={cn('block h-full rounded-full', pct >= 100 ? 'bg-green-500' : 'bg-primary')}
          style={{ width: `${pct}%` }}
        />
      </span>
      <span className="w-9 text-right font-mono text-[11px] tabular-nums">
        {value == null ? '—' : `${value}%`}
      </span>
    </span>
  );
}
