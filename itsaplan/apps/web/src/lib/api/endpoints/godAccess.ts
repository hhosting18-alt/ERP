import { request } from '@/lib/api/core/client';
import type { Permissions } from '@/lib/api/endpoints/roles';

// Admin access (Zescorp, admin-access.patch): god mode's direct control over who can
// reach what. Served by apps/api/src/modules/god-access; the instance admin only.

export type AccessLevel = 'none' | 'member' | 'owner';

export interface AccessRole {
  id: number;
  name: string;
  isDefault: boolean;
  personal: boolean;
  permissions: Permissions;
}

export interface AccessProject {
  projectId: number;
  projectKey: string;
  projectName: string;
  teamId: number;
  teamName: string;
  pricingTeam: boolean;
  teamRole: string | null;
  ownerCount: number;
  membership: {
    role: 'owner' | 'member';
    roleId: number | null;
    roleName: string | null;
    source: string;
    permissions: Permissions;
  } | null;
  roles: AccessRole[];
}

export interface AccessOverview {
  user: { id: string; name: string; email: string; role: string; isAgent: boolean };
  features: { pricing_engine: boolean; pricing_studio: boolean };
  projects: AccessProject[];
}

export interface BulkResult {
  changed: number;
  skipped: string[];
}

const base = (userId: string) => `/god/access/users/${encodeURIComponent(userId)}`;

export const getAccess = (userId: string) => request<AccessOverview>(base(userId));

export const setProjectAccess = (
  userId: string,
  projectId: number,
  access: AccessLevel,
  roleId?: number | null,
) =>
  request<AccessOverview>(`${base(userId)}/projects/${projectId}`, {
    method: 'PUT',
    body: JSON.stringify(roleId === undefined ? { access } : { access, roleId }),
  });

export const setPersonalPermissions = (
  userId: string,
  projectId: number,
  permissions: Permissions,
) =>
  request<AccessOverview>(`${base(userId)}/projects/${projectId}/permissions`, {
    method: 'PUT',
    body: JSON.stringify({ permissions }),
  });

export const setFeatures = (userId: string, features: Partial<AccessOverview['features']>) =>
  request<AccessOverview>(`${base(userId)}/features`, {
    method: 'PUT',
    body: JSON.stringify(features),
  });

export const copyAccess = (userId: string, fromUserId: string, mode: 'add' | 'replace') =>
  request<BulkResult>(`${base(userId)}/copy`, {
    method: 'POST',
    body: JSON.stringify({ fromUserId, mode }),
  });

export const addToAllProjects = (userId: string, access: 'owner' | 'member') =>
  request<BulkResult>(`${base(userId)}/all-projects`, {
    method: 'POST',
    body: JSON.stringify({ access }),
  });

export const setUserPassword = (userId: string, password?: string) =>
  request<{ password: string | null }>(`${base(userId)}/password`, {
    method: 'POST',
    body: JSON.stringify(password ? { password } : {}),
  });

export const createPerson = (input: { name: string; email: string; password?: string }) =>
  request<{ userId: string; password: string | null }>('/god/access/people', {
    method: 'POST',
    body: JSON.stringify(input),
  });

// Timesheet viewing (payments-timesheet-viewers.patch): whose timesheets a person can
// read on top of what their role gives them.
export interface TimesheetViewing {
  userId: string;
  seesEveryone: boolean;
  subjectUserIds: string[];
}

export const getTimesheetViewing = (userId: string) =>
  request<TimesheetViewing>(`${base(userId)}/timesheet-viewing`);

export const setTimesheetViewing = (userId: string, subjectUserIds: string[]) =>
  request<TimesheetViewing>(`${base(userId)}/timesheet-viewing`, {
    method: 'PUT',
    body: JSON.stringify({ subjectUserIds }),
  });

// The god-mode Pricing engine page (pricing-access.patch).
export interface PricingAccessPerson {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: string;
  active: boolean;
  engine: boolean;
  studio: boolean;
}

export interface PricingAccessList {
  teams: string[];
  people: PricingAccessPerson[];
}

export const getPricingAccess = () => request<PricingAccessList>('/god/access/pricing-engine');

export const setPricingAccess = (userId: string, change: { engine?: boolean; studio?: boolean }) =>
  request<PricingAccessPerson>(`/god/access/pricing-engine/${userId}`, {
    method: 'PUT',
    body: JSON.stringify(change),
  });
