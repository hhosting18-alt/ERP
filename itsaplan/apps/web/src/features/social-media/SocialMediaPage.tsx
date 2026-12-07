'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import SectionPageView from '@/components/common/page/SectionPageView';
import { settingsPath } from '@/utils/paths';
import SocialMediaOpenCard from './components/SocialMediaOpenCard';
import { useProjectSocialMediaQuery } from './services/socialMedia.service';

// The project's Social Media entry. Access and the permission are checked by the
// api on every call; this page only shows what the api answers.
export default function SocialMediaPage() {
  const t = useTranslations('socialMedia');
  const { projectKey } = useParams<{ projectKey: string }>();
  const { data, error } = useProjectSocialMediaQuery(projectKey);

  return (
    <SectionPageView title={t('title')} description={t('description')}>
      <div className="space-y-6">
        {error && <p className="text-sm text-destructive">{error.message}</p>}
        {data && !data.configured && (
          <p className="text-sm text-muted-foreground">{t('notConfigured')}</p>
        )}
        {data?.configured && <SocialMediaOpenCard projectKey={projectKey} state={data} />}
        {data?.canManage && (
          <Link
            href={settingsPath(projectKey, 'social-media')}
            className="text-sm underline underline-offset-4"
          >
            {t('settingsLink')}
          </Link>
        )}
      </div>
    </SectionPageView>
  );
}
