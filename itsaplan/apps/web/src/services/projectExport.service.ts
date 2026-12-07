import { useQuery } from '@tanstack/react-query';
import { getProjectExportAccess } from '@/lib/api/endpoints/projectExport';

// Whether the Export projects button shows. The server decides (admin, HR, team
// owners, workspace owners) from the database on every call. The answer is never
// kept: it is asked again whenever the dashboard opens or the tab gets focus, and
// every 20 seconds while the dashboard is open, so someone promoted to HR or owner
// gets the button without signing out or reloading (project-export-access.patch).
export const PROJECT_EXPORT_ACCESS_KEY = ['project-export', 'access'] as const;

export function useProjectExportAccessQuery(projectKey: string | null | undefined) {
  return useQuery({
    queryKey: [...PROJECT_EXPORT_ACCESS_KEY, projectKey],
    queryFn: () => getProjectExportAccess(projectKey!),
    enabled: !!projectKey,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: 20_000,
    // Keep showing the last answer during a refetch, so the button does not flicker.
    placeholderData: (previous) => previous,
  });
}
