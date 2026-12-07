'use client';

import { useDeferredValue, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { toast } from 'sonner';
import { downloadAttendanceExport, type OverviewMember } from '@/lib/api/endpoints/attendance';
import { cn } from '@/lib/utils';
import { useAttendanceOverviewQuery } from '@/services/attendance.service';
import ListSkeleton from '@/components/common/skeleton/ListSkeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  STATUS_STYLE,
  addDays,
  addMonths,
  formatDay,
  monthEnd,
  monthStart,
  weekStart,
} from '../dates';
import HolidaysPanel from './HolidaysPanel';
import LeaveList from './LeaveList';
import PersonSheet from './PersonSheet';

type Period = 'week' | 'month' | 'year' | 'custom';

function rangeOf(period: Period, anchor: string, custom: { from: string; to: string }) {
  if (period === 'week') return { from: weekStart(anchor), to: addDays(weekStart(anchor), 6) };
  if (period === 'month') return { from: monthStart(anchor), to: monthEnd(anchor) };
  if (period === 'year') return { from: `${anchor.slice(0, 4)}-01-01`, to: `${anchor.slice(0, 4)}-12-31` };
  return custom;
}

function shift(period: Period, anchor: string, dir: 1 | -1): string {
  if (period === 'week') return addDays(anchor, 7 * dir);
  if (period === 'month') return addMonths(anchor, dir);
  return `${Number(anchor.slice(0, 4)) + dir}${anchor.slice(4)}`;
}

// Everyone's attendance for an owner (their teams), the admin and HR (everyone):
// filter by week, month, year or any range and by team, search by name, open a
// person to see and correct their days, see the leaves in the period, keep the
// company holidays, and export it all to Excel.
export default function TeamAttendance({ today }: { today: string }) {
  const t = useTranslations('attendance.team');
  const tStatus = useTranslations('attendance.status');
  const format = useFormatter();
  const [period, setPeriod] = useState<Period>('month');
  const [anchor, setAnchor] = useState(today);
  const [custom, setCustom] = useState({ from: monthStart(today), to: today });
  const [teamId, setTeamId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [open, setOpen] = useState<OverviewMember | null>(null);
  const [exporting, setExporting] = useState(false);

  const { from, to } = rangeOf(period, anchor, custom);
  const validCustom = period !== 'custom' || (custom.from && custom.to && custom.from <= custom.to);
  const overview = useAttendanceOverviewQuery(
    { from, to, teamId, search: deferredSearch.trim() || undefined },
    !!validCustom,
  );
  const data = overview.data;
  const showStrip = !!data && data.dates.length <= 31;

  const label =
    period === 'week'
      ? `${formatDay(format, from, { day: 'numeric', month: 'short' })} – ${formatDay(format, to, { day: 'numeric', month: 'short', year: 'numeric' })}`
      : period === 'month'
        ? formatDay(format, from, { month: 'long', year: 'numeric' })
        : period === 'year'
          ? from.slice(0, 4)
          : null;

  async function exportExcel() {
    setExporting(true);
    try {
      await downloadAttendanceExport({ from, to, teamId });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('exportFailed'));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-muted p-0.5">
          {(['week', 'month', 'year', 'custom'] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
              className={cn(
                'rounded-md px-3 py-1 text-sm',
                period === p
                  ? 'bg-background font-medium text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`period.${p}`)}
            </button>
          ))}
        </div>

        {period === 'custom' ? (
          <div className="flex items-center gap-1">
            <Input
              type="date"
              className="h-8 w-40"
              aria-label={t('from')}
              value={custom.from}
              onChange={(e) => setCustom({ ...custom, from: e.target.value })}
            />
            <span className="text-muted-foreground">–</span>
            <Input
              type="date"
              className="h-8 w-40"
              aria-label={t('to')}
              value={custom.to}
              min={custom.from}
              onChange={(e) => setCustom({ ...custom, to: e.target.value })}
            />
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" className="size-8" aria-label={t('previous')} onClick={() => setAnchor(shift(period, anchor, -1))}>
              <ChevronLeft />
            </Button>
            <span className="min-w-32 text-center text-sm font-medium">{label}</span>
            <Button variant="ghost" size="icon" className="size-8" aria-label={t('next')} onClick={() => setAnchor(shift(period, anchor, 1))}>
              <ChevronRight />
            </Button>
            {anchor !== today && (
              <Button variant="outline" size="sm" className="h-7" onClick={() => setAnchor(today)}>
                {t('current')}
              </Button>
            )}
          </div>
        )}

        {data && data.teams.length > 1 && (
          <Select
            value={teamId == null ? 'all' : String(teamId)}
            onValueChange={(v) => setTeamId(v === 'all' ? null : Number(v))}
          >
            <SelectTrigger size="sm" className="h-8 w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('allTeams')}</SelectItem>
              {data.teams.map((team) => (
                <SelectItem key={team.id} value={String(team.id)}>
                  {team.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <label className="flex h-8 w-52 items-center gap-2 rounded-md border px-2.5 text-sm text-muted-foreground">
          <Search className="size-3.5 shrink-0" />
          <input
            aria-label={t('search')}
            placeholder={t('search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none"
          />
        </label>

        <Button size="sm" className="ml-auto h-8" disabled={exporting || !validCustom} onClick={() => void exportExcel()}>
          <Download />
          {exporting ? t('exporting') : t('export')}
        </Button>
      </div>

      {!validCustom && <p className="text-sm text-destructive">{t('badRange')}</p>}
      {overview.error && <p className="text-sm text-destructive">{overview.error.message}</p>}

      {/* Today at a glance */}
      {data && (
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['people', data.totals.people],
              ['presentToday', data.totals.presentToday],
              ['onLeaveToday', data.totals.onLeaveToday],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-xl border bg-card p-3">
              <div className="text-2xl font-semibold">{v}</div>
              <div className="text-xs text-muted-foreground">{t(`totals.${k}`)}</div>
            </div>
          ))}
        </div>
      )}

      {/* Members */}
      {!data ? (
        <ListSkeleton rows={6} rowClassName="h-12" />
      ) : data.members.length === 0 ? (
        <p className="rounded-lg bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">{t('nobody')}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-medium">{t('columns.member')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('columns.present')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('columns.absent')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('columns.leave')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('columns.off')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('columns.pct')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('columns.leaveLeft')}</th>
                {showStrip && <th className="px-3 py-2 font-medium">{t('columns.days')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {data.members.map((m) => (
                <tr key={m.userId} onClick={() => setOpen(m)} className="cursor-pointer hover:bg-accent/40">
                  <td className="px-3 py-2.5">
                    <div className="font-medium">{m.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {m.email}
                      {m.teams.length ? ` · ${m.teams.join(', ')}` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right">{m.summary.present}</td>
                  <td className={cn('px-3 py-2.5 text-right', m.summary.absent > 0 && 'text-destructive')}>
                    {m.summary.absent}
                  </td>
                  <td className="px-3 py-2.5 text-right">{m.summary.leave}</td>
                  <td className="px-3 py-2.5 text-right text-muted-foreground">{m.summary.holidays}</td>
                  <td className="px-3 py-2.5 text-right font-medium">
                    {m.summary.attendancePct == null ? '—' : `${m.summary.attendancePct}%`}
                  </td>
                  <td
                    className={cn(
                      'px-3 py-2.5 text-right tabular-nums',
                      m.balance.available < 0 && 'text-destructive',
                    )}
                    title={t('leaveLeftHint', { year: m.balance.year })}
                  >
                    {m.balance.available}
                  </td>
                  {showStrip && (
                    <td className="px-3 py-2.5">
                      <div className="flex gap-0.5">
                        {m.days.map((s, i) => (
                          <span
                            key={data.dates[i]}
                            title={`${data.dates[i]} · ${tStatus(s)}`}
                            className={cn('inline-block size-2.5 rounded-sm', STATUS_STYLE[s].dot)}
                          />
                        ))}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Leaves in the period */}
      {data && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">{t('leavesTitle')}</h3>
          <LeaveList leaves={data.leaves} today={data.today} canManage={data.canEdit} showPerson emptyText={t('noLeaves')} />
        </section>
      )}

      {/* Company holidays */}
      {data && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">{t('holidaysTitle')}</h3>
          <HolidaysPanel today={data.today} canEdit={data.canManageHolidays} />
        </section>
      )}

      <PersonSheet member={open} from={from} to={to} today={today} onClose={() => setOpen(null)} />
    </div>
  );
}
