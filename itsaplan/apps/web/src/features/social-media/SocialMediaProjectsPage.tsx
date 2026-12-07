'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import SocialMediaProjectList from './components/SocialMediaProjectList';
import { useSocialMediaProjectsQuery } from './services/socialMedia.service';

// /social-media-access: where the web app and the sign-in send a user who may not
// open /social-media, and the list of projects whose workspace they can open.
export default function SocialMediaProjectsPage() {
  const t = useTranslations('socialMedia');
  const error = useSearchParams().get('error');
  const { data } = useSocialMediaProjectsQuery();

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-6 py-12">
      <div>
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('pickProject')}</p>
      </div>
      {error === 'not_configured' && (
        <p className="text-sm text-destructive">{t('notConfiguredShort')}</p>
      )}
      {error && error !== 'not_configured' && (
        <p className="text-sm text-destructive">{t('noAccess')}</p>
      )}
      {data && <SocialMediaProjectList projects={data} />}
    </main>
  );
}
