'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import type { InstanceUser } from '@/lib/api/endpoints/god';
import SearchInput from '@/components/common/SearchInput';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useSetTimesheetViewing, useTimesheetViewingQuery } from '../../services/godAccess.service';

// Whose timesheets one person can read (payments-timesheet-viewers.patch), on top of
// what their role gives them. Read-only for them; the list saves as a whole.
export default function GodTimesheetViewing({
  userId,
  people,
}: {
  userId: string;
  people: InstanceUser[];
}) {
  const t = useTranslations('god.access');
  const query = useTimesheetViewingQuery(userId);
  const save = useSetTimesheetViewing(userId);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');

  const saved = query.data?.subjectUserIds;
  useEffect(() => {
    if (saved) setPicked(new Set(saved));
  }, [saved]);

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people.filter(
      (p) =>
        p.id !== userId &&
        !p.isAgent &&
        (!q || p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)),
    );
  }, [people, userId, search]);

  if (!query.data) return null;
  const dirty = picked.size !== (saved?.length ?? 0) || (saved ?? []).some((id) => !picked.has(id));

  function toggle(id: string, on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <div className="space-y-3 rounded-lg bg-muted/40 p-3">
      {query.data.seesEveryone && (
        <p className="text-xs text-muted-foreground">{t('timesheetEveryone')}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t('timesheetSearch')}
          className="min-w-[200px] flex-1"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => setPicked(new Set(candidates.map((p) => p.id).concat([...picked])))}
        >
          {t('timesheetAll')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
          {t('timesheetNone')}
        </Button>
      </div>
      {candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('timesheetNoPeople')}</p>
      ) : (
        <div className="grid max-h-72 gap-1 overflow-y-auto sm:grid-cols-2">
          {candidates.map((p) => (
            <label
              key={p.id}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-background/60"
            >
              <Checkbox
                checked={picked.has(p.id)}
                onCheckedChange={(on) => toggle(p.id, on === true)}
              />
              <span className="min-w-0">
                <span className="block truncate">{p.name || p.email}</span>
                <span className="block truncate text-xs text-muted-foreground">{p.email}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <span className="me-auto text-xs text-muted-foreground">
          {t('timesheetCount', { count: picked.size })}
        </span>
        {dirty && (
          <Button
            size="sm"
            variant="ghost"
            disabled={save.isPending}
            onClick={() => setPicked(new Set(saved))}
          >
            {t('timesheetDiscard')}
          </Button>
        )}
        <Button
          size="sm"
          disabled={!dirty || save.isPending}
          onClick={() =>
            save
              .mutateAsync([...picked])
              .then(() => toast.success(t('timesheetSaved')))
              .catch(() => {})
          }
        >
          {t('timesheetSave')}
        </Button>
      </div>
    </div>
  );
}
