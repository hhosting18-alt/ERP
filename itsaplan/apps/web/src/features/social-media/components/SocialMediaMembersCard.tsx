'use client';

import { useTranslations } from 'next-intl';
import { useSocialMediaMembersQuery } from '../services/socialMedia.service';

// Who the project's roles give access. Access is changed through roles, so this is
// a read-out; a caller who may not read the member list sees nothing here.
export default function SocialMediaMembersCard({ projectKey }: { projectKey: string }) {
  const t = useTranslations('socialMedia');
  const { data } = useSocialMediaMembersQuery(projectKey);
  if (!data) return null;

  return (
    <section className="space-y-3 rounded-lg border p-5">
      <div>
        <h2 className="text-base font-medium">{t('accessTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('accessDescription')}</p>
      </div>
      {data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('accessEmpty')}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {data.map((m) => (
            <li
              key={m.userId}
              className="flex items-center justify-between gap-4 px-4 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium" dir="auto">
                  {m.name}
                </p>
                <p className="truncate text-xs text-muted-foreground">{m.email}</p>
              </div>
              <div className="flex shrink-0 gap-3 text-xs text-muted-foreground">
                <span>{m.role === 'ADMIN' ? t('roleAdmin') : t('roleUser')}</span>
                <span>{m.synced ? t('synced') : t('notSynced')}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
