import { Users } from 'lucide-react';
import type { Assignee } from '@/lib/api/endpoints/projects';
import { useSession } from '@/lib/auth-client';
import Avatar from '@/components/common/Avatar';
import { Pill } from './Pill';
import PopoverPick, { type PickItem } from './PopoverPick';
import { useTranslations } from 'next-intl';

// The members working on an item: any number of project members, toggled one at a
// time. `assignees` is the project's candidate list; agents are filtered out the
// same way AssigneeSelect does. The trigger shows the first avatars and a count.
export default function WorkersSelect({
  assignees,
  value,
  onChange,
  readOnly,
}: {
  assignees: Assignee[];
  value: string[];
  onChange: (userIds: string[]) => void;
  readOnly?: boolean;
}) {
  const t = useTranslations('issue.fieldSelects');
  const { data: session } = useSession();
  const currentUserId = session?.user.id ?? null;
  const members = assignees.filter((a) => a.kind === 'member');
  const selected = value
    .map((id) => members.find((m) => m.userId === id))
    .filter((m): m is Assignee => m !== undefined);

  const toggle = (userId: string) =>
    onChange(value.includes(userId) ? value.filter((id) => id !== userId) : [...value, userId]);

  const toItem = (a: Assignee): PickItem => ({
    key: a.userId,
    search: a.name,
    icon: <Avatar name={a.name} image={a.image} className="size-4 text-[8px]" />,
    label: a.name,
    selected: value.includes(a.userId),
    onSelect: () => toggle(a.userId),
  });
  const me = members.find((a) => a.userId === currentUserId);
  const others = members.filter((a) => a.userId !== currentUserId);

  return (
    <PopoverPick
      readOnly={readOnly}
      closeOnSelect={false}
      trigger={
        <Pill active={selected.length > 0}>
          {selected.length > 0 ? (
            <span className="flex -space-x-1">
              {selected.slice(0, 3).map((m) => (
                <Avatar
                  key={m.userId}
                  name={m.name}
                  image={m.image}
                  className="size-4 border border-popover text-[8px]"
                />
              ))}
            </span>
          ) : (
            <Users />
          )}
          <span className="truncate">
            {selected.length === 0
              ? t('noWorkers')
              : selected.length === 1
                ? selected[0].name
                : t('workerCount', { count: selected.length })}
          </span>
        </Pill>
      }
      inputPlaceholder={t('addWorker')}
      emptyText={t('noMembers')}
      groups={[
        ...(me ? [{ heading: t('you'), items: [toItem(me)] }] : []),
        { heading: t('members'), items: others.map(toItem) },
      ]}
    />
  );
}
