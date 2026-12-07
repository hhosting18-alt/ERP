import { Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { SimpleDashboardPerson } from '@/lib/api/endpoints/simpleDashboard';
import Avatar from '@/components/common/Avatar';
import { Pill } from '@/components/common/fields/Pill';
import PopoverPick, { type PickItem } from '@/components/common/fields/PopoverPick';

// Any number of the project's people, toggled one at a time; the order they were
// picked in is kept (the first working member is the assignee). With `single`, a
// pick replaces the one before it and the popover closes.
export default function PeopleSelect({
  people,
  value,
  onChange,
  emptyLabel,
  readOnly,
  single,
  compact,
}: {
  people: SimpleDashboardPerson[];
  value: string[];
  onChange: (userIds: string[]) => void;
  emptyLabel: string;
  readOnly?: boolean;
  single?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations('dashboards.simple');
  const selected = value
    .map((id) => people.find((p) => p.userId === id))
    .filter((p): p is SimpleDashboardPerson => p !== undefined);
  const toggle = (userId: string) => {
    if (single) return onChange(value.includes(userId) ? [] : [userId]);
    onChange(value.includes(userId) ? value.filter((id) => id !== userId) : [...value, userId]);
  };
  const items: PickItem[] = people.map((p) => ({
    key: p.userId,
    search: p.name,
    icon: <Avatar name={p.name} image={p.image} className="size-4 text-[8px]" />,
    label: p.name,
    selected: value.includes(p.userId),
    onSelect: () => toggle(p.userId),
  }));

  return (
    <PopoverPick
      readOnly={readOnly}
      closeOnSelect={!!single}
      contentClassName="w-64"
      trigger={
        <Pill active={selected.length > 0}>
          {selected.length > 0 ? (
            <span className="flex -space-x-1">
              {selected.slice(0, 4).map((p) => (
                <Avatar
                  key={p.userId}
                  name={p.name}
                  image={p.image}
                  className="size-4 border border-popover text-[8px]"
                />
              ))}
            </span>
          ) : (
            <Users />
          )}
          <span className={compact ? 'max-w-28 truncate' : 'truncate'}>
            {selected.length === 0
              ? emptyLabel
              : selected.length === 1
                ? selected[0].name
                : t('peopleCount', { count: selected.length })}
          </span>
        </Pill>
      }
      inputPlaceholder={t('searchPeople')}
      emptyText={t('noPeople')}
      items={items}
    />
  );
}

// A compact overlapping row of avatars for a card.
export function AvatarStack({
  people,
  ids,
  max = 4,
}: {
  people: SimpleDashboardPerson[];
  ids: string[];
  max?: number;
}) {
  const list = ids
    .map((id) => people.find((p) => p.userId === id))
    .filter((p): p is SimpleDashboardPerson => p !== undefined);
  return (
    <span className="flex items-center -space-x-1.5">
      {list.slice(0, max).map((p) => (
        <Avatar
          key={p.userId}
          name={p.name}
          image={p.image}
          title={p.name}
          className="size-5 border-2 border-card text-[8px]"
        />
      ))}
      {list.length > max && (
        <span className="pl-2.5 text-xs text-muted-foreground">+{list.length - max}</span>
      )}
    </span>
  );
}
