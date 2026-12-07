import { useState } from 'react';
import {
  DndContext,
  DragOverlay,
  closestCenter,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { EyeOff, LayoutDashboard, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Dashboard } from '@/lib/api/endpoints/dashboards';
import type { DashboardPreference } from '@/lib/api/endpoints/simpleDashboard';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useStripSortSensors } from '@/lib/dnd';
import { usePermissions } from '@/hooks/usePermissions';
import DashboardTab from './DashboardTab';
import DashboardNameDialog from './DashboardNameDialog';
import NewDashboardDialog, { type NewDashboardChoice } from './NewDashboardDialog';

// The row of dashboard tabs. Each named dashboard is a sortable tab; the active
// one exposes Rename/Delete. A "New dashboard" button and a name dialog handle
// create/rename. When the project has no dashboards, a single non-clickable
// "Overview" chip stands in for the built-in default.
export default function DashboardTabs({
  dashboards,
  activeDashboardId,
  isVirtual,
  actions,
  onSelect,
  onNewDashboard,
  onRename,
  onDelete,
  onReorder,
  preference,
  onPreference,
}: {
  dashboards: Dashboard[];
  activeDashboardId: number | null;
  isVirtual: boolean;
  actions?: React.ReactNode;
  onSelect: (id: number) => void;
  onNewDashboard: (choice: NewDashboardChoice) => void;
  // The viewer's own choices (Zescorp): home tab and hidden tabs.
  preference: DashboardPreference;
  onPreference: (patch: Partial<DashboardPreference>) => void;
  onRename: (d: Dashboard, name: string) => void;
  onDelete: (d: Dashboard) => void;
  onReorder: (draggedId: number, targetId: number) => void;
}) {
  const t = useTranslations('dashboards');
  const { can } = usePermissions();
  const canCreate = can('dashboards', 'create');
  const canEdit = can('dashboards', 'edit');
  const canDelete = can('dashboards', 'delete');
  const sensors = useStripSortSensors();
  const [activeId, setActiveId] = useState<number | null>(null);
  const dragged = activeId != null ? dashboards.find((d) => d.id === activeId) : null;
  const hidden = new Set(preference.hiddenDashboardIds);
  const shown = dashboards.filter((d) => !hidden.has(d.id));
  const hiddenDashboards = dashboards.filter((d) => hidden.has(d.id));
  // Name dialog state: 'new' to create, a dashboard to rename, or null (closed).
  const [dialog, setDialog] = useState<'new' | Dashboard | null>(null);
  const renaming = dialog && dialog !== 'new' ? dialog : null;

  function handleDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const { active, over } = e;
    if (over && active.id !== over.id) onReorder(Number(active.id), Number(over.id));
  }

  return (
    // Wraps on narrow screens so the buttons on the right drop to a second line
    // instead of being pushed off screen; one line wherever they fit.
    <div className="flex flex-wrap items-center gap-1 border-b px-2 py-1.5 sm:px-3">
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-1 overflow-x-auto">
        {shown.length === 0 ? (
          <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-secondary px-2 py-1 text-sm font-medium text-foreground">
            <LayoutDashboard className="size-3.5" />
            {t('defaultName')}
          </span>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={(e: DragStartEvent) => setActiveId(Number(e.active.id))}
            onDragCancel={() => setActiveId(null)}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={shown.map((d) => d.id)}
              strategy={horizontalListSortingStrategy}
            >
              {shown.map((d) => (
                <DashboardTab
                  key={d.id}
                  dashboard={d}
                  active={!isVirtual && activeDashboardId === d.id}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  isHome={preference.homeDashboardId === d.id}
                  onSelect={() => onSelect(d.id)}
                  onRename={() => setDialog(d)}
                  onDelete={() => onDelete(d)}
                  onToggleHome={(on) => onPreference({ homeDashboardId: on ? d.id : null })}
                  onHide={() =>
                    onPreference({
                      hiddenDashboardIds: [...preference.hiddenDashboardIds, d.id],
                      ...(preference.homeDashboardId === d.id ? { homeDashboardId: null } : {}),
                    })
                  }
                />
              ))}
            </SortableContext>
            <DragOverlay>
              {dragged ? (
                <span className="flex items-center gap-1.5 rounded-md bg-secondary px-2 py-1 text-sm font-medium text-foreground shadow-md">
                  <LayoutDashboard className="size-3.5" />
                  {dragged.name}
                </span>
              ) : null}
            </DragOverlay>
          </DndContext>
        )}

        {hiddenDashboards.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title={t('tabMenu.hiddenTabs')}
                className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <EyeOff className="size-3.5" />
                {hiddenDashboards.length}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                {t('tabMenu.hiddenTabs')}
              </DropdownMenuLabel>
              {hiddenDashboards.map((d) => (
                <DropdownMenuItem
                  key={d.id}
                  onSelect={() =>
                    onPreference({
                      hiddenDashboardIds: preference.hiddenDashboardIds.filter((id) => id !== d.id),
                    })
                  }
                >
                  {t('tabMenu.showTab', { name: d.name })}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {canCreate && (
          <button
            type="button"
            onClick={() => setDialog('new')}
            className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Plus className="size-3.5" />
            {t('newDashboard')}
          </button>
        )}
      </div>

      {actions && (
        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2 pl-2">
          {actions}
        </div>
      )}

      <DashboardNameDialog
        key={renaming?.id ?? 'closed'}
        open={renaming != null}
        title={t('renameDashboard')}
        initial={renaming?.name ?? ''}
        onClose={() => setDialog(null)}
        onSubmit={(name) => {
          if (renaming) onRename(renaming, name);
          setDialog(null);
        }}
      />
      <NewDashboardDialog
        key={dialog === 'new' ? 'new' : 'closed'}
        open={dialog === 'new'}
        dashboards={dashboards}
        onClose={() => setDialog(null)}
        onCreate={(choice) => {
          onNewDashboard(choice);
          setDialog(null);
        }}
      />
    </div>
  );
}
