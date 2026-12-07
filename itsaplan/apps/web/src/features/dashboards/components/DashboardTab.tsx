import { useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { LayoutDashboard, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Dashboard } from '@/lib/api/endpoints/dashboards';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';

// One dashboard tab. The active tab's menu holds rename and delete (shared, gated by
// the dashboards permissions) and the viewer's own switches (Zescorp): home
// dashboard and whether the tab shows for them.
export default function DashboardTab({
  dashboard,
  active,
  canEdit,
  canDelete,
  isHome,
  onSelect,
  onRename,
  onDelete,
  onToggleHome,
  onHide,
}: {
  dashboard: Dashboard;
  active: boolean;
  canEdit: boolean;
  canDelete: boolean;
  isHome: boolean;
  onSelect: () => void;
  onRename: () => void;
  onDelete: () => void;
  onToggleHome: (on: boolean) => void;
  onHide: () => void;
}) {
  const t = useTranslations('dashboards');
  const tCommon = useTranslations('common');
  const [menuOpen, setMenuOpen] = useState(false);
  // Reordering tabs is a dashboards edit; disable dragging without it.
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: dashboard.id,
    disabled: !canEdit,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={cn(
        'flex shrink-0 items-center rounded-md text-sm transition-colors',
        canEdit ? 'cursor-grab' : 'cursor-default',
        active
          ? 'bg-secondary font-medium text-foreground'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
        isDragging && 'opacity-40',
      )}
    >
      <button type="button" onClick={onSelect} className="flex items-center gap-1.5 py-1 pr-1 pl-2">
        <LayoutDashboard className="size-3.5" />
        {dashboard.name}
        {isHome && (
          <span className="rounded bg-warning/15 px-1 text-[10px] font-semibold text-warning uppercase">
            {t('tabMenu.homeBadge')}
          </span>
        )}
      </button>
      {active ? (
        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              title={t('options')}
              className="mr-1.5 rounded p-0.5 hover:bg-accent-foreground/10"
            >
              <MoreHorizontal className="size-3.5" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-1">
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onRename();
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-accent"
              >
                <Pencil className="size-3.5" /> {t('rename')}
              </button>
            )}
            <div className="my-1 border-t" />
            <label className="flex items-center justify-between gap-3 rounded px-2 py-1.5 text-sm">
              {t('tabMenu.home')}
              <Switch checked={isHome} onCheckedChange={onToggleHome} />
            </label>
            <label className="flex items-center justify-between gap-3 rounded px-2 py-1.5 text-sm">
              {t('tabMenu.showAsTab')}
              <Switch
                checked
                onCheckedChange={(on) => {
                  if (!on) {
                    setMenuOpen(false);
                    onHide();
                  }
                }}
              />
            </label>
            {canDelete && (
              <>
                <div className="my-1 border-t" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete();
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm text-destructive hover:bg-destructive/10"
                >
                  <Trash2 className="size-3.5" /> {tCommon('delete')}
                </button>
              </>
            )}
          </PopoverContent>
        </Popover>
      ) : (
        <span className="w-1.5" />
      )}
    </div>
  );
}
