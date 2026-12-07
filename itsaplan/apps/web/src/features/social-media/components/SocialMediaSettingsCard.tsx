'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import type { ProjectSocialMedia } from '@/lib/api/endpoints/socialMedia';
import { useSetProjectSocialMedia } from '../services/socialMedia.service';

export default function SocialMediaSettingsCard({
  projectKey,
  state,
}: {
  projectKey: string;
  state: ProjectSocialMedia;
}) {
  const t = useTranslations('socialMedia');
  const update = useSetProjectSocialMedia(projectKey);

  return (
    <section className="space-y-3 rounded-lg border p-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-medium">{t('settingTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('settingDescription')}</p>
        </div>
        {state.canManage ? (
          <Switch
            checked={state.enabled}
            disabled={update.isPending}
            onCheckedChange={(enabled) =>
              update.mutate(enabled, {
                onSuccess: () => toast.success(enabled ? t('enabledToast') : t('disabledToast')),
              })
            }
            aria-label={t('settingTitle')}
          />
        ) : (
          <span className="text-sm font-medium">{state.enabled ? t('on') : t('off')}</span>
        )}
      </div>
      {!state.canManage && <p className="text-xs text-muted-foreground">{t('whoCanChange')}</p>}
      {state.status && (
        <p className="text-xs text-muted-foreground">
          {t('status', { status: state.status })}
          {state.pending && ` · ${t('pending')}`}
        </p>
      )}
      {state.lastError && <p className="text-xs text-destructive">{state.lastError}</p>}
    </section>
  );
}
