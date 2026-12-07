'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useTranslations } from 'next-intl';
import type { TimesheetEntryInput, TimesheetWeek } from '@/lib/api/endpoints/timesheet';
import { cn } from '@/lib/utils';
import Avatar from '@/components/common/Avatar';
import ListSkeleton from '@/components/common/skeleton/ListSkeleton';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { addDays, formatDay } from '@/features/attendance/dates';
import {
  useMyTimesheetQuery,
  usePersonTimesheetQuery,
  useSaveMyTimesheet,
  useTeamTimesheetQuery,
} from '@/services/timesheet.service';
import TimesheetGrid, { cellKey, fmtHours, parseHours } from './TimesheetGrid';
import TimesheetExport from './TimesheetExport';

type View = 'mine' | 'team';

// Timesheets (Zescorp, timesheet.patch): the week's hours per project, in a popup
// opened from the dashboard. Everyone fills in their own; team owners, HR and the
// admin also get a Team view of the people they cover (read-only), and an Export
// button that downloads everyone they cover to Excel.
export default function TimesheetDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('attendance.timesheet');
  const format = useFormatter();
  // Any day of the week shown; undefined is the current week.
  const [day, setDay] = useState<string | undefined>(undefined);
  const [view, setView] = useState<View>('mine');
  const [person, setPerson] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});

  const mine = useMyTimesheetQuery(day, open);
  const save = useSaveMyTimesheet(day);
  const canReview = mine.data?.canReview ?? false;
  // Owners, HR and the admin only (timesheet-export.patch); the API checks it again.
  const canExport = mine.data?.canExport ?? false;
  const team = useTeamTimesheetQuery(day, open && canReview && view === 'team' && !person);
  const theirs = usePersonTimesheetQuery(open && view === 'team' ? person : null, day);

  const dirtyEntries = useMemo(() => changes(mine.data, draft), [mine.data, draft]);
  const dirty = dirtyEntries.length > 0;
  const invalid = Object.values(draft).some((v) => parseHours(v) === null);

  // A fresh start each time the popup opens.
  useEffect(() => {
    if (open) {
      setDay(undefined);
      setView('mine');
      setPerson(null);
      setDraft({});
    }
  }, [open]);

  const week = (view === 'team' && person ? theirs.data : mine.data)?.week ?? team.data?.week;
  const today = mine.data?.today;
  const atCurrent = !!week && !!today && week.to >= today;

  function guard(): boolean {
    return !dirty || window.confirm(t('discardConfirm'));
  }

  function move(n: number) {
    if (!week || !guard()) return;
    setDraft({});
    setDay(addDays(week.from, 7 * n));
  }

  function close(next: boolean) {
    if (!next && !guard()) return;
    onOpenChange(next);
  }

  async function submit() {
    if (!dirty || invalid) return;
    try {
      await save.mutateAsync(dirtyEntries);
      setDraft({});
      toast.success(t('saved'));
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  const range = week
    ? `${formatDay(format, week.from, { day: 'numeric', month: 'short' })} – ${formatDay(format, week.to, { day: 'numeric', month: 'short', year: 'numeric' })}`
    : '';

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          {canReview && (
            <div className="inline-flex rounded-md border p-0.5">
              {(['mine', 'team'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    if (v === view || (v === 'team' && !guard())) return;
                    if (v === 'team') setDraft({});
                    setView(v);
                    setPerson(null);
                  }}
                  className={cn(
                    'rounded px-3 py-1 text-sm',
                    v === view ? 'bg-secondary font-medium' : 'text-muted-foreground',
                  )}
                >
                  {t(v === 'mine' ? 'mine' : 'team')}
                </button>
              ))}
            </div>
          )}
          {canExport && week && <TimesheetExport week={week} />}
          <div className="ms-auto flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={() => move(-1)}
              aria-label={t('previousWeek')}
            >
              <ChevronLeft />
            </Button>
            <span className="min-w-[190px] text-center text-sm font-medium">{range}</span>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={() => move(1)}
              disabled={atCurrent}
              aria-label={t('nextWeek')}
            >
              <ChevronRight />
            </Button>
            {!atCurrent && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (!guard()) return;
                  setDraft({});
                  setDay(undefined);
                }}
              >
                {t('thisWeek')}
              </Button>
            )}
          </div>
        </div>

        {view === 'mine' ? (
          !mine.data ? (
            <ListSkeleton rows={4} rowClassName="h-10" />
          ) : (
            <>
              <TimesheetGrid
                data={mine.data}
                draft={draft}
                onChange={(k, v) => setDraft((d) => ({ ...d, [k]: v }))}
              />
              {mine.data.rows.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="me-auto text-xs text-muted-foreground">
                    {t('hint', { days: daysBack(mine.data) })}
                  </p>
                  {dirty && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDraft({})}
                      disabled={save.isPending}
                    >
                      {t('discard')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => void submit()}
                    disabled={!dirty || invalid || save.isPending}
                  >
                    {save.isPending ? t('saving') : t('save')}
                  </Button>
                </div>
              )}
            </>
          )
        ) : person ? (
          <div className="space-y-3">
            <Button variant="ghost" size="sm" onClick={() => setPerson(null)}>
              <ArrowLeft />
              {t('backToTeam')}
            </Button>
            {theirs.data ? (
              <>
                <p className="text-sm font-medium">
                  {team.data?.people.find((p) => p.userId === person)?.name}
                </p>
                <TimesheetGrid data={theirs.data} />
              </>
            ) : (
              <ListSkeleton rows={4} rowClassName="h-10" />
            )}
          </div>
        ) : !team.data ? (
          <ListSkeleton rows={5} rowClassName="h-10" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-2 pr-3 text-left text-xs font-medium text-muted-foreground">
                    {t('person')}
                  </th>
                  {team.data.week.days.map((d) => (
                    <th
                      key={d}
                      className="w-[64px] px-1 py-2 text-center text-xs font-medium text-muted-foreground"
                    >
                      {formatDay(format, d, { weekday: 'short' })}
                    </th>
                  ))}
                  <th className="w-[72px] py-2 pl-2 text-right text-xs font-medium text-muted-foreground">
                    {t('total')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {team.data.people.map((p) => (
                  <tr
                    key={p.userId}
                    className="cursor-pointer border-b last:border-b-0 hover:bg-muted/40"
                    onClick={() => setPerson(p.userId)}
                  >
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2">
                        <Avatar
                          name={p.name || p.email}
                          image={p.image}
                          className="size-6 text-[10px]"
                        />
                        <span className="min-w-0">
                          <span className="block truncate">{p.name || p.email}</span>
                          {p.teams.length > 0 && (
                            <span className="block truncate text-[11px] text-muted-foreground">
                              {p.teams.join(', ')}
                            </span>
                          )}
                        </span>
                      </div>
                    </td>
                    {team.data!.week.days.map((d) => (
                      <td
                        key={d}
                        className="px-1 py-2 text-center text-muted-foreground tabular-nums"
                      >
                        {fmtHours(p.dayTotals[d] ?? 0) || '–'}
                      </td>
                    ))}
                    <td className="py-2 pl-2 text-right font-medium tabular-nums">
                      {fmtHours(p.weekTotal) || '0'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function daysBack(data: TimesheetWeek): number {
  const a = new Date(`${data.editableFrom}T00:00:00Z`).getTime();
  const b = new Date(`${data.today}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

// The cells whose typed value differs from what is saved.
function changes(
  data: TimesheetWeek | undefined,
  draft: Record<string, string>,
): TimesheetEntryInput[] {
  if (!data) return [];
  const out: TimesheetEntryInput[] = [];
  for (const r of data.rows)
    for (const d of data.week.days) {
      const k = cellKey(r.issueId, d);
      if (!(k in draft)) continue;
      const v = parseHours(draft[k]!);
      if (v === null) continue;
      const rounded = Math.round(v * 100) / 100;
      if (rounded !== (r.hours[d] ?? 0)) out.push({ issueId: r.issueId, day: d, hours: rounded });
    }
  return out;
}
