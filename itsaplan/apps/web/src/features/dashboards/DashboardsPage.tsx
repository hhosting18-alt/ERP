'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarCheck } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useShell } from '@/context/shellContext';
import { usePermissions } from '@/hooks/usePermissions';
import { attendancePath, dashboardPath, dashboardsPath } from '@/utils/paths';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useDashboardsQuery } from '@/services/dashboards.service';
import {
  useDashboardPreferenceQuery,
  useSetDashboardPreference,
} from '@/services/simpleDashboard.service';
import type { DashboardPreference } from '@/lib/api/endpoints/simpleDashboard';
import type { NewDashboardChoice } from './components/NewDashboardDialog';
import { useDashboardEditor } from './hooks/useDashboardEditor';
import DashboardTabs from './components/DashboardTabs';
import WidgetGrid from './components/WidgetGrid';
import AddWidgetDialog from './components/AddWidgetDialog';
import PricingEngineButton from '@/features/pricing-engine/PricingEngineButton';
import TimesheetButton from '@/features/timesheet/TimesheetButton';
import ProjectExportButton from '@/features/project-export/ProjectExportButton';

// The dashboards section: a tab strip of named dashboards over a grid of analytics
// widgets. The active dashboard comes from the route; with none selected the first
// saved dashboard shows, or a built-in default when the project has none. Layout
// edits are local until saved (see useDashboardEditor).
export default function DashboardsPage() {
  const t = useTranslations('dashboards');
  const tCommon = useTranslations('common');
  const tNav = useTranslations('nav');
  const { project } = useShell();
  const { can } = usePermissions();
  const params = useParams<{ projectKey: string; dashboardId?: string }>();
  const router = useRouter();
  const projectKey = params.projectKey;

  const { data: dashboards, isLoading } = useDashboardsQuery(projectKey);
  const { data: savedPreference } = useDashboardPreferenceQuery(projectKey);
  const setPreference = useSetDashboardPreference(projectKey);
  const [editing, setEditing] = useState(false);

  const list = dashboards ?? [];
  const preference: DashboardPreference = savedPreference ?? {
    homeDashboardId: null,
    hiddenDashboardIds: [],
    simpleDashboardInSidebar: false,
    simpleDashboardScope: 'team',
  };
  const shown = list.filter((d) => !preference.hiddenDashboardIds.includes(d.id));
  const routeId = params.dashboardId ? Number(params.dashboardId) : null;
  // With no id in the URL: the viewer's home dashboard, else the first tab they show.
  const home = shown.find((d) => d.id === preference.homeDashboardId);
  const activeDashboardId = routeId ?? home?.id ?? shown[0]?.id ?? null;

  const editor = useDashboardEditor(projectKey, list, activeDashboardId, (id) =>
    router.push(id != null ? dashboardPath(projectKey, id) : dashboardsPath(projectKey)),
  );

  function changePreference(patch: Partial<DashboardPreference>) {
    setPreference.mutate(patch);
    // Hiding the tab on screen moves to the next one still shown.
    if (patch.hiddenDashboardIds && activeDashboardId != null) {
      if (patch.hiddenDashboardIds.includes(activeDashboardId)) {
        const next = list.find((d) => !patch.hiddenDashboardIds!.includes(d.id));
        router.push(next ? dashboardPath(projectKey, next.id) : dashboardsPath(projectKey));
      }
    }
  }

  async function createFromTemplate(choice: NewDashboardChoice) {
    const created = await editor.createDashboard(choice.name, choice.layout);
    if (choice.makeHome) setPreference.mutate({ homeDashboardId: created.id });
  }

  if (!project || isLoading) {
    return (
      <div className="flex-1 space-y-4 p-6">
        <Skeleton className="h-8 w-full max-w-md" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!can('dashboards', 'read')) {
    // HR or an owner whose project role has no dashboard read still gets Export
    // projects here: the export is decided by rank, not by the dashboard permission
    // (project-export-access.patch). The button hides itself for everyone else.
    return (
      <div className="flex h-full flex-col">
        <div className="flex justify-end gap-2 px-4 pt-4 sm:px-6">
          <ProjectExportButton projectKey={projectKey} />
        </div>
        <div className="flex flex-1 items-center justify-center px-4 text-center text-sm text-muted-foreground">
          {t('noAccess')}
        </div>
      </div>
    );
  }

  // Layout editing (add/move/resize/remove widgets, save) is a dashboards edit.
  const canEditLayout = can('dashboards', 'edit');

  function saveLabel() {
    if (editor.saving) return tCommon('saving');
    return editor.isVirtual ? t('saveDashboard') : t('saveChanges');
  }

  // Zescorp: a shortcut to Attendance at the top of every dashboard, for everyone
  // (attendance is per person, so it needs no dashboard permission), and the Pricing
  // engine and Export projects for the people allowed to use them. Hidden while the layout is being
  // edited, so the editing buttons have the row to themselves.
  const attendanceButton = (
    <>
      <Button variant="outline" size="sm" asChild>
        <Link href={attendancePath(projectKey)}>
          <CalendarCheck />
          {tNav('attendance')}
        </Link>
      </Button>
      <TimesheetButton />
      <PricingEngineButton projectKey={projectKey} />
      <ProjectExportButton projectKey={projectKey} />
    </>
  );

  function layoutActions() {
    if (!canEditLayout) return attendanceButton;
    if (!editing) {
      return (
        <>
          {attendanceButton}
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            {t('editLayout')}
          </Button>
        </>
      );
    }
    return (
      <>
        <AddWidgetDialog onAdd={(type) => editor.addWidget(type)} />
        {editor.dirty ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={editor.saving}
              onClick={() => editor.discard()}
            >
              {t('discard')}
            </Button>
            <Button size="sm" disabled={editor.saving} onClick={() => void editor.save()}>
              {saveLabel()}
            </Button>
          </>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>
            {tCommon('done')}
          </Button>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <DashboardTabs
        dashboards={list}
        activeDashboardId={activeDashboardId}
        isVirtual={editor.isVirtual}
        onSelect={(id) => router.push(dashboardPath(projectKey, id))}
        onNewDashboard={(choice) => void createFromTemplate(choice)}
        preference={preference}
        onPreference={changePreference}
        onRename={(d, name) => void editor.renameDashboard(d, name)}
        onDelete={(d) => void editor.deleteDashboard(d)}
        onReorder={(dragged, target) => editor.reorderDashboards(dragged, target)}
        actions={layoutActions()}
      />

      <div className="flex-1 overflow-y-auto">
        <div className="w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
          <WidgetGrid projectKey={projectKey} project={project} editor={editor} editing={editing} />
        </div>
      </div>
    </div>
  );
}
