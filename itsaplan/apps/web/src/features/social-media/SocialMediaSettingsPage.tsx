'use client';

import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { settingsSection } from '@/utils/settingsSections';
import { useSettingsSectionText } from '@/hooks/useSectionLabels';
import SectionPageView from '@/components/common/page/SectionPageView';
import RequirePermission from '@/components/common/permissions/RequirePermission';
import SocialMediaSettingsCard from './components/SocialMediaSettingsCard';
import SocialMediaMembersCard from './components/SocialMediaMembersCard';
import { useProjectSocialMediaQuery } from './services/socialMedia.service';

const section = settingsSection('social-media');

// Settings → Social Media (/project/:projectKey/settings/social-media).
export default function SocialMediaSettingsPage() {
  const t = useTranslations('socialMedia');
  const sectionText = useSettingsSectionText()(section.slug);
  const { projectKey } = useParams<{ projectKey: string }>();
  const { data } = useProjectSocialMediaQuery(projectKey);

  return (
    <SectionPageView title={sectionText.label} description={sectionText.description}>
      <RequirePermission resource={section.resource} action="read">
        <div className="space-y-6">
          {data && !data.configured && (
            <p className="text-sm text-muted-foreground">{t('notConfigured')}</p>
          )}
          {data?.configured && <SocialMediaSettingsCard projectKey={projectKey} state={data} />}
          <SocialMediaMembersCard projectKey={projectKey} />
        </div>
      </RequirePermission>
    </SectionPageView>
  );
}
