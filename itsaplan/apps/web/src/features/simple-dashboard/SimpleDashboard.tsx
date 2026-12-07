'use client';

import { useContext, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { ChevronDown, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import type {
  SimpleDashboardItem,
  SimpleDashboardWorkspace,
  SimpleItemPatch,
  SimpleScope,
} from '@/lib/api/endpoints/simpleDashboard';
import { cn } from '@/lib/utils';
import { issuePath, projectPath } from '@/utils/paths';
import { ShellCtx } from '@/context/shellContext';
import {
  useDashboardPreferenceQuery,
  useSetDashboardPreference,
  useSimpleDashboardQuery,
  useUpdateSimpleItem,
} from '@/services/simpleDashboard.service';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ProjectCard from './ProjectCard';
import ProjectDetailSheet from './ProjectDetailSheet';
import ProgressBar from './ProgressBar';
import { AvatarStack } from './PeopleSelect';
import {
  BOARD_COLUMNS,
  boardColumnOf,
  dayToDate,
  isOverdue,
  priorityStyle,
  type BoardColumn,
} from './meta';

// The Simple Dashboard (Zescorp): the company's projects — work items of the
// "Project" type such as Assist Tech or Paakashaala — on a board by state or in a
// table. Shown as a dashboard widget. It opens on the team that owns the project
// it is in; the instance admin, HR, team owners and anyone in workspaces of two or
// more teams can switch to all teams, where workspaces they are not a member of show
// read-only. The server decides who may (canSeeAllTeams).
export default function SimpleDashboard({ projectKey }: { projectKey?: string; embedded?: boolean }) {
  const t = useTranslations('dashboards.simple');
  const router = useRouter();
  const pref = useDashboardPreferenceQuery(projectKey ?? null);
  const setPref = useSetDashboardPreference(projectKey ?? null);
  const [pickedScope, setPickedScope] = useState<SimpleScope | null>(null);
  const scope: SimpleScope = pickedScope ?? pref.data?.simpleDashboardScope ?? 'team';
  const { data, isLoading, isError } = useSimpleDashboardQuery(
    pref.isLoading ? undefined : projectKey,
    scope,
  );
  const update = useUpdateSimpleItem();
  const shell = useContext(ShellCtx);
  const [layout, setLayout] = useState<'board' | 'table'>('board');
  const [workspaceId, setWorkspaceId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [dropOn, setDropOn] = useState<BoardColumn | null>(null);

  const changeScope = (next: SimpleScope) => {
    if (next === scope) return;
    setPickedScope(next);
    setWorkspaceId(null);
    setPref.mutate({ simpleDashboardScope: next });
  };

  if (pref.isLoading || isLoading) {
    return (
      <div className="grid grid-cols-4 gap-3">
        {BOARD_COLUMNS.map((c) => (
          <Skeleton key={c.key} className="h-48 w-full" />
        ))}
      </div>
    );
  }
  if (isError || !data) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{t('loadFailed')}</p>;
  }

  const byId = new Map(data.workspaces.map((w) => [w.id, w]));
  const save = (issueId: number, patch: SimpleItemPatch) =>
    update.mutate(
      { issueId, patch },
      { onError: (err) => toast.error(err instanceof Error ? err.message : t('saveFailed')) },
    );
  // Moving to a board column picks the first state of that kind in the item's own
  // workspace (its column order), e.g. "To-Do" for the To-Do column.
  const moveTo = (item: SimpleDashboardItem, column: BoardColumn) => {
    const ws = byId.get(item.workspaceId);
    const states = BOARD_COLUMNS.find((c) => c.key === column)!.states;
    const target = ws?.columns.find((c) => states.includes(c.stateType));
    if (ws?.canEdit && target && target.id !== item.columnId)
      save(item.id, { columnId: target.id });
  };

  const q = query.trim().toLowerCase();
  const visible = data.items.filter(
    (i) =>
      (workspaceId == null || i.workspaceId === workspaceId) &&
      (q === '' ||
        i.title.toLowerCase().includes(q) ||
        `${i.workspaceKey}-${i.sequenceNumber}`.toLowerCase().includes(q)),
  );
  const openItem = data.items.find((i) => i.id === openId) ?? null;
  const creatable = data.workspaces.filter((w) => w.canCreate && w.projectTypeId != null);
  // A new project starts in the workspace's Pitch state; the dialog's status picker
  // can change that before it is created. In the workspace this dashboard is open
  // in, the dialog opens in place; for another workspace, its project page opens
  // the dialog from ?new=issue (see Shell).
  const newProject = (ws: SimpleDashboardWorkspace) => {
    if (ws.projectTypeId == null) return;
    const columnId = ws.columns.find((c) => c.stateType === 'pitch')?.id;
    if (shell?.project?.project.key === ws.key) {
      shell.onAddIssue({ typeId: ws.projectTypeId, ...(columnId != null && { columnId }) });
      return;
    }
    const params = new URLSearchParams({ new: 'issue', type: String(ws.projectTypeId) });
    if (columnId != null) params.set('column', String(columnId));
    router.push(`${projectPath(ws.key)}?${params}`);
  };
  const countIn = (id: number | null) =>
    data.items.filter((i) => id == null || i.workspaceId === id).length;
  const withItems = data.workspaces.filter((w) => w.projectTypeId != null);

  return (
    // Natural height: the dashboard grid sizes the widget to this, so only the page
    // scrolls (see AUTO_HEIGHT_TYPES).
    <div className="flex flex-col gap-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        {data.canSeeAllTeams && (
          <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label={t('scope.label')}>
            {(['team', 'all'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={data.scope === s}
                onClick={() => changeScope(s)}
                className={cn(
                  'rounded-md px-3 py-1 text-sm',
                  data.scope === s
                    ? 'bg-background font-medium text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {s === 'team' ? t('scope.team', { team: data.teamName }) : t('scope.all')}
              </button>
            ))}
          </div>
        )}
        {creatable.length === 1 && (
          <Button size="sm" onClick={() => newProject(creatable[0])}>
            <Plus /> {t('newProject')}
          </Button>
        )}
        {creatable.length > 1 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <Plus /> {t('newProject')} <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {creatable.map((ws) => (
                <DropdownMenuItem key={ws.id} onSelect={() => newProject(ws)}>
                  {t('newProjectIn', { workspace: ws.name })}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <div className="flex rounded-lg bg-muted p-0.5">
          {(['board', 'table'] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLayout(l)}
              className={cn(
                'rounded-md px-3 py-1 text-sm',
                layout === l
                  ? 'bg-background font-medium text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(l)}
            </button>
          ))}
        </div>

        {withItems.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {[{ id: null as number | null, name: t('allWorkspaces') }, ...withItems].map((ws) => (
              <button
                key={ws.id ?? 'all'}
                type="button"
                onClick={() => setWorkspaceId(ws.id)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs',
                  workspaceId === ws.id
                    ? 'border-foreground/20 bg-secondary font-medium text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {ws.name} · {countIn(ws.id)}
              </button>
            ))}
          </div>
        )}

        <label className="ml-auto flex h-8 w-56 items-center gap-2 rounded-md border px-2.5 text-sm text-muted-foreground">
          <Search className="size-3.5 shrink-0" />
          <input
            aria-label={t('search')}
            placeholder={t('search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none"
          />
        </label>
      </div>

      {data.items.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {withItems.length === 0 ? t('noProjectType') : t('empty')}
        </p>
      ) : visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t('noMatches')}</p>
      ) : layout === 'board' ? (
        // Columns follow the widget's own width, not the window's, so a tablet
        // (e.g. Galaxy Tab S9, ~1200px wide) gets all four columns side by side.
        <div className="@container/board">
        <div className="grid grid-cols-1 items-start gap-3 @xl/board:grid-cols-2 @4xl/board:grid-cols-4">
          {BOARD_COLUMNS.map((column) => {
            const cards = visible.filter((i) => boardColumnOf(i.stateType) === column.key);
            return (
              <section
                key={column.key}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('text/x-simple-item')) {
                    e.preventDefault();
                    setDropOn(column.key);
                  }
                }}
                onDragLeave={() => setDropOn((c) => (c === column.key ? null : c))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropOn(null);
                  const id = Number(e.dataTransfer.getData('text/x-simple-item'));
                  const item = data.items.find((i) => i.id === id);
                  if (item) moveTo(item, column.key);
                }}
                className={cn(
                  'flex min-w-0 flex-col gap-2.5 rounded-xl p-1.5 transition-colors',
                  dropOn === column.key && 'bg-accent/60',
                )}
              >
                <header className="flex items-center gap-2 px-1.5 pt-1">
                  <span className="size-2 rounded-full" style={{ background: column.color }} />
                  <h3 className="text-sm font-semibold">{t(`column.${column.key}`)}</h3>
                  <span className="rounded-full bg-secondary px-2 text-[11px] font-medium">
                    {cards.length}
                  </span>
                </header>
                {cards.map((item) => {
                  const ws = byId.get(item.workspaceId);
                  if (!ws) return null;
                  return (
                    <ProjectCard
                      key={item.id}
                      item={item}
                      workspace={ws}
                      onOpen={() => setOpenId(item.id)}
                      onMove={(columnId) => save(item.id, { columnId })}
                    />
                  );
                })}
              </section>
            );
          })}
        </div>
        </div>
      ) : (
        <ProjectTable items={visible} workspaces={byId} onOpen={setOpenId} />
      )}

      <ProjectDetailSheet
        item={openItem}
        workspace={openItem ? (byId.get(openItem.workspaceId) ?? null) : null}
        onClose={() => setOpenId(null)}
        onSave={save}
      />
    </div>
  );
}

function ProjectTable({
  items,
  workspaces,
  onOpen,
}: {
  items: SimpleDashboardItem[];
  workspaces: Map<number, SimpleDashboardWorkspace>;
  onOpen: (id: number) => void;
}) {
  const t = useTranslations('dashboards.simple');
  const format = useFormatter();
  const day = (value: string | null) =>
    value ? format.dateTime(dayToDate(value), { day: 'numeric', month: 'short' }) : '—';

  return (
    // Scrolls sideways only, when the columns do not fit; never up and down.
    <div className="overflow-x-auto rounded-xl bg-card">
      <table className="w-full min-w-[960px] text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-3 py-2 font-medium">{t('fields.name')}</th>
            <th className="px-3 py-2 font-medium">{t('fields.key')}</th>
            <th className="px-3 py-2 font-medium">{t('fields.workspace')}</th>
            <th className="px-3 py-2 font-medium">{t('fields.state')}</th>
            <th className="px-3 py-2 font-medium">{t('fields.priority')}</th>
            <th className="px-3 py-2 font-medium">{t('fields.assignedBy')}</th>
            <th className="px-3 py-2 font-medium">{t('fields.working')}</th>
            <th className="px-3 py-2 font-medium">{t('fields.startDate')}</th>
            <th className="px-3 py-2 font-medium">{t('fields.dueDate')}</th>
            <th className="px-3 py-2 font-medium">{t('fields.progress')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {items.map((i) => {
            const ws = workspaces.get(i.workspaceId);
            const people = ws?.members ?? [];
            return (
              <tr
                key={i.id}
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('a,button')) onOpen(i.id);
                }}
                className="cursor-pointer hover:bg-accent/40"
              >
                <td className="px-3 py-2.5 font-medium">
                  {ws?.isMember ? (
                    <Link
                      href={issuePath(i.workspaceKey, i.sequenceNumber)}
                      className="hover:underline"
                    >
                      {i.title}
                    </Link>
                  ) : (
                    i.title
                  )}
                </td>
                <td className="px-3 py-2.5 font-mono text-xs">
                  {i.workspaceKey}-{i.sequenceNumber}
                </td>
                <td className="px-3 py-2.5">{ws?.name}</td>
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: i.stateColor }} />
                    {i.stateName}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  {i.priority ? (
                    <span
                      className="rounded px-1.5 py-0.5 text-xs"
                      style={priorityStyle(i.priority)}
                    >
                      {t(`priority.${i.priority as 'low'}`)}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <AvatarStack people={people} ids={i.assignerUserIds} />
                </td>
                <td className="px-3 py-2.5">
                  <AvatarStack people={people} ids={i.workerUserIds} />
                </td>
                <td className="px-3 py-2.5">{day(i.startDate)}</td>
                <td
                  className={cn(
                    'px-3 py-2.5',
                    isOverdue(i.dueDate, i.stateType) && 'text-destructive',
                  )}
                >
                  {day(i.dueDate)}
                </td>
                <td className="w-40 px-3 py-2.5">
                  <ProgressBar value={i.progress} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
