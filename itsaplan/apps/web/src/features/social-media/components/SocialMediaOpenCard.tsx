'use client';

import { useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ProjectSocialMedia } from '@/lib/api/endpoints/socialMedia';
import { useLaunchSocialMedia } from '../services/socialMedia.service';

export default function SocialMediaOpenCard({
  projectKey,
  state,
}: {
  projectKey: string;
  state: ProjectSocialMedia;
}) {
  const t = useTranslations('socialMedia');
  const launch = useLaunchSocialMedia();

  // Social Media opens in a new tab. The tab is opened inside the click handler:
  // one opened after the request resolves is outside the user gesture and the
  // browser blocks it. It is closed again if the launch fails (the error, e.g.
  // "Social Media is not responding", shows as a toast here). The reference to this
  // page is dropped so Postiz cannot reach back into the ERP tab.
  async function open() {
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const { url } = await launch.mutateAsync(projectKey);
      if (tab) tab.location.replace(url);
      else window.location.assign(url); // popups blocked: open here instead
    } catch {
      tab?.close();
      // Shown by the global mutation error toast.
    }
  }

  let message: string | null = null;
  if (!state.enabled) message = t('disabled');
  else if (!state.canOpen) message = state.status === 'FAILED' ? t('failed') : t('settingUp');

  return (
    <section className="space-y-3 rounded-lg border p-5">
      <h2 className="text-base font-medium">{t('openTitle')}</h2>
      <p className="text-sm text-muted-foreground">{message ?? t('openDescription')}</p>
      {state.enabled && (
        <Button
          onClick={() => void open()}
          disabled={!state.canOpen || launch.isPending}
        >
          <ExternalLink className="size-4" />
          {launch.isPending ? t('opening') : t('open')}
        </Button>
      )}
    </section>
  );
}
