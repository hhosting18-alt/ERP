import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import type {
  SimpleDashboardItem,
  SimpleDashboardWorkspace,
  SimpleItemPatch,
  SimplePriority,
} from '@/lib/api/endpoints/simpleDashboard';
import { dashboardsPath, documentsPath, issuePath, membersPath, projectPath } from '@/utils/paths';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import PeopleSelect from './PeopleSelect';
import ProgressBar from './ProgressBar';
import SubtaskList from './SubtaskList';
import { PRIORITIES } from './meta';
import PricingEngineButton from '@/features/pricing-engine/PricingEngineButton';
import PaymentBadge from '@/features/issue/components/shared/PaymentBadge';
import { paymentState } from '@/utils/filters';

// Everything about one project, editable in place: title, state, priority, dates,
// progress, assigners, working members and its subtasks. Each field saves on its own as soon as it
// changes, as a normal edit of the work item.
export default function ProjectDetailSheet({
  item,
  workspace,
  onClose,
  onSave,
}: {
  item: SimpleDashboardItem | null;
  workspace: SimpleDashboardWorkspace | null;
  onClose: () => void;
  onSave: (issueId: number, patch: SimpleItemPatch) => void;
}) {
  return (
    <Sheet open={item != null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
        {item && workspace && (
          <DetailBody
            key={item.id}
            item={item}
            workspace={workspace}
            onSave={(patch) => onSave(item.id, patch)}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function DetailBody({
  item,
  workspace,
  onSave,
}: {
  item: SimpleDashboardItem;
  workspace: SimpleDashboardWorkspace;
  onSave: (patch: SimpleItemPatch) => void;
}) {
  const t = useTranslations('dashboards.simple');
  const readOnly = !workspace.canEdit;
  const [title, setTitle] = useState(item.title);
  const [progress, setProgress] = useState(item.progress == null ? '' : String(item.progress));
  const key = workspace.key;

  function saveProgress(raw: string) {
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (item.progress !== null) onSave({ progress: null });
      return;
    }
    const n = Math.max(0, Math.min(100, Math.round(Number(trimmed))));
    if (!Number.isFinite(n)) return setProgress(item.progress == null ? '' : String(item.progress));
    setProgress(String(n));
    if (n !== item.progress) onSave({ progress: n });
  }

  const links = [
    { label: t('links.workItem'), href: issuePath(key, item.sequenceNumber) },
    { label: t('links.workItems'), href: projectPath(key) },
    { label: t('links.dashboards'), href: dashboardsPath(key) },
    { label: t('links.docs'), href: documentsPath(key) },
    { label: t('links.members'), href: membersPath(key) },
  ];

  return (
    <>
      <SheetHeader className="border-b px-5 py-4">
        <SheetTitle className="flex items-center gap-2 text-sm font-normal text-muted-foreground">
          <span className="font-mono text-foreground">
            {key}-{item.sequenceNumber}
          </span>
          <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-foreground">
            {workspace.name}
          </span>
        </SheetTitle>
        <SheetDescription className="sr-only">{item.title}</SheetDescription>
        <div className="flex flex-wrap gap-2 pt-1">
          {workspace.isMember && (
            <Button asChild size="sm">
              <Link href={issuePath(key, item.sequenceNumber)}>
                {t('openItem')} <ExternalLink />
              </Link>
            </Button>
          )}
          <PricingEngineButton projectKey={key} issueId={item.id} variant="secondary" />
        </div>
      </SheetHeader>

      <div className="flex flex-col gap-6 px-5 py-5">
        {readOnly && (
          <p className="text-xs text-muted-foreground">
            {workspace.isMember ? t('readOnly') : t('readOnlyOtherTeam', { name: workspace.name })}
          </p>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="sd-title">{t('fields.name')}</Label>
          <Input
            id="sd-title"
            value={title}
            disabled={readOnly}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              const next = title.trim();
              if (next && next !== item.title) onSave({ title: next });
              else setTitle(item.title);
            }}
            className="text-base font-semibold"
          />
        </div>

        <div className="grid grid-cols-[8rem_1fr] items-center gap-x-3 gap-y-3 text-sm">
          <span className="text-muted-foreground">{t('fields.state')}</span>
          <Select
            value={item.columnId != null ? String(item.columnId) : undefined}
            disabled={readOnly}
            onValueChange={(v) => onSave({ columnId: Number(v) })}
          >
            <SelectTrigger size="sm" className="w-48">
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

          <span className="text-muted-foreground">{t('fields.priority')}</span>
          <Select
            value={item.priority ?? 'none'}
            disabled={readOnly}
            onValueChange={(v) =>
              onSave({ priority: v === 'none' ? null : (v as SimplePriority) })
            }
          >
            <SelectTrigger size="sm" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((p) => (
                <SelectItem key={p} value={p}>
                  {t(`priority.${p}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <span className="text-muted-foreground">{t('fields.payment')}</span>
          <PaymentRow item={item} readOnly={readOnly} onSave={onSave} />

          <Label htmlFor="sd-start" className="font-normal text-muted-foreground">
            {t('fields.startDate')}
          </Label>
          <Input
            id="sd-start"
            type="date"
            className="h-8 w-48"
            disabled={readOnly}
            value={item.startDate ?? ''}
            max={item.dueDate ?? undefined}
            onChange={(e) => onSave({ startDate: e.target.value || null })}
          />

          <Label htmlFor="sd-due" className="font-normal text-muted-foreground">
            {t('fields.dueDate')}
          </Label>
          <Input
            id="sd-due"
            type="date"
            className="h-8 w-48"
            disabled={readOnly}
            value={item.dueDate ?? ''}
            min={item.startDate ?? undefined}
            onChange={(e) => onSave({ dueDate: e.target.value || null })}
          />

          <Label htmlFor="sd-progress" className="font-normal text-muted-foreground">
            {t('fields.progress')}
          </Label>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <Input
                id="sd-progress"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step={1}
                className="h-8 w-20"
                disabled={readOnly}
                placeholder="0"
                value={progress}
                onChange={(e) => setProgress(e.target.value)}
                onBlur={() => saveProgress(progress)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveProgress(progress);
                }}
              />
              <span className="text-muted-foreground">%</span>
            </span>
            <ProgressBar value={item.progress} className="w-40" />
          </div>
        </div>

        <div className="grid grid-cols-[8rem_1fr] items-start gap-x-3 gap-y-3 border-t pt-5 text-sm">
          <span className="pt-1 text-muted-foreground">{t('fields.assignedBy')}</span>
          <PeopleSelect
            people={workspace.members}
            value={item.assignerUserIds}
            onChange={(ids) => onSave({ assignerUserIds: ids })}
            emptyLabel={t('noAssigners')}
            readOnly={readOnly}
          />
          <span className="pt-1 text-muted-foreground">{t('fields.working')}</span>
          <div className="space-y-1">
            <PeopleSelect
              people={workspace.members}
              value={item.workerUserIds}
              onChange={(ids) => onSave({ workerUserIds: ids })}
              emptyLabel={t('noWorkers')}
              readOnly={readOnly}
            />
            <p className="text-xs text-muted-foreground">{t('firstIsAssignee')}</p>
          </div>
        </div>

        <SubtaskList item={item} workspace={workspace} />

        {workspace.isMember && (
          <div className="space-y-2 border-t pt-5">
            <h3 className="text-xs font-semibold text-muted-foreground">
              {t('openIn', { name: workspace.name })}
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {links.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className="rounded-md bg-muted/60 px-3 py-2 text-sm hover:bg-accent"
                >
                  {l.label}
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

// The Paid button (payments-timesheet-viewers.patch): an unpaid project reads as
// pending, or overdue once its due date has passed.
function PaymentRow({
  item,
  readOnly,
  onSave,
}: {
  item: SimpleDashboardItem;
  readOnly: boolean;
  onSave: (patch: SimpleItemPatch) => void;
}) {
  const t = useTranslations('issue.payment');
  const state = paymentState(item);
  const paid = state === 'paid';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <PaymentBadge state={state} />
      {!readOnly && (
        <Button
          size="sm"
          variant={paid ? 'ghost' : 'outline'}
          className="h-7"
          onClick={() => {
            if (paid && !window.confirm(t('unpaidConfirm'))) return;
            onSave({ paid: !paid });
          }}
        >
          {paid ? t('markUnpaid') : t('markPaid')}
        </Button>
      )}
    </div>
  );
}
