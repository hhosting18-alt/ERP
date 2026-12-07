'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import type { PricingAccessPerson } from '@/lib/api/endpoints/godAccess';
import Avatar from '@/components/common/Avatar';
import SearchInput from '@/components/common/SearchInput';
import SettingsCard from '@/components/common/page/SettingsCard';
import ListSkeleton from '@/components/common/skeleton/ListSkeleton';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import GodSectionPage from './components/GodSectionPage';
import { useGodPricingAccessQuery, useSetPricingAccess } from './services/godAccess.service';

type Filter = 'all' | 'engine' | 'studio' | 'none';

// Who opens the Pricing engine and who edits its Studio setup (pricing-access.patch):
// everyone on the instance with both switches, so a new person is one click away.
// The same switches sit on each person's page (Users, a person, Features).
export default function GodPricingEnginePage() {
  const t = useTranslations('god.pricingAccess');
  const query = useGodPricingAccessQuery();
  const save = useSetPricingAccess();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const people = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (query.data?.people ?? []).filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !p.email.toLowerCase().includes(q))
        return false;
      const engine = p.role === 'god' || p.role === 'hr' || p.engine;
      const studio = p.role === 'god' || p.studio;
      if (filter === 'engine') return engine;
      if (filter === 'studio') return studio;
      if (filter === 'none') return !engine;
      return true;
    });
  }, [query.data, search, filter]);

  function change(person: PricingAccessPerson, v: { engine?: boolean; studio?: boolean }) {
    save
      .mutateAsync({ userId: person.userId, ...v })
      .then(() => toast.success(t('saved', { name: person.name || person.email })))
      .catch(() => {});
  }

  const teams = query.data?.teams.join(', ') ?? '';

  return (
    <GodSectionPage slug="pricing-engine">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('intro', { teams })}</p>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={t('search')}
            className="min-w-[220px] flex-1"
          />
          {(['all', 'engine', 'studio', 'none'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs',
                filter === f
                  ? 'border-foreground/30 bg-muted font-medium'
                  : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`filter.${f}`)}
            </button>
          ))}
        </div>

        {!query.data ? (
          <ListSkeleton rows={6} rowClassName="h-14" />
        ) : (
          <SettingsCard className="divide-y divide-border/60">
            <div className="hidden grid-cols-[1fr_8rem_8rem] gap-3 px-4 py-2 text-xs text-muted-foreground sm:grid">
              <span>{t('person')}</span>
              <span>{t('engine')}</span>
              <span>{t('studio')}</span>
            </div>
            {people.length === 0 && (
              <p className="px-4 py-6 text-sm text-muted-foreground">{t('nobody')}</p>
            )}
            {people.map((p) => (
              <Row key={p.userId} person={p} busy={save.isPending} onChange={change} />
            ))}
          </SettingsCard>
        )}
        <p className="text-xs text-muted-foreground">{t('footnote')}</p>
      </div>
    </GodSectionPage>
  );
}

function Row({
  person: p,
  busy,
  onChange,
}: {
  person: PricingAccessPerson;
  busy: boolean;
  onChange: (p: PricingAccessPerson, v: { engine?: boolean; studio?: boolean }) => void;
}) {
  const t = useTranslations('god.pricingAccess');
  const isGod = p.role === 'god';
  const isHr = p.role === 'hr';
  return (
    <div className="grid grid-cols-1 items-center gap-2 px-4 py-3 sm:grid-cols-[1fr_8rem_8rem] sm:gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar name={p.name || p.email} image={p.image} className="size-8 text-xs" />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={cn('truncate text-sm', !p.active && 'text-muted-foreground')}>
              {p.name || p.email}
            </span>
            {isGod && <Badge variant="outline">{t('admin')}</Badge>}
            {isHr && <Badge variant="outline">{t('hr')}</Badge>}
            {!p.active && <Badge variant="outline">{t('inactive')}</Badge>}
          </div>
          <span className="block truncate text-xs text-muted-foreground">{p.email}</span>
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <Switch
          checked={isGod || isHr || p.engine}
          disabled={busy || isGod || isHr}
          onCheckedChange={(on) => onChange(p, { engine: on })}
          aria-label={t('engine')}
        />
        <span className="sm:hidden">{t('engine')}</span>
        {(isGod || isHr) && <span className="hidden sm:inline">{t('always')}</span>}
      </label>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <Switch
          checked={isGod || p.studio}
          disabled={busy || isGod}
          onCheckedChange={(on) => onChange(p, { studio: on })}
          aria-label={t('studio')}
        />
        <span className="sm:hidden">{t('studio')}</span>
        {isGod && <span className="hidden sm:inline">{t('always')}</span>}
      </label>
    </div>
  );
}
