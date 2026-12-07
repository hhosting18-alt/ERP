import { request } from '@/lib/api/core/client';

// The Simple Dashboard (Zescorp): work items of the "Project" type (Assist Tech,
// Paakashaala, ...) for the team the dashboard is open in, or for all teams (admin,
// HR, team owners). Served by apps/api/src/modules/simple-dashboard.

export type SimpleScope = 'team' | 'all';

export type SimpleStateType =
  | 'pitch'
  | 'backlog'
  | 'unstarted'
  | 'started'
  | 'completed'
  | 'canceled';
export type SimplePriority = 'urgent' | 'high' | 'medium' | 'low';

export interface SimpleDashboardPerson {
  userId: string;
  name: string;
  image: string | null;
}

export interface SimpleDashboardItem {
  id: number;
  sequenceNumber: number;
  title: string;
  workspaceId: number;
  workspaceKey: string;
  columnId: number | null;
  stateName: string;
  stateType: SimpleStateType;
  stateColor: string;
  priority: string | null;
  startDate: string | null;
  dueDate: string | null;
  assignerUserIds: string[];
  workerUserIds: string[];
  subtasksDone: number;
  subtasksTotal: number;
  // 0..100, typed in by hand; null until someone sets it.
  progress: number | null;
  // When someone pressed Paid on the card, or null.
  paidAt: string | null;
  updatedAt: string;
}

export interface SimpleDashboardWorkspace {
  id: number;
  key: string;
  name: string;
  teamName: string;
  projectTypeId: number | null;
  columns: { id: number; name: string; stateType: SimpleStateType; color: string }[];
  members: SimpleDashboardPerson[];
  canEdit: boolean;
  canCreate: boolean;
  // False when shown only through the All teams view: read-only, pages not linked.
  isMember: boolean;
}

export interface SimpleDashboardData {
  items: SimpleDashboardItem[];
  workspaces: SimpleDashboardWorkspace[];
  // The scope the server applied; "team" when "all" is not allowed for the caller.
  scope: SimpleScope;
  canSeeAllTeams: boolean;
  teamName: string;
}

export interface SimpleItemPatch {
  title?: string;
  columnId?: number;
  priority?: SimplePriority | null;
  startDate?: string | null;
  dueDate?: string | null;
  assignerUserIds?: string[];
  workerUserIds?: string[];
  progress?: number | null;
  paid?: boolean;
}

// One open subtask of a card, as the details panel lists it. Created, edited and
// deleted through the regular issue endpoints.
export interface SimpleSubtask {
  id: number;
  sequenceNumber: number;
  title: string;
  columnId: number;
  stateType: SimpleStateType;
  stateName: string;
  stateColor: string;
  dueDate: string | null;
  assignedByUserId: string | null;
  workerUserIds: string[];
}

export interface DashboardPreference {
  homeDashboardId: number | null;
  hiddenDashboardIds: number[];
  simpleDashboardInSidebar: boolean;
  simpleDashboardScope: SimpleScope;
}

export const getSimpleDashboard = (projectKey: string, scope: SimpleScope) =>
  request<SimpleDashboardData>(
    `/simple-dashboard?${new URLSearchParams({ project: projectKey, scope })}`,
  );

export const updateSimpleItem = (issueId: number, patch: SimpleItemPatch) =>
  request<SimpleDashboardItem>(`/simple-dashboard/items/${issueId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });

export const getSimpleSubtasks = (issueId: number) =>
  request<SimpleSubtask[]>(`/simple-dashboard/items/${issueId}/subtasks`);

export const getDashboardPreference = (projectKey: string) =>
  request<DashboardPreference>(`/projects/${projectKey}/dashboards/preferences`);

export const setDashboardPreference = (projectKey: string, patch: Partial<DashboardPreference>) =>
  request<DashboardPreference>(`/projects/${projectKey}/dashboards/preferences`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
