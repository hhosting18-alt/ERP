import { request } from '@/lib/api/core/client';

// A project's Social Media workspace (a Postiz organization the api provisions).

export type SocialMediaStatus =
  'PENDING' | 'PROVISIONING' | 'ACTIVE' | 'FAILED' | 'DISABLED' | 'ARCHIVED';

export interface ProjectSocialMedia {
  configured: boolean;
  enabled: boolean;
  status: SocialMediaStatus | null;
  pending: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  canOpen: boolean;
  canManage: boolean;
}

export interface SocialMediaProject {
  key: string;
  name: string;
  canOpen: boolean;
}

export interface SocialMediaMember {
  userId: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'USER';
  synced: boolean;
}

export const getSocialMediaMembers = (projectKey: string) =>
  request<SocialMediaMember[]>(`/projects/${encodeURIComponent(projectKey)}/social-media/members`);

export const getSocialMediaProjects = () => request<SocialMediaProject[]>('/social-media/projects');

export const getProjectSocialMedia = (projectKey: string) =>
  request<ProjectSocialMedia>(`/projects/${encodeURIComponent(projectKey)}/social-media`);

export const setProjectSocialMedia = (projectKey: string, enabled: boolean) =>
  request<ProjectSocialMedia>(`/projects/${encodeURIComponent(projectKey)}/social-media`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });

// Sets the Postiz organization cookie and answers the URL that starts the sign-in.
export const launchSocialMedia = (projectKey: string) =>
  request<{ url: string }>(`/projects/${encodeURIComponent(projectKey)}/social-media/launch`, {
    method: 'POST',
  });
