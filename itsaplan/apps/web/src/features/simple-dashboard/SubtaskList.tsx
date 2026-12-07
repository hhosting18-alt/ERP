import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import type {
  SimpleDashboardItem,
  SimpleDashboardWorkspace,
  SimpleSubtask,
} from '@/lib/api/endpoints/simpleDashboard';
import { cn } from '@/lib/utils';
import { issuePath } from '@/utils/paths';
import {
  useSimpleSubtaskMutations,
  useSimpleSubtasksQuery,
} from '@/services/simpleDashboard.service';
import ConfirmDialog from '@/components/common/overlay/ConfirmDialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import PeopleSelect from './PeopleSelect';

type Columns = SimpleDashboardWorkspace['columns'];

// Where an open subtask goes: the first To-Do-type column, else the first column
// that is neither Pitch nor closed.
function openColumnId(columns: Columns): number | undefined {
  return (
    columns.find((c) => c.stateType === 'unstarted')?.id ??
    columns.find((c) => !['pitch', 'completed', 'canceled'].includes(c.stateType))?.id ??
    columns[0]?.id
  );
}

// The card's open subtasks, each with its state, who handed it out and who works on
// it, all editable in place; plus a field to add one. Every change is a regular
// issue write.
export default function SubtaskList({
  item,
  workspace,
}: {
  item: SimpleDashboardItem;
  workspace: SimpleDashboardWorkspace;
}) {
  const t = useTranslations('dashboards.simple');
  const { data: subtasks, isLoading } = useSimpleSubtasksQuery(item.id);
  const { create, update, remove } = useSimpleSubtaskMutations(item.id, workspace.key);
  const [draft, setDraft] = useState('');
  const [deleting, setDeleting] = useState<SimpleSubtask | null>(null);
  const readOnly = !workspace.canEdit;
  const doneColumnId = workspace.columns.find((c) => c.stateType === 'completed')?.id;
  const startColumnId = openColumnId(workspace.columns);

  function add() {
    const title = draft.trim();
    if (!title || startColumnId == null) return;
    create.mutate({ title, columnId: startColumnId }, { onSuccess: () => setDraft('') });
  }

  const list = subtasks ?? [];
  const done = list.filter((s) => s.stateType === 'completed').length;

  return (
    <div className="space-y-3 border-t pt-5">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-medium">{t('subtasks')}</h3>
        {list.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {t('subtasksDone', { done, total: list.length })}
          </span>
        )}
      </div>

      {isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : list.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('noSubtasks')}</p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-lg border">
          {list.map((s) => (
            <SubtaskRow
              key={s.id}
              subtask={s}
              workspace={workspace}
              readOnly={readOnly}
              doneColumnId={doneColumnId}
              startColumnId={startColumnId}
              onSave={(patch) => update.mutate({ id: s.id, patch })}
              onDelete={() => setDeleting(s)}
            />
          ))}
        </ul>
      )}

      {workspace.canCreate && (
        <div className="flex items-center gap-2">
          <Plus className="size-4 shrink-0 text-muted-foreground" />
          <Input
            value={draft}
            placeholder={t('addSubtask')}
            aria-label={t('addSubtask')}
            disabled={create.isPending}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add();
            }}
            onBlur={add}
            className="h-8"
          />
        </div>
      )}

      {deleting && (
        <ConfirmDialog
          title={t('deleteSubtaskTitle', { title: deleting.title })}
          confirmLabel={t('deleteSubtask')}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await remove.mutateAsync(deleting.id);
            setDeleting(null);
          }}
        >
          <p className="text-sm text-muted-foreground">{t('deleteSubtaskBody')}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function SubtaskRow({
  subtask,
  workspace,
  readOnly,
  doneColumnId,
  startColumnId,
  onSave,
  onDelete,
}: {
  subtask: SimpleSubtask;
  workspace: SimpleDashboardWorkspace;
  readOnly: boolean;
  doneColumnId: number | undefined;
  startColumnId: number | undefined;
  onSave: (patch: {
    title?: string;
    columnId?: number;
    assignedByUserId?: string | null;
    workerUserIds?: string[];
  }) => void;
  onDelete: () => void;
}) {
  const t = useTranslations('dashboards.simple');
  const [title, setTitle] = useState(subtask.title);
  const isDone = subtask.stateType === 'completed';
  const target = isDone ? startColumnId : doneColumnId;

  return (
    <li className="space-y-2 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <Checkbox
          checked={isDone}
          disabled={readOnly || target == null}
          aria-label={isDone ? t('markOpen') : t('markDone')}
          onCheckedChange={() => target != null && onSave({ columnId: target })}
        />
        <Input
          value={title}
          disabled={readOnly}
          aria-label={t('fields.name')}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            const next = title.trim();
            if (next && next !== subtask.title) onSave({ title: next });
            else setTitle(subtask.title);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className={cn(
            'h-7 flex-1 border-transparent bg-transparent px-1.5 shadow-none hover:border-input dark:bg-transparent',
            isDone && 'text-muted-foreground line-through',
          )}
        />
        <Select
          value={String(subtask.columnId)}
          disabled={readOnly}
          onValueChange={(v) => onSave({ columnId: Number(v) })}
        >
          <SelectTrigger size="sm" className="h-7 w-36 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {workspace.columns.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                <span className="size-2 rounded-full" style={{ background: c.color }} />
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {workspace.isMember && (
          <Link
            href={issuePath(workspace.key, subtask.sequenceNumber)}
            aria-label={t('openSubtask')}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ExternalLink className="size-3.5" />
          </Link>
        )}
        {!readOnly && (
          <button
            type="button"
            aria-label={t('deleteSubtask')}
            onClick={onDelete}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-6 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="text-muted-foreground">{t('fields.assignedBy')}</span>
          <PeopleSelect
            single
            compact
            people={workspace.members}
            value={subtask.assignedByUserId ? [subtask.assignedByUserId] : []}
            onChange={(ids) => onSave({ assignedByUserId: ids[0] ?? null })}
            emptyLabel={t('noAssigners')}
            readOnly={readOnly}
          />
        </span>
        <span className="flex items-center gap-1.5">
          <span className="text-muted-foreground">{t('fields.working')}</span>
          <PeopleSelect
            compact
            people={workspace.members}
            value={subtask.workerUserIds}
            onChange={(ids) => onSave({ workerUserIds: ids })}
            emptyLabel={t('noWorkers')}
            readOnly={readOnly}
          />
        </span>
      </div>
    </li>
  );
}
