'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, Calculator } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import type { AccessLevel, AccessProject } from '@/lib/api/endpoints/godAccess';
import type { PermissionCatalog, Permissions } from '@/lib/api/endpoints/roles';
import { matrixFromCatalog } from '@/utils/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import PermissionMatrix from '@/components/common/permissions/PermissionMatrix';
import { useSetPersonalPermissions, useSetProjectAccess } from '../../services/godAccess.service';
import GodAccessMatrixEditor from './GodAccessMatrixEditor';

const CUSTOM = 'custom';

// One project in the access editor: no access / member / owner, the role a member is
// on, and their permissions, editable as this person's own (admin-access.patch).
export default function GodAccessProjectRow({
  userId,
  project,
  catalog,
  isAgent,
}: {
  userId: string;
  project: AccessProject;
  catalog: PermissionCatalog | undefined;
  isAgent: boolean;
}) {
  const t = useTranslations('god.access');
  const setAccess = useSetProjectAccess(userId);
  const setPerms = useSetPersonalPermissions(userId);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Permissions | null>(null);
  const m = project.membership;
  const level: AccessLevel = m ? m.role : 'none';
  const scim = m?.source === 'scim';
  const busy = setAccess.isPending || setPerms.isPending;
  const personal = project.roles.find((r) => r.personal);

  async function changeLevel(next: string) {
    if (next === level) return;
    try {
      await setAccess.mutateAsync({ projectId: project.projectId, access: next as AccessLevel });
      toast.success(t('saved', { project: project.projectKey }));
      if (next !== 'member') setDraft(null);
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  async function changeRole(next: string) {
    if (next === CUSTOM) {
      setOpen(true);
      if (catalog && m) setDraft(matrixFromCatalog(catalog, m.permissions));
      return;
    }
    try {
      await setAccess.mutateAsync({
        projectId: project.projectId,
        access: 'member',
        roleId: Number(next),
      });
      setDraft(null);
      toast.success(t('saved', { project: project.projectKey }));
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  async function savePermissions() {
    if (!draft) return;
    try {
      await setPerms.mutateAsync({ projectId: project.projectId, permissions: draft });
      setDraft(null);
      toast.success(t('permissionsSaved', { project: project.projectKey }));
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  const roleValue = draft ? CUSTOM : m?.roleId != null ? String(m.roleId) : '';

  return (
    <div className="rounded-lg border">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
        >
          {open ? (
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground">
            {project.projectKey}
          </span>
          <span className="min-w-0 truncate text-sm">{project.projectName}</span>
          {project.pricingTeam && (
            <Calculator
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-label={t('pricingTeam')}
            />
          )}
        </button>
        {scim && (
          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
            {t('scim')}
          </Badge>
        )}
        <Select value={level} onValueChange={(v) => void changeLevel(v)} disabled={busy || scim}>
          <SelectTrigger size="sm" className="h-8 w-32 text-sm" aria-label={t('accessLabel')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t('levels.none')}</SelectItem>
            <SelectItem value="member">{t('levels.member')}</SelectItem>
            {!isAgent && <SelectItem value="owner">{t('levels.owner')}</SelectItem>}
          </SelectContent>
        </Select>
        {level === 'member' && (
          <Select
            value={roleValue}
            onValueChange={(v) => void changeRole(v)}
            disabled={busy || scim}
          >
            <SelectTrigger size="sm" className="h-8 w-48 text-sm" aria-label={t('roleLabel')}>
              <SelectValue placeholder={m?.roleName ?? t('defaultRole')} />
            </SelectTrigger>
            <SelectContent>
              {project.roles
                .filter((r) => !r.personal)
                .map((r) => (
                  <SelectItem key={r.id} value={String(r.id)}>
                    {r.name}
                    {r.isDefault ? ` (${t('default')})` : ''}
                  </SelectItem>
                ))}
              {personal && <SelectItem value={String(personal.id)}>{t('personalRole')}</SelectItem>}
              <SelectItem value={CUSTOM}>{t('customize')}</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>

      {open && (
        <div className="space-y-3 border-t px-3 py-3">
          <p className="text-xs text-muted-foreground">
            {t('teamLine', { team: project.teamName, owners: project.ownerCount })}
            {project.teamRole ? ` ${t('teamRole', { role: project.teamRole })}` : ''}
          </p>
          {!m ? (
            <p className="text-sm text-muted-foreground">{t('noAccess')}</p>
          ) : m.role === 'owner' ? (
            <p className="text-sm text-muted-foreground">{t('ownerHasAll')}</p>
          ) : !catalog ? null : draft ? (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">{t('customHint')}</p>
              <div className="overflow-x-auto">
                <GodAccessMatrixEditor
                  catalog={catalog}
                  value={draft}
                  onChange={setDraft}
                  disabled={busy}
                />
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void savePermissions()} disabled={busy}>
                  {t('savePermissions')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
                  {t('cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto">
                <PermissionMatrix catalog={catalog} permissions={m.permissions} />
              </div>
              {!scim && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDraft(matrixFromCatalog(catalog, m.permissions))}
                >
                  {t('customize')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
