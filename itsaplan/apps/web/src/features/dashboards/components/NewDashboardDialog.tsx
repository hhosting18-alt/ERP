import { useState } from 'react';
import { LayoutDashboard, LayoutGrid, Plus, Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Dashboard } from '@/lib/api/endpoints/dashboards';
import {
  defaultDashboardLayout,
  normalizeLayout,
  simpleDashboardLayout,
  type DashboardLayout,
  type DefaultStatKey,
} from '@/utils/dashboardWidgets';
import { uuid } from '@/utils/uuid';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

export interface NewDashboardChoice {
  name: string;
  layout: DashboardLayout;
  makeHome: boolean;
}

type TemplateId = 'overview' | 'simple' | 'blank' | `copy-${number}`;

// The "+ New dashboard" picker (Zescorp): the built-in overview, the Simple
// Dashboard, a blank one, or a copy of any dashboard this project already has
// (e.g. "Do It Silly Projects" or "Agency Dashboard").
export default function NewDashboardDialog({
  open,
  dashboards,
  onClose,
  onCreate,
}: {
  open: boolean;
  dashboards: Dashboard[];
  onClose: () => void;
  onCreate: (choice: NewDashboardChoice) => void;
}) {
  const t = useTranslations('dashboards');
  const tCommon = useTranslations('common');
  const [template, setTemplate] = useState<TemplateId>('simple');
  const [name, setName] = useState(t('templates.simple'));
  const [nameEdited, setNameEdited] = useState(false);
  const [makeHome, setMakeHome] = useState(false);

  const builtIns: { id: TemplateId; label: string; hint: string; icon: typeof Plus; isNew?: boolean }[] = [
    { id: 'overview', label: t('templates.overview'), hint: t('templates.overviewHint'), icon: LayoutDashboard },
    { id: 'simple', label: t('templates.simple'), hint: t('templates.simpleHint'), icon: LayoutGrid, isNew: true },
    { id: 'blank', label: t('templates.blank'), hint: t('templates.blankHint'), icon: Plus },
  ];

  function pick(id: TemplateId, label: string) {
    setTemplate(id);
    if (!nameEdited) setName(label);
  }

  function layoutFor(id: TemplateId): DashboardLayout {
    if (id === 'overview')
      return defaultDashboardLayout((key: DefaultStatKey) => t(`defaultWidgets.${key}`));
    if (id === 'simple') return simpleDashboardLayout();
    if (id === 'blank') return [];
    const source = dashboards.find((d) => `copy-${d.id}` === id);
    // Fresh widget ids so the copy and its source never share an id.
    return normalizeLayout(source?.layout ?? []).map((w) => ({ ...w, id: uuid() }));
  }

  const trimmed = name.trim();

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('templates.title')}</DialogTitle>
          <DialogDescription>{t('templates.description')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!trimmed) return;
            onCreate({ name: trimmed, layout: layoutFor(template), makeHome });
          }}
        >
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-muted-foreground">{t('templates.builtIn')}</h3>
            <div className="grid gap-2 sm:grid-cols-3">
              {builtIns.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => pick(tpl.id, tpl.label)}
                  aria-pressed={template === tpl.id}
                  className={cn(
                    'flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors hover:bg-accent/50',
                    template === tpl.id && 'border-primary ring-1 ring-primary',
                  )}
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <tpl.icon className="size-4" />
                    {tpl.label}
                    {tpl.isNew && (
                      <span className="ml-auto rounded bg-warning/15 px-1.5 text-[10px] font-semibold text-warning">
                        {t('templates.new')}
                      </span>
                    )}
                  </span>
                  <span className="text-xs leading-relaxed text-muted-foreground">{tpl.hint}</span>
                </button>
              ))}
            </div>
          </section>

          {dashboards.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-muted-foreground">{t('templates.copyFrom')}</h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {dashboards.map((d) => {
                  const id = `copy-${d.id}` as TemplateId;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => pick(id, d.name)}
                      aria-pressed={template === id}
                      className={cn(
                        'flex flex-col gap-1 rounded-lg border p-3 text-left transition-colors hover:bg-accent/50',
                        template === id && 'border-primary ring-1 ring-primary',
                      )}
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        <Copy className="size-4" />
                        <span className="truncate">{d.name}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {t('templates.copyHint', { count: normalizeLayout(d.layout).length })}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-dashboard-name">{t('templates.name')}</Label>
              <Input
                id="new-dashboard-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameEdited(true);
                }}
                placeholder={t('namePlaceholder')}
              />
            </div>
            <label className="flex items-start justify-between gap-4 pt-6">
              <span className="space-y-0.5">
                <span className="block text-sm">{t('templates.makeHome')}</span>
                <span className="block text-xs text-muted-foreground">
                  {t('templates.makeHomeHint')}
                </span>
              </span>
              <Switch checked={makeHome} onCheckedChange={setMakeHome} />
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {tCommon('cancel')}
            </Button>
            <Button type="submit" disabled={!trimmed}>
              {t('templates.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
