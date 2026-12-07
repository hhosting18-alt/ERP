import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import GridLayout, { useContainerWidth, verticalCompactor, type Layout } from 'react-grid-layout';
import { Direction } from 'radix-ui';
import { useTranslations } from 'next-intl';
import type { ProjectDetail } from '@/lib/api/endpoints/projects';
import { cn } from '@/lib/utils';
import {
  AUTO_HEIGHT_TYPES,
  COL_GAP,
  GRID_COLS,
  MIN_W,
  ROW_GAP,
  ROW_UNIT,
  STACK_COLS,
  STACK_WIDTH,
  rowsForHeight,
  stackLayout,
  WIDGET_DEFAULTS,
} from '@/utils/dashboardWidgets';
import type { DashboardEditor } from '../hooks/useDashboardEditor';
import WidgetFrame from './WidgetFrame';
import WidgetBody from './WidgetBody';
import WidgetSettings, { hasWidgetSettings } from './WidgetSettings';

// The dashboard body: a react-grid-layout board. Widgets are positioned and sized
// by (x, y, w, h); in edit mode they drag by the header handle and resize from the
// corner, with vertical compaction so short widgets stack to fill gaps. Drag and
// resize write back through editor.applyGrid; the layout persists on save.
//
// Below STACK_WIDTH the saved positions are replaced by a two-column layout
// derived from them (stackLayout), and dragging and resizing are off: what is
// stored is the desktop layout, and a drag on the derived one would overwrite it.
export default function WidgetGrid({
  projectKey,
  project,
  editor,
  editing,
}: {
  projectKey: string;
  project: ProjectDetail;
  editor: DashboardEditor;
  editing: boolean;
}) {
  const direction = Direction.useDirection();
  const t = useTranslations('dashboards');
  // useContainerWidth starts at a sane default width and refines it after mount,
  // so the grid can render immediately — child charts always measure a nonzero
  // width instead of flashing empty on the first paint.
  const { width, containerRef } = useContainerWidth();
  const stacked = width < STACK_WIDTH;
  const movable = editing && !stacked;

  // The measured content height of each auto-height widget, by id. Only the slot on
  // screen follows it; the stored layout keeps its own `h`.
  const [autoHeights, setAutoHeights] = useState<Record<string, number>>({});
  const layout = useMemo(() => {
    const base = stacked ? stackLayout(editor.layout) : editor.layout;
    return base.map((w) =>
      autoHeights[w.id] != null ? { ...w, h: rowsForHeight(autoHeights[w.id]) } : w,
    );
  }, [stacked, editor.layout, autoHeights]);
  const isAuto = (type: string) => (AUTO_HEIGHT_TYPES as readonly string[]).includes(type);

  const rglLayout: Layout = useMemo(
    () =>
      layout.map((w) => ({
        i: w.id,
        x: w.x,
        y: w.y,
        w: w.w,
        h: w.h,
        minW: stacked ? 1 : MIN_W,
        minH: isAuto(w.type) ? w.h : (WIDGET_DEFAULTS[w.type]?.minH ?? 2),
        // Its height is its content's; only its width can be resized.
        ...(isAuto(w.type) ? { maxH: w.h } : {}),
      })),
    [layout, stacked],
  );

  if (layout.length === 0) {
    return (
      <p className="rounded-lg border border-dashed py-16 text-center text-sm text-muted-foreground">
        {t('noWidgets')}
      </p>
    );
  }

  return (
    // react-grid-layout places every widget at an absolute `left` and has no
    // right-to-left mode, so the grid itself keeps its direction. Each widget then
    // takes the page's back, since only the placing has to stay left to right.
    <div ref={containerRef} dir="ltr">
      {width > 0 && (
        <GridLayout
          width={width}
          layout={rglLayout}
          gridConfig={{
            cols: stacked ? STACK_COLS : GRID_COLS,
            rowHeight: ROW_UNIT,
            margin: [COL_GAP, ROW_GAP],
            containerPadding: [0, 0],
          }}
          dragConfig={{ enabled: movable, handle: '.widget-drag-handle', threshold: 4 }}
          resizeConfig={{ enabled: movable, handles: ['se'] }}
          compactor={verticalCompactor}
          onDragStop={(l) => editor.applyGrid(l)}
          onResizeStop={(l) => editor.applyGrid(l)}
          className={cn(movable && 'rounded-lg outline-1 outline-border/50 outline-dashed')}
        >
          {layout.map((widget) => (
            <div key={widget.id} dir={direction} className="min-w-0 overflow-hidden">
              <MaybeMeasured
                measure={isAuto(widget.type)}
                onHeight={(px) =>
                  setAutoHeights((prev) =>
                    prev[widget.id] === px ? prev : { ...prev, [widget.id]: px },
                  )
                }
              >
                <WidgetFrame
                  widget={widget}
                  editing={editing}
                  movable={movable}
                  settings={
                    editing && hasWidgetSettings(widget.type) ? (
                      <WidgetSettings
                        widget={widget}
                        onConfigChange={(config) => editor.updateWidget(widget.id, { config })}
                      />
                    ) : undefined
                  }
                  onRename={(title) => editor.updateWidget(widget.id, { title })}
                  onRemove={() => editor.removeWidget(widget.id)}
                  autoHeight={isAuto(widget.type)}
                >
                  <WidgetBody widget={widget} projectKey={projectKey} project={project} />
                </WidgetFrame>
              </MaybeMeasured>
            </div>
          ))}
        </GridLayout>
      )}
    </div>
  );
}

// Wraps an auto-height widget in a box of its natural height and reports that
// height whenever it changes (cards loading, a filter, board vs table).
function MaybeMeasured({
  measure,
  onHeight,
  children,
}: {
  measure: boolean;
  onHeight: (px: number) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const report = useRef(onHeight);
  report.current = onHeight;
  useEffect(() => {
    const el = ref.current;
    if (!measure || !el) return;
    const observer = new ResizeObserver(() => report.current(Math.ceil(el.offsetHeight)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);
  if (!measure) return <>{children}</>;
  return <div ref={ref}>{children}</div>;
}
