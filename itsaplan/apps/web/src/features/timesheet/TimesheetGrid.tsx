'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { Fragment } from 'react';
import type { TimesheetRow, TimesheetWeek } from '@/lib/api/endpoints/timesheet';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatDay, weekday } from '@/features/attendance/dates';

export const cellKey = (issueId: number, day: string) => `${issueId}|${day}`;

// "1.5", "1,5", "1:30" and "90m" all mean an hour and a half. Empty is 0.
export function parseHours(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return 0;
  const hm = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  if (hm) return Number(hm[1]) + Number(hm[2]) / 60;
  const m = /^(\d{1,4})\s*m$/.exec(s);
  if (m) return Number(m[1]) / 60;
  const n = Number(s.replace(',', '.').replace(/h$/, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function fmtHours(h: number): string {
  if (!h) return '';
  return String(Math.round(h * 100) / 100);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// One week: a row per project card, a column per day, totals on the right and at the
// bottom. With `draft` the cells are inputs; without it they are read-only.
export default function TimesheetGrid({
  data,
  draft,
  onChange,
}: {
  data: TimesheetWeek;
  draft?: Record<string, string>;
  onChange?: (key: string, value: string) => void;
}) {
  const t = useTranslations('attendance.timesheet');
  const format = useFormatter();
  const days = data.week.days;
  const holidays = new Map(data.holidays.map((h) => [h.day, h.name]));
  const canEditDay = (d: string) =>
    !!draft && data.editable && d <= data.today && d >= data.editableFrom;

  const valueOf = (issueId: number, d: string): number => {
    const k = cellKey(issueId, d);
    if (draft && k in draft) return parseHours(draft[k]!) ?? 0;
    return data.rows.find((r) => r.issueId === issueId)?.hours[d] ?? 0;
  };
  const rowTotal = (issueId: number) => round2(days.reduce((a, d) => a + valueOf(issueId, d), 0));
  const dayTotal = (d: string) => round2(data.rows.reduce((a, r) => a + valueOf(r.issueId, d), 0));
  const weekTotal = round2(days.reduce((a, d) => a + dayTotal(d), 0));
  // Rows arrive grouped by project. A project gets a heading with its own totals when
  // it holds more than the card itself; a lone card stays a single row.
  const groups: { id: number; rows: TimesheetRow[] }[] = [];
  for (const r of data.rows) {
    const last = groups[groups.length - 1];
    if (last && last.id === r.groupId) last.rows.push(r);
    else groups.push({ id: r.groupId, rows: [r] });
  }
  const groupDay = (rows: TimesheetRow[], d: string) =>
    round2(rows.reduce((a, r) => a + valueOf(r.issueId, d), 0));

  if (data.rows.length === 0)
    return (
      <div className="rounded-lg bg-muted/40 px-6 py-10 text-center">
        <p className="text-sm font-medium">{t('emptyTitle')}</p>
        <p className="mx-auto mt-1 max-w-[46ch] text-xs text-muted-foreground">{t('emptyHint')}</p>
      </div>
    );

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-sm">
        <thead>
          <tr className="border-b">
            <th className="py-2 pr-3 text-left text-xs font-medium text-muted-foreground">
              {t('project')}
            </th>
            {days.map((d) => {
              const off = weekday(d) === 0 || holidays.has(d);
              const head = (
                <th
                  key={d}
                  className={cn(
                    'w-[76px] px-1 py-2 text-center text-xs font-medium',
                    d === data.today ? 'text-foreground' : 'text-muted-foreground',
                    off && 'bg-muted/50',
                  )}
                >
                  <div>{formatDay(format, d, { weekday: 'short' })}</div>
                  <div className={cn('text-[11px]', d === data.today && 'font-semibold')}>
                    {formatDay(format, d, { day: 'numeric', month: 'short' })}
                  </div>
                </th>
              );
              const name = holidays.get(d);
              return name ? (
                <Tooltip key={d}>
                  <TooltipTrigger asChild>{head}</TooltipTrigger>
                  <TooltipContent>{name}</TooltipContent>
                </Tooltip>
              ) : (
                head
              );
            })}
            <th className="w-[72px] py-2 pl-2 text-right text-xs font-medium text-muted-foreground">
              {t('total')}
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const head = g.rows[0]!;
            const nested = !(g.rows.length === 1 && head.issueId === g.id);
            const renderRow = (r: TimesheetRow) => (
              <tr key={r.issueId} className="border-b last:border-b-0">
                <td className={cn('max-w-[260px] py-2 pr-3', nested && 'pl-5')}>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: r.stateColor || 'var(--muted-foreground)' }}
                      title={r.stateName}
                    />
                    <span className={cn('truncate', !nested && 'font-medium')}>
                      {nested && r.issueId === r.groupId ? t('projectItself') : r.title}
                    </span>
                  </div>
                  <div className="truncate pl-3.5 text-[11px] text-muted-foreground">
                    {nested ? r.identifier : `${r.identifier} · ${r.workspaceName}`}
                    {!r.isWorker ? ` · ${t('notWorker')}` : ''}
                  </div>
                </td>
                {days.map((d) => {
                  const k = cellKey(r.issueId, d);
                  const off = weekday(d) === 0 || holidays.has(d);
                  const editable = canEditDay(d) && (r.isWorker || (r.hours[d] ?? 0) > 0);
                  const bad = draft && k in draft && parseHours(draft[k]!) === null;
                  return (
                    <td key={d} className={cn('px-1 py-1.5 text-center', off && 'bg-muted/50')}>
                      {editable ? (
                        <Input
                          inputMode="decimal"
                          aria-label={`${r.title}, ${d}`}
                          className={cn(
                            'h-8 px-1 text-center tabular-nums',
                            bad && 'border-destructive text-destructive',
                          )}
                          value={k in draft! ? draft![k] : fmtHours(r.hours[d] ?? 0)}
                          onChange={(e) => onChange?.(k, e.target.value)}
                          placeholder="–"
                        />
                      ) : (
                        <span className="text-muted-foreground tabular-nums">
                          {fmtHours(valueOf(r.issueId, d)) || '–'}
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className="py-2 pl-2 text-right font-medium tabular-nums">
                  {fmtHours(rowTotal(r.issueId)) || '0'}
                </td>
              </tr>
            );
            if (!nested) return renderRow(head);
            return (
              <Fragment key={`g${g.id}`}>
                <tr className="border-b bg-muted/30">
                  <td className="max-w-[260px] py-2 pr-3">
                    <div className="truncate font-medium">{head.groupTitle}</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {head.groupIdentifier} · {head.workspaceName}
                    </div>
                  </td>
                  {days.map((d) => (
                    <td
                      key={d}
                      className="px-1 py-2 text-center text-xs text-muted-foreground tabular-nums"
                    >
                      {fmtHours(groupDay(g.rows, d)) || ''}
                    </td>
                  ))}
                  <td className="py-2 pl-2 text-right font-medium tabular-nums">
                    {fmtHours(round2(days.reduce((a, d) => a + groupDay(g.rows, d), 0))) || '0'}
                  </td>
                </tr>
                {g.rows.map(renderRow)}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2">
            <td className="py-2 pr-3 text-xs font-medium">{t('dayTotal')}</td>
            {days.map((d) => {
              const v = dayTotal(d);
              return (
                <td
                  key={d}
                  className={cn(
                    'px-1 py-2 text-center font-medium tabular-nums',
                    v > 24 && 'text-destructive',
                  )}
                >
                  {fmtHours(v) || '0'}
                </td>
              );
            })}
            <td className="py-2 pl-2 text-right text-base font-semibold tabular-nums">
              {fmtHours(weekTotal) || '0'}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
