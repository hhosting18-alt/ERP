import { useMemo } from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useShell } from '@/context/shellContext';
import { applyFilters } from '@/utils/filters';
import { viewPath } from '@/utils/paths';
import { normalizeSavedDisplay } from '@/utils/viewSettings';
import type { WidgetConfig } from '@/utils/dashboardWidgets';
import { useViewsQuery } from '@/services/views.service';
import { countIssuesByColumn } from '@/features/work-items/utils/wipLimit';
import BoardLayout from '@/features/work-items/components/BoardLayout';
import { Skeleton } from '@/components/ui/skeleton';

const noop = () => {};

// A saved view rendered inside the dashboard: the same kanban, table, timeline or
// calendar the view's own tab shows, with its filters and display settings, over
// the project's already-loaded issues so it stays live. Dragging and opening an
// issue work as on the board; a display change (a hidden column) is not stored back
// onto the view from here.
export default function ViewWidget({
  projectKey,
  config,
}: {
  projectKey: string;
  config: WidgetConfig;
}) {
  const t = useTranslations('dashboards.view');
  const { project, customFields, onOpenIssue, onAddIssue } = useShell();
  const views = useViewsQuery(projectKey);
  const view = views.data?.find((v) => v.id === config.viewId) ?? null;

  const viewProject = useMemo(() => {
    if (!project || !view) return null;
    return { ...project, issues: applyFilters(project.issues, view.filters, project) };
  }, [project, view]);

  if (config.viewId == null) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{t('empty')}</p>;
  }
  if (!project || views.isLoading) return <Skeleton className="h-40 w-full" />;
  if (!view || !viewProject) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{t('missing')}</p>;
  }

  const { layout, ...settings } = normalizeSavedDisplay(view.display);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-1 flex justify-end">
        <Link
          href={viewPath(projectKey, view.id)}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          {t('open')}
          <ArrowUpRight className="size-3" />
        </Link>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-md border border-border/60">
        <BoardLayout
          project={viewProject}
          filters={view.filters}
          columnCounts={countIssuesByColumn(project.issues)}
          customFields={customFields}
          settings={settings}
          onSettingsChange={noop}
          onOpenIssue={onOpenIssue}
          onAddIssue={onAddIssue}
          view={layout}
          widthScope={`dashboard-view-${view.id}`}
          allIssues={project.issues}
        />
      </div>
    </div>
  );
}
