'use client';

import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import type { SidebarLayout } from '@/lib/api/endpoints/teams';
import { cn } from '@/lib/utils';

// Zescorp: the two sidebars a team can show, as cards with a small preview of each,
// so the choice is visible rather than described. Used by New team and by the team's
// Info settings.
type ItemKey =
  | 'inbox'
  | 'dashboards'
  | 'attendance'
  | 'quickAction'
  | 'newTask'
  | 'newProject'
  | 'newMeeting'
  | 'newClient'
  | 'navigation'
  | 'projectsTasks'
  | 'meetings'
  | 'clients'
  | 'finance'
  | 'workItems'
  | 'initiatives'
  | 'cycles'
  | 'docs'
  | 'notes'
  | 'aiTeam'
  | 'schedules'
  | 'aiAgents';

const PREVIEW: Record<SidebarLayout, { heading?: ItemKey; items: ItemKey[] }[]> = {
  agency: [
    { items: ['inbox', 'dashboards', 'attendance'] },
    { heading: 'quickAction', items: ['newTask', 'newProject', 'newMeeting', 'newClient'] },
    { heading: 'navigation', items: ['projectsTasks', 'meetings', 'clients', 'finance'] },
  ],
  standard: [
    { items: ['inbox', 'dashboards', 'attendance', 'workItems', 'initiatives', 'cycles', 'docs', 'notes'] },
    { heading: 'aiTeam', items: ['schedules', 'aiAgents'] },
  ],
};

export default function SidebarLayoutPicker({
  value,
  onChange,
  disabled,
}: {
  value: SidebarLayout;
  onChange: (next: SidebarLayout) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('teams.sidebar');
  return (
    <div role="radiogroup" aria-label={t('label')} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {(['agency', 'standard'] as const).map((layout) => {
        const selected = value === layout;
        return (
          <button
            key={layout}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(layout)}
            className={cn(
              'flex flex-col gap-2 rounded-lg border p-3 text-left transition-colors',
              'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60',
              selected ? 'border-foreground/40 bg-secondary/60' : 'hover:bg-accent/50',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{t(`${layout}.name`)}</span>
              <span
                className={cn(
                  'flex size-4 items-center justify-center rounded-full border',
                  selected && 'border-foreground bg-foreground text-background',
                )}
              >
                {selected && <Check className="size-3" />}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">{t(`${layout}.hint`)}</p>
            <div className="space-y-1.5 rounded-md bg-muted/60 p-2 text-[11px] leading-tight">
              {PREVIEW[layout].map((group, i) => (
                <div key={i} className="space-y-0.5">
                  {group.heading && (
                    <div className="text-[10px] font-medium text-muted-foreground">
                      {t(`items.${group.heading}`)}
                    </div>
                  )}
                  {group.items.map((item) => (
                    <div key={item} className="truncate">
                      {t(`items.${item}`)}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </button>
        );
      })}
    </div>
  );
}
