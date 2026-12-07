import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { ExternalLink, ListTree, MoreHorizontal } from 'lucide-react';
import type {
  SimpleDashboardItem,
  SimpleDashboardWorkspace,
} from '@/lib/api/endpoints/simpleDashboard';
import { cn } from '@/lib/utils';
import { issuePath, projectPath } from '@/utils/paths';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AvatarStack } from './PeopleSelect';
import ProgressBar from './ProgressBar';
import PaymentBadge from '@/features/issue/components/shared/PaymentBadge';
import { paymentState } from '@/utils/filters';
import { dayToDate, isOverdue, priorityStyle } from './meta';

// One project (a work item of the "Project" type) on the board: its workspace,
// state and priority, who handed it out and who works on it, dates and progress.
// Clicking the card opens its details.
export default function ProjectCard({
  item,
  workspace,
  onOpen,
  onMove,
}: {
  item: SimpleDashboardItem;
  workspace: SimpleDashboardWorkspace;
  onOpen: () => void;
  onMove: (columnId: number) => void;
}) {
  const t = useTranslations('dashboards.simple');
  const format = useFormatter();
  const overdue = isOverdue(item.dueDate, item.stateType);
  const day = (value: string | null) =>
    value ? format.dateTime(dayToDate(value), { day: 'numeric', month: 'short' }) : t('noDate');
  const itemKey = `${item.workspaceKey}-${item.sequenceNumber}`;

  return (
    <article
      draggable={workspace.canEdit}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/x-simple-item', String(item.id));
        e.dataTransfer.effectAllowed = 'move';
      }}
      // A click anywhere on the card that is not one of its own controls opens it.
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a,button,[role="menuitem"]')) onOpen();
      }}
      className={cn(
        'flex cursor-pointer flex-col gap-2.5 rounded-xl bg-card p-3.5 text-card-foreground shadow-sm transition-shadow hover:shadow-md',
        workspace.canEdit && 'active:cursor-grabbing',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 text-left text-sm leading-snug font-semibold hover:underline"
        >
          {item.title}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={t('cardActions')}
              className="-mt-0.5 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onSelect={onOpen}>{t('details')}</DropdownMenuItem>
            {workspace.isMember && (
              <DropdownMenuItem asChild>
                <Link href={issuePath(item.workspaceKey, item.sequenceNumber)}>
                  {t('openItem')}
                </Link>
              </DropdownMenuItem>
            )}
            {workspace.canEdit && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  {t('moveTo')}
                </DropdownMenuLabel>
                {workspace.columns
                  .filter((c) => c.id !== item.columnId)
                  .map((c) => (
                    <DropdownMenuItem key={c.id} onSelect={() => onMove(c.id)}>
                      <span className="size-2 rounded-full" style={{ background: c.color }} />
                      {c.name}
                    </DropdownMenuItem>
                  ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium">
          {workspace.name}
        </span>
        <span className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
          <span className="size-1.5 rounded-full" style={{ background: item.stateColor }} />
          {item.stateName}
        </span>
        {item.priority && (
          <span
            className="rounded px-1.5 py-0.5 text-[11px] font-medium"
            style={priorityStyle(item.priority)}
          >
            {t(`priority.${item.priority as 'low'}`)}
          </span>
        )}
        {overdue && (
          <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[11px] font-medium text-destructive">
            {t('overdue')}
          </span>
        )}
      </div>

      <dl className="grid grid-cols-[7.5rem_1fr] items-center gap-y-1.5 text-xs">
        <dt className="text-muted-foreground">{t('fields.key')}</dt>
        <dd className="font-mono">{itemKey}</dd>
        <dt className="text-muted-foreground">{t('fields.assignedBy')}</dt>
        <dd>
          {item.assignerUserIds.length > 0 ? (
            <AvatarStack people={workspace.members} ids={item.assignerUserIds} />
          ) : (
            <span className="text-muted-foreground">{t('noAssigners')}</span>
          )}
        </dd>
        <dt className="text-muted-foreground">{t('fields.working')}</dt>
        <dd>
          {item.workerUserIds.length > 0 ? (
            <AvatarStack people={workspace.members} ids={item.workerUserIds} />
          ) : (
            <span className="text-muted-foreground">{t('noWorkers')}</span>
          )}
        </dd>
        <dt className="text-muted-foreground">{t('fields.startDate')}</dt>
        <dd>{day(item.startDate)}</dd>
        <dt className="text-muted-foreground">{t('fields.dueDate')}</dt>
        <dd className={cn(overdue && 'text-destructive')}>{day(item.dueDate)}</dd>
        <dt className="text-muted-foreground">{t('fields.progress')}</dt>
        <dd>
          <ProgressBar value={item.progress} />
        </dd>
        <dt className="text-muted-foreground">{t('fields.payment')}</dt>
        <dd>
          <PaymentBadge state={paymentState(item)} />
        </dd>
      </dl>

      <div className="flex items-center justify-between border-t border-border/60 pt-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-3">
          {item.subtasksTotal > 0 && (
            <span className="flex items-center gap-1" title={t('subtasks')}>
              <ListTree className="size-3.5" />
              {item.subtasksDone}/{item.subtasksTotal}
            </span>
          )}
          <span>{format.relativeTime(new Date(item.updatedAt))}</span>
        </span>
        {workspace.isMember ? (
          <span className="flex items-center gap-0.5">
            <Link
              href={issuePath(item.workspaceKey, item.sequenceNumber)}
              title={t('openItem')}
              aria-label={t('openItem')}
              className="rounded p-1 hover:bg-accent hover:text-foreground"
            >
              <ExternalLink className="size-3.5" />
            </Link>
            <Link
              href={projectPath(item.workspaceKey)}
              title={t('openWorkspace', { name: workspace.name })}
              aria-label={t('openWorkspace', { name: workspace.name })}
              className="rounded px-1.5 py-1 font-mono text-[10px] hover:bg-accent hover:text-foreground"
            >
              {item.workspaceKey}
            </Link>
          </span>
        ) : (
          // Shown through the All teams view only: no pages of this workspace to open.
          <span
            title={t('notMember', { name: workspace.name })}
            className="px-1.5 py-1 font-mono text-[10px]"
          >
            {item.workspaceKey}
          </span>
        )}
      </div>
    </article>
  );
}
