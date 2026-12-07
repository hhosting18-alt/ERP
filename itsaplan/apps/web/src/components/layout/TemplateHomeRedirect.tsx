'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useProjectTemplateQuery } from '@/services/templates.service';
import { dashboardsPath } from '@/utils/paths';

// The project root for a project installed from a template with its own navigation:
// such a template is a dashboard first, so the root lands on Dashboards instead of
// the work items board. Renders its children (the board) for every other project,
// and nothing while the template is still being read so the board does not flash.
export default function TemplateHomeRedirect({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const params = useParams<{ projectKey: string }>();
  const projectKey = params?.projectKey ?? null;
  const { data: installation, isPending } = useProjectTemplateQuery(projectKey);
  const templateHome = !!installation?.navigation;

  useEffect(() => {
    // The query carries a pending ?new=issue request on to the dashboard.
    if (templateHome && projectKey)
      router.replace(dashboardsPath(projectKey) + window.location.search);
  }, [templateHome, projectKey, router]);

  if (projectKey && (isPending || templateHome)) return null;
  return <>{children}</>;
}
