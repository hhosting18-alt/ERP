import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createIssue,
  deleteIssue,
  updateIssue,
  type IssuePatch,
} from '@/lib/api/endpoints/issues';
import {
  type DashboardPreference,
  type SimpleDashboardData,
  type SimpleItemPatch,
  type SimpleScope,
  getDashboardPreference,
  getSimpleDashboard,
  getSimpleSubtasks,
  setDashboardPreference,
  updateSimpleItem,
} from '@/lib/api/endpoints/simpleDashboard';
import { qk } from '@/services/queryKeys';

const SIMPLE_KEY = qk.simpleDashboard;
// Every list the dashboard has loaded (one per project and scope). Card edits patch
// all of them, since the same card can show in the team and the all-teams list.
const LIST_KEY = [...SIMPLE_KEY, 'list'] as const;
const listKey = (projectKey: string, scope: SimpleScope) => [...LIST_KEY, projectKey, scope] as const;
const prefKey = (projectKey: string) => ['dashboard-preference', projectKey] as const;
const subtasksKey = (issueId: number) => [...SIMPLE_KEY, 'subtasks', issueId] as const;

export function useSimpleDashboardQuery(projectKey: string | undefined, scope: SimpleScope) {
  return useQuery({
    queryKey: listKey(projectKey ?? '', scope),
    queryFn: () => getSimpleDashboard(projectKey!, scope),
    enabled: !!projectKey,
    // Keep the current cards on screen while the other scope loads.
    placeholderData: (prev) => prev,
  });
}

// Card edits apply to the cache at once and are reconciled with the server reply, so
// a drag between columns or a toggle in a picker never waits on the network.
export function useUpdateSimpleItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ issueId, patch }: { issueId: number; patch: SimpleItemPatch }) =>
      updateSimpleItem(issueId, patch),
    onMutate: async ({ issueId, patch }) => {
      await qc.cancelQueries({ queryKey: LIST_KEY });
      const previous = qc.getQueriesData<SimpleDashboardData>({ queryKey: LIST_KEY });
      qc.setQueriesData<SimpleDashboardData>({ queryKey: LIST_KEY }, (prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((i) => (i.id === issueId ? { ...i, ...patch } : i)),
            }
          : prev,
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      for (const [key, data] of ctx?.previous ?? []) qc.setQueryData(key, data);
    },
    onSuccess: (updated) => {
      qc.setQueriesData<SimpleDashboardData>({ queryKey: LIST_KEY }, (prev) =>
        prev
          ? { ...prev, items: prev.items.map((i) => (i.id === updated.id ? updated : i)) }
          : prev,
      );
      // The same work item shows on its workspace's boards and views.
      void qc.invalidateQueries({ queryKey: qk.project(updated.workspaceKey) });
    },
  });
}

export function useSimpleSubtasksQuery(issueId: number) {
  return useQuery({ queryKey: subtasksKey(issueId), queryFn: () => getSimpleSubtasks(issueId) });
}

// Subtask writes use the regular issue endpoints. Each refreshes the panel's list,
// the cards' subtask counts and the workspace's own boards.
export function useSimpleSubtaskMutations(parentId: number, workspaceKey: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: SIMPLE_KEY });
    void qc.invalidateQueries({ queryKey: qk.project(workspaceKey) });
  };
  const create = useMutation({
    mutationFn: (input: { title: string; columnId: number; workerUserIds?: string[] }) =>
      createIssue(workspaceKey, { ...input, parentId }),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: IssuePatch }) => updateIssue(id, patch),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: number) => deleteIssue(id),
    onSuccess: refresh,
  });
  return { create, update, remove };
}

export function useDashboardPreferenceQuery(projectKey: string | null) {
  return useQuery({
    queryKey: prefKey(projectKey ?? ''),
    queryFn: () => getDashboardPreference(projectKey!),
    enabled: projectKey != null,
  });
}

export function useSetDashboardPreference(projectKey: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<DashboardPreference>) => setDashboardPreference(projectKey!, patch),
    onSuccess: (next) => {
      if (projectKey) qc.setQueryData(prefKey(projectKey), next);
    },
  });
}

