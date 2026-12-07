import { useTranslations } from 'next-intl';
import type { WidgetConfig } from '@/utils/dashboardWidgets';
import { useShell } from '@/context/shellContext';
import { ViewIcon } from '@/utils/viewIcons';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// Which saved view the widget renders.
export default function ViewWidgetSettings({
  config,
  onConfigChange,
}: {
  config: WidgetConfig;
  onConfigChange: (config: WidgetConfig) => void;
}) {
  const t = useTranslations('dashboards.view');
  const { views } = useShell();
  if (views.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('noViews')}</p>;
  }
  return (
    <Select
      value={config.viewId != null ? String(config.viewId) : undefined}
      onValueChange={(v) => onConfigChange({ viewId: Number(v) })}
    >
      <SelectTrigger size="sm" className="w-56">
        <SelectValue placeholder={t('pick')} />
      </SelectTrigger>
      <SelectContent>
        {views.map((view) => (
          <SelectItem key={view.id} value={String(view.id)}>
            <span className="flex items-center gap-2">
              <ViewIcon name={view.icon} className="size-3.5 text-muted-foreground" />
              {view.name}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
