'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, KeyRound, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { listInstanceUsers } from '@/lib/api/endpoints/god';
import { usePermissionCatalogQuery } from '@/services/roles.service';
import ListSkeleton from '@/components/common/skeleton/ListSkeleton';
import SearchInput from '@/components/common/SearchInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  useAccessQuery,
  useAddToAllProjects,
  useCopyAccess,
  useSetFeatures,
  useSetUserPassword,
} from '../../services/godAccess.service';
import GodAccessProjectRow from './GodAccessProjectRow';
import GodTimesheetViewing from './GodTimesheetViewing';

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="space-y-0.5">
        <h3 className="text-sm font-medium">{title}</h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

// One feature switch of the Features section (pricing-access.patch).
function FeatureSwitch({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 rounded-lg bg-muted/40 p-3">
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} className="mt-0.5" />
      <span className="space-y-0.5">
        <span className="block text-sm">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

// The admin's access editor for one person (admin-access.patch): feature switches,
// every project with the access they have in it, and the bulk tools. Changes apply at
// once; nobody is sent an invite.
export default function GodUserAccessEditor({ userId }: { userId: string }) {
  const t = useTranslations('god.access');
  const accessQuery = useAccessQuery(userId);
  const catalogQuery = usePermissionCatalogQuery();
  const setFeatures = useSetFeatures(userId);
  const copy = useCopyAccess(userId);
  const all = useAddToAllProjects(userId);
  const password = useSetUserPassword(userId);
  const [filter, setFilter] = useState<'with' | 'all'>('all');
  const [search, setSearch] = useState('');
  const [copyFrom, setCopyFrom] = useState('');
  const [copyMode, setCopyMode] = useState<'add' | 'replace'>('add');
  const [newPassword, setNewPassword] = useState('');
  const [shownPassword, setShownPassword] = useState<string | null>(null);

  const people = useQuery({
    queryKey: ['godAccessPeople'],
    queryFn: () => listInstanceUsers({ page: 1, pageSize: 100, kind: 'human' }),
  });

  const data = accessQuery.data;
  const projects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.projects ?? []).filter(
      (p) =>
        (filter === 'all' || p.membership) &&
        (!q ||
          p.projectKey.toLowerCase().includes(q) ||
          p.projectName.toLowerCase().includes(q) ||
          p.teamName.toLowerCase().includes(q)),
    );
  }, [data, filter, search]);

  if (!data) return <ListSkeleton rows={5} rowClassName="h-12" />;
  const isGod = data.user.role === 'god';
  const withAccess = data.projects.filter((p) => p.membership).length;

  function report(r: { changed: number; skipped: string[] }) {
    if (r.skipped.length)
      toast.warning(t('bulkSkipped', { changed: r.changed, list: r.skipped.join('; ') }));
    else toast.success(t('bulkDone', { changed: r.changed }));
  }

  return (
    <div className="space-y-8">
      <Section title={t('featuresTitle')} hint={t('featuresHint')}>
        <FeatureSwitch
          label={t('pricingEngine')}
          hint={isGod ? t('pricingStudioAdmin') : t('pricingEngineHint')}
          checked={isGod || data.features.pricing_engine || data.features.pricing_studio}
          disabled={isGod || setFeatures.isPending || data.user.isAgent}
          onChange={(on) =>
            setFeatures
              .mutateAsync({ pricing_engine: on })
              .then(() => toast.success(t('featureSaved')))
              .catch(() => {})
          }
        />
        <FeatureSwitch
          label={t('pricingStudio')}
          hint={isGod ? t('pricingStudioAdmin') : t('pricingStudioHint')}
          checked={isGod || data.features.pricing_studio}
          disabled={isGod || setFeatures.isPending || data.user.isAgent}
          onChange={(on) =>
            setFeatures
              .mutateAsync({ pricing_studio: on })
              .then(() => toast.success(t('featureSaved')))
              .catch(() => {})
          }
        />
      </Section>

      {!data.user.isAgent && (
        <Section title={t('timesheetTitle')} hint={t('timesheetHint')}>
          <GodTimesheetViewing userId={userId} people={people.data?.items ?? []} />
        </Section>
      )}

      <Section title={t('projectsTitle')} hint={t('projectsHint')}>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={t('search')}
            className="min-w-[200px] flex-1"
          />
          <Select value={filter} onValueChange={(v) => setFilter(v as 'with' | 'all')}>
            <SelectTrigger size="sm" className="h-9 w-44" aria-label={t('filter')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('filterAll', { count: data.projects.length })}</SelectItem>
              <SelectItem value="with">{t('filterWith', { count: withAccess })}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noProjects')}</p>
        ) : (
          <div className="space-y-2">
            {projects.map((p) => (
              <GodAccessProjectRow
                key={p.projectId}
                userId={userId}
                project={p}
                catalog={catalogQuery.data}
                isAgent={data.user.isAgent}
              />
            ))}
          </div>
        )}
      </Section>

      {!data.user.isAgent && (
        <Section title={t('toolsTitle')}>
          <div className="space-y-2 rounded-lg bg-muted/40 p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Copy className="size-4" /> {t('copyTitle')}
            </div>
            <p className="text-xs text-muted-foreground">{t('copyHint')}</p>
            <div className="flex flex-wrap gap-2">
              <Select value={copyFrom} onValueChange={setCopyFrom}>
                <SelectTrigger size="sm" className="h-8 w-60" aria-label={t('copyFrom')}>
                  <SelectValue placeholder={t('copyFrom')} />
                </SelectTrigger>
                <SelectContent>
                  {(people.data?.items ?? [])
                    .filter((u) => u.id !== userId)
                    .map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.name || u.email} ({u.email})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <Select value={copyMode} onValueChange={(v) => setCopyMode(v as 'add' | 'replace')}>
                <SelectTrigger size="sm" className="h-8 w-48" aria-label={t('copyMode')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="add">{t('copyAdd')}</SelectItem>
                  <SelectItem value="replace">{t('copyReplace')}</SelectItem>
                </SelectContent>
              </Select>
              <Button
                size="sm"
                disabled={!copyFrom || copy.isPending}
                onClick={() =>
                  copy
                    .mutateAsync({ fromUserId: copyFrom, mode: copyMode })
                    .then(report)
                    .catch(() => {})
                }
              >
                {t('copyButton')}
              </Button>
            </div>
          </div>

          <div className="space-y-2 rounded-lg bg-muted/40 p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Layers className="size-4" /> {t('allTitle')}
            </div>
            <p className="text-xs text-muted-foreground">{t('allHint')}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={all.isPending}
                onClick={() =>
                  all
                    .mutateAsync('owner')
                    .then(report)
                    .catch(() => {})
                }
              >
                {t('allOwner')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={all.isPending}
                onClick={() =>
                  all
                    .mutateAsync('member')
                    .then(report)
                    .catch(() => {})
                }
              >
                {t('allMember')}
              </Button>
            </div>
          </div>

          <div className="space-y-2 rounded-lg bg-muted/40 p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <KeyRound className="size-4" /> {t('passwordTitle')}
            </div>
            <p className="text-xs text-muted-foreground">{t('passwordHint')}</p>
            <div className="flex flex-wrap gap-2">
              <Input
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t('passwordPlaceholder')}
                className="h-8 w-60"
                autoComplete="off"
              />
              <Button
                size="sm"
                variant="outline"
                disabled={password.isPending || (newPassword.length > 0 && newPassword.length < 8)}
                onClick={() =>
                  password
                    .mutateAsync(newPassword || undefined)
                    .then((r) => {
                      setShownPassword(r.password ?? newPassword);
                      setNewPassword('');
                      toast.success(t('passwordSaved'));
                    })
                    .catch(() => {})
                }
              >
                {t('passwordButton')}
              </Button>
            </div>
            {shownPassword && (
              <p className="text-sm">
                {t('passwordShown')}{' '}
                <code className="rounded bg-background px-1.5 py-0.5 font-mono">
                  {shownPassword}
                </code>
              </p>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}
