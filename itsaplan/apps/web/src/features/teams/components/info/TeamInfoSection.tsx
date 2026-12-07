'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { TeamBillingSection } from '@/cloud';
import type { SidebarLayout, Team } from '@/lib/api/endpoints/teams';
import { useSession } from '@/lib/auth-client';
import ConfirmDialog from '@/components/common/overlay/ConfirmDialog';
import SidebarLayoutPicker from '../SidebarLayoutPicker';
import { formatDate } from '@/utils/dates';
import { useRenameTeam, useSetTeamSidebarLayout, useTeam } from '@/services/teams.service';
import SectionPageView from '@/components/common/page/SectionPageView';
import SettingsCard from '@/components/common/page/SettingsCard';
import SettingsSection from '@/components/common/page/SettingsSection';
import SectionPageSkeleton from '@/components/common/skeleton/SectionPageSkeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import TeamLeadsSection from './TeamLeadsSection';
import TeamLeaveDialog from './TeamLeaveDialog';

// Leaving is offered only where the API allows it: the last owner has nobody to hand
// the team over to, and a membership a provisioned group granted ends at the identity
// provider.
function canLeave(team: Team): boolean {
  if (team.role === 'owner' && team.ownerCount === 1) return false;
  return !(team.source === 'scim' && team.role === 'member');
}

// The team itself: the name its owner edits here, the caller's rank in it, and the
// way out of it. Everything it shows comes with the team list.
export default function TeamInfoSection({ teamId }: { teamId: number }) {
  const t = useTranslations('teams.info');
  const tSection = useTranslations('teams.sections.info');
  const tManage = useTranslations('teams.manage');
  const tCommon = useTranslations('common');
  const team = useTeam(teamId);
  const renameTeam = useRenameTeam();
  const [draft, setDraft] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const tSidebar = useTranslations('teams.sidebar');
  const setSidebar = useSetTeamSidebarLayout();
  const [pendingLayout, setPendingLayout] = useState<SidebarLayout | null>(null);
  // The session can be filled before hydration; read the admin role after mount so
  // server and client render the same thing first.
  const { data: session } = useSession();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const isAdmin = mounted && session?.user.role === 'god';

  if (!team) return <SectionPageSkeleton rows={3} />;
  // Zescorp: the sidebar is the owner's or the instance admin's to change.
  const canChangeSidebar = team.role === 'owner' || isAdmin;

  async function applySidebar(layout: SidebarLayout) {
    const res = await setSidebar.mutateAsync({ teamId, sidebarLayout: layout });
    setPendingLayout(null);
    toast.success(
      res.projectsSetUp.length
        ? tSidebar('savedSetUp', { projects: res.projectsSetUp.join(', ') })
        : tSidebar('saved'),
    );
  }

  const name = draft ?? team.name;
  const isOwner = team.role === 'owner';
  const trimmed = name.trim();
  const canSave = trimmed !== '' && trimmed !== team.name && !renameTeam.isPending;

  async function save() {
    await renameTeam.mutateAsync({ teamId, name: trimmed });
    setDraft(null);
    toast.success(t('saved'));
  }

  return (
    <SectionPageView
      title={tSection('title')}
      description={tSection('description')}
      actions={
        isOwner ? (
          <Button size="sm" className="h-8" disabled={!canSave} onClick={() => void save()}>
            {tCommon('save')}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-10">
        <SettingsSection title={t('team')} description={t('teamHint')}>
          <SettingsCard className="space-y-4 p-4">
            {isOwner ? (
              <div className="space-y-1.5">
                <Label htmlFor="team-name">{tCommon('name')}</Label>
                <Input id="team-name" value={name} onChange={(e) => setDraft(e.target.value)} />
              </div>
            ) : (
              <div className="flex items-center justify-between gap-4">
                <Label>{tCommon('name')}</Label>
                <span className="text-sm text-muted-foreground">{team.name}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-4">
              <Label>{t('role')}</Label>
              <Badge variant="secondary" className="font-normal">
                {tManage(`roles.${team.role}`)}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label>{t('created')}</Label>
              <span className="text-sm text-muted-foreground">{formatDate(team.createdAt)}</span>
            </div>
          </SettingsCard>
        </SettingsSection>

        <SettingsSection title={tSidebar('label')} description={tSidebar('settingsHint')}>
          <SettingsCard className="p-4">
            {canChangeSidebar ? (
              <SidebarLayoutPicker
                value={team.sidebarLayout}
                disabled={setSidebar.isPending}
                onChange={(next) => next !== team.sidebarLayout && setPendingLayout(next)}
              />
            ) : (
              <div className="flex items-center justify-between gap-4">
                <Label>{tSidebar('label')}</Label>
                <span className="text-sm text-muted-foreground">
                  {tSidebar(`${team.sidebarLayout}.name`)}
                </span>
              </div>
            )}
          </SettingsCard>
        </SettingsSection>

        <TeamLeadsSection teamId={teamId} />

        <TeamBillingSection teamId={teamId} />

        {canLeave(team) && (
          <SettingsSection
            title={tManage('leaveAction')}
            description={t('leaveHint')}
            action={
              <Button variant="outline" size="sm" className="h-8" onClick={() => setLeaving(true)}>
                {tManage('leaveAction')}
              </Button>
            }
          />
        )}
      </div>

      {leaving && <TeamLeaveDialog team={team} onClose={() => setLeaving(false)} />}
      {pendingLayout && (
        <ConfirmDialog
          title={tSidebar('confirmTitle', { name: tSidebar(`${pendingLayout}.name`) })}
          confirmLabel={tSidebar('confirm')}
          confirmDisabled={setSidebar.isPending}
          onConfirm={() => applySidebar(pendingLayout)}
          onClose={() => setPendingLayout(null)}
        >
          <p className="text-sm text-muted-foreground">
            {tSidebar(pendingLayout === 'agency' ? 'confirmAgency' : 'confirmStandard')}
          </p>
        </ConfirmDialog>
      )}
    </SectionPageView>
  );
}
