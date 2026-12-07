'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { SocialMediaProject } from '@/lib/api/endpoints/socialMedia';
import { socialMediaPath } from '@/utils/paths';

export default function SocialMediaProjectList({ projects }: { projects: SocialMediaProject[] }) {
  const t = useTranslations('socialMedia');
  if (projects.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('noProjects')}</p>;
  }
  return (
    <ul className="divide-y rounded-lg border">
      {projects.map((p) => (
        <li key={p.key}>
          <Link
            href={socialMediaPath(p.key)}
            className="flex items-center justify-between px-4 py-3 text-sm hover:bg-muted"
          >
            <span className="font-medium">{p.name}</span>
            <span className="text-muted-foreground">
              {p.canOpen ? t('ready') : t('settingUpShort')}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
