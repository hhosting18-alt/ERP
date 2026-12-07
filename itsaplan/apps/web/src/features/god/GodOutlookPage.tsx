'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import type { InstanceOutlookSettings } from '@/lib/api/endpoints/outlook';
import SettingsCard from '@/components/common/page/SettingsCard';
import CopyableValue from '@/components/common/page/CopyableValue';
import EnabledSwitch from '@/components/common/inputs/EnabledSwitch';
import SecretInput from '@/components/common/inputs/SecretInput';
import SettingsSection from '@/components/common/page/SettingsSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import GodSectionPage from './components/GodSectionPage';
import GodSettingsGate from './components/GodSettingsGate';
import {
  useInstanceOutlookSettingsQuery,
  useUpdateInstanceOutlookSettings,
} from './services/god.service';

// The Microsoft Entra app registration the Outlook calendar sync signs users in
// through. The administrator registers one app for the instance and pastes its
// tenant, client id and client secret here; people then connect their own mailbox
// from their account page.

export default function GodOutlookPage() {
  const query = useInstanceOutlookSettingsQuery();

  return (
    <GodSettingsGate slug="outlook" data={query.data}>
      {(settings) => <OutlookForm settings={settings} />}
    </GodSettingsGate>
  );
}

function OutlookForm({ settings }: { settings: InstanceOutlookSettings }) {
  const t = useTranslations('god.outlook');
  const tCommon = useTranslations('common');
  const update = useUpdateInstanceOutlookSettings();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [tenantId, setTenantId] = useState(settings.tenantId);
  const [clientId, setClientId] = useState(settings.clientId);
  const [clientSecret, setClientSecret] = useState('');

  const hasSecret = settings.hasClientSecret || clientSecret.length > 0;
  const complete = tenantId.trim().length > 0 && clientId.trim().length > 0 && hasSecret;
  const dirty =
    enabled !== settings.enabled ||
    tenantId !== settings.tenantId ||
    clientId !== settings.clientId ||
    clientSecret.length > 0;

  async function save() {
    try {
      await update.mutateAsync({
        enabled: enabled && complete,
        tenantId,
        clientId,
        ...(clientSecret.length > 0 ? { clientSecret } : {}),
      });
      setClientSecret('');
      toast.success(t('saved'));
    } catch {
      // The failure already surfaced through the global mutation error toast.
    }
  }

  return (
    <GodSectionPage
      slug="outlook"
      actions={
        <Button size="sm" onClick={() => void save()} disabled={!dirty || update.isPending}>
          {update.isPending ? tCommon('saving') : tCommon('save')}
        </Button>
      }
    >
      <SettingsSection
        title={t('app')}
        description={t(complete ? 'appConfigured' : 'appMissing')}
        action={
          <EnabledSwitch
            checked={enabled}
            onChange={setEnabled}
            disabled={update.isPending || !complete}
          />
        }
      >
        <SettingsCard className="space-y-6 p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="outlook-tenant-id">{t('tenantId')}</Label>
              <Input
                id="outlook-tenant-id"
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                placeholder="00000000-0000-0000-0000-000000000000"
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">{t('tenantIdHint')}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="outlook-client-id">{t('clientId')}</Label>
              <Input
                id="outlook-client-id"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="00000000-0000-0000-0000-000000000000"
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">{t('clientIdHint')}</p>
            </div>
          </div>

          <div className="space-y-1.5 sm:max-w-md">
            <Label htmlFor="outlook-client-secret">{t('clientSecret')}</Label>
            <SecretInput
              id="outlook-client-secret"
              value={clientSecret}
              onChange={setClientSecret}
              hasStored={settings.hasClientSecret}
              placeholder="•••••••••••"
            />
            <p className="text-xs text-muted-foreground">{t('clientSecretHint')}</p>
          </div>

          <CopyableValue
            title={t('redirectUri')}
            value={settings.redirectUri}
            hint={t('redirectUriHint')}
            copyLabel={t('copyRedirectUri')}
          />

          <div className="space-y-1 border-t border-border/60 pt-4">
            <div className="text-sm font-medium">{t('permissions')}</div>
            <p className="font-mono text-xs">Calendars.ReadWrite · User.Read · offline_access</p>
            <p className="text-xs text-muted-foreground">{t('permissionsHint')}</p>
          </div>
        </SettingsCard>
      </SettingsSection>
    </GodSectionPage>
  );
}
