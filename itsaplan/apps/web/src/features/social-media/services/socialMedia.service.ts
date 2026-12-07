'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getProjectSocialMedia,
  getSocialMediaMembers,
  getSocialMediaProjects,
  launchSocialMedia,
  setProjectSocialMedia,
} from '@/lib/api/endpoints/socialMedia';

const keys = {
  projects: ['social-media', 'projects'] as const,
  project: (projectKey: string) => ['social-media', 'project', projectKey] as const,
  members: (projectKey: string) => ['social-media', 'members', projectKey] as const,
};

// Answers 403 for a caller who may not read the member list; the page then shows
// no list rather than an error.
export function useSocialMediaMembersQuery(projectKey: string) {
  return useQuery({
    queryKey: keys.members(projectKey),
    queryFn: () => getSocialMediaMembers(projectKey),
    retry: false,
    meta: { suppressErrorToast: true },
  });
}

export function useSocialMediaProjectsQuery() {
  return useQuery({ queryKey: keys.projects, queryFn: getSocialMediaProjects });
}

// Polls while a change is on its way to Postiz, so the screen shows when it arrived.
export function useProjectSocialMediaQuery(projectKey: string) {
  return useQuery({
    queryKey: keys.project(projectKey),
    queryFn: () => getProjectSocialMedia(projectKey),
    refetchInterval: (query) => (query.state.data?.pending ? 3000 : false),
  });
}

export function useSetProjectSocialMedia(projectKey: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => setProjectSocialMedia(projectKey, enabled),
    onSuccess: (data) => qc.setQueryData(keys.project(projectKey), data),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.projects });
      void qc.invalidateQueries({ queryKey: keys.members(projectKey) });
    },
  });
}

// Answers the URL to open; the caller sends the tab it opened there (a new tab, so
// the ERP stays open). Nothing in the ERP changes afterwards.
export function useLaunchSocialMedia() {
  return useMutation({
    mutationFn: (projectKey: string) => launchSocialMedia(projectKey),
  });
}
