import { useQuery } from '@tanstack/react-query';
import { getProjectTemplate } from '@/lib/api/endpoints/templates';
import { qk } from '@/services/queryKeys';

// The template a project was installed from, or null for a project created without
// one. Read by the sidebar to swap in the template's own navigation.
export function useProjectTemplateQuery(projectKey: string | null) {
  return useQuery({
    queryKey: qk.projectTemplate(projectKey ?? ''),
    queryFn: () => getProjectTemplate(projectKey!),
    enabled: projectKey != null,
    select: (data) => data.installation,
    staleTime: 5 * 60 * 1000,
  });
}
