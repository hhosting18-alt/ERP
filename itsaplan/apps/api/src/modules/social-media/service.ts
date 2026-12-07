import { db } from '@repo/db';
import { projectSocialMedia, socialMediaUser } from '@repo/db/schema';
import { and, eq, sql } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import { socialMediaConfig, type SocialMediaConfig } from './config';
import type { PostizMember } from './postiz-client';

export type SocialMediaStatus =
  'PENDING' | 'PROVISIONING' | 'ACTIVE' | 'FAILED' | 'DISABLED' | 'ARCHIVED';

export function requireConfig(): SocialMediaConfig {
  const config = socialMediaConfig();
  if (!config) throw new HttpError(503, 'Social Media is not configured on this instance');
  return config;
}

// Who the project's Postiz organization holds: members with social_media.read on
// their role (the team default when they carry none), or owners, who bypass the
// matrix. Agent bot users and deactivated accounts are left out. Admin in Postiz is
// an owner or a holder of social_media.edit.
export async function desiredMembers(projectId: number): Promise<PostizMember[]> {
  const rows = (await db.execute(sql`
    SELECT u.id, u.email, u.name,
           (pm.role = 'owner'
             OR coalesce((tr.permissions -> 'social_media' ->> 'edit')::boolean, false)) AS admin
      FROM project_member pm
      JOIN "user" u ON u.id = pm.user_id
      JOIN project p ON p.id = pm.project_id
      LEFT JOIN team_role tr ON tr.id = coalesce(
        pm.role_id,
        (SELECT d.id FROM team_role d WHERE d.team_id = p.team_id AND d.is_default))
     WHERE pm.project_id = ${projectId}
       AND u.active IS NOT FALSE
       AND NOT EXISTS (SELECT 1 FROM ai_agent a WHERE a.user_id = u.id)
       AND (pm.role = 'owner'
             OR coalesce((tr.permissions -> 'social_media' ->> 'read')::boolean, false))
     ORDER BY u.id
  `)) as unknown as { id: string; email: string; name: string; admin: boolean }[];
  return rows.map((r) => ({
    subject: r.id,
    email: r.email.toLowerCase(),
    name: r.name,
    role: r.admin ? 'ADMIN' : 'USER',
  }));
}

export interface ProjectSocialMediaDto {
  configured: boolean;
  enabled: boolean;
  status: SocialMediaStatus | null;
  // A change is waiting to reach Postiz.
  pending: boolean;
  lastSyncedAt: string | null;
  // Only for callers who manage the setting.
  lastError: string | null;
  // The caller can open the workspace right now.
  canOpen: boolean;
  // The caller may turn the integration on or off.
  canManage: boolean;
}

export async function getProjectSocialMedia(
  projectId: number,
  userId: string,
  canManage: boolean,
): Promise<ProjectSocialMediaDto> {
  const [row] = await db
    .select()
    .from(projectSocialMedia)
    .where(eq(projectSocialMedia.projectId, projectId));
  const configured = socialMediaConfig() != null;
  if (!row) {
    return {
      configured,
      enabled: false,
      status: null,
      pending: false,
      lastSyncedAt: null,
      lastError: null,
      canOpen: false,
      canManage,
    };
  }
  const pending = row.syncedAt == null || row.syncRequestedAt > row.syncedAt;
  return {
    configured,
    enabled: row.enabled,
    status: row.status as SocialMediaStatus,
    pending,
    lastSyncedAt: row.syncedAt?.toISOString() ?? null,
    lastError: canManage ? row.lastError : null,
    canOpen:
      configured && row.status === 'ACTIVE' && row.enabled && row.syncedMemberIds.includes(userId),
    canManage,
  };
}

// Records the requested state and marks the project due. The Postiz call itself is
// made by the sync, so an unreachable Postiz never fails this request.
export async function setProjectSocialMedia(projectId: number, enabled: boolean): Promise<void> {
  await db
    .insert(projectSocialMedia)
    .values({ projectId, enabled })
    .onConflictDoUpdate({
      target: projectSocialMedia.projectId,
      set: {
        enabled,
        syncRequestedAt: sql`now()`,
        nextAttemptAt: sql`now()`,
        attempts: 0,
        updatedAt: sql`now()`,
      },
    });
}

export interface LaunchableProject {
  key: string;
  name: string;
  canOpen: boolean;
}

// The projects whose Social Media workspace the user may use: member with the
// permission and the project's integration enabled. canOpen is false while the
// user's access has not reached Postiz yet.
export async function listSocialMediaProjects(userId: string): Promise<LaunchableProject[]> {
  const rows = (await db.execute(sql`
    SELECT p.key, p.name,
           (psm.status = 'ACTIVE' AND ${userId} = ANY(psm.synced_member_ids)) AS "canOpen"
      FROM project_social_media psm
      JOIN project p ON p.id = psm.project_id
      JOIN project_member pm ON pm.project_id = p.id AND pm.user_id = ${userId}
      LEFT JOIN team_role tr ON tr.id = coalesce(
        pm.role_id,
        (SELECT d.id FROM team_role d WHERE d.team_id = p.team_id AND d.is_default))
     WHERE psm.enabled
       AND (pm.role = 'owner'
             OR coalesce((tr.permissions -> 'social_media' ->> 'read')::boolean, false))
     ORDER BY p.name
  `)) as unknown as LaunchableProject[];
  return rows.map((r) => ({ key: r.key, name: r.name, canOpen: r.canOpen === true }));
}

// The Postiz organization the user opens for this project. Access to the project and
// the permission were asserted by the route guard; this checks that Postiz already
// holds the user there.
export async function launchTarget(
  projectId: number,
  userId: string,
): Promise<{ organizationId: string } | null> {
  const [row] = await db
    .select({
      organizationId: projectSocialMedia.postizOrganizationId,
      status: projectSocialMedia.status,
      enabled: projectSocialMedia.enabled,
      members: projectSocialMedia.syncedMemberIds,
      postizUserId: socialMediaUser.postizUserId,
    })
    .from(projectSocialMedia)
    .leftJoin(socialMediaUser, eq(socialMediaUser.erpUserId, userId))
    .where(eq(projectSocialMedia.projectId, projectId));
  if (!row || !row.enabled)
    throw new HttpError(
      409,
      'Social Media is not enabled for this project',
      'SOCIAL_MEDIA_DISABLED',
    );
  if (row.status !== 'ACTIVE' || !row.members.includes(userId) || !row.postizUserId) return null;
  return { organizationId: row.organizationId };
}

export interface SocialMediaMemberDto {
  userId: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'USER';
  synced: boolean;
}

// Who the project's roles give Social Media access, as the settings page lists them.
export async function listSocialMediaMembers(projectId: number): Promise<SocialMediaMemberDto[]> {
  const members = await desiredMembers(projectId);
  const [row] = await db
    .select({ synced: projectSocialMedia.syncedMemberIds, status: projectSocialMedia.status })
    .from(projectSocialMedia)
    .where(eq(projectSocialMedia.projectId, projectId));
  const synced = new Set(row?.status === 'ACTIVE' ? row.synced : []);
  return members.map((m) => ({
    userId: m.subject,
    name: m.name,
    email: m.email,
    role: m.role,
    synced: synced.has(m.subject),
  }));
}

// Whether the user is currently a member of at least one active Postiz organization
// the ERP manages. The OAuth provider signs in no one else, which is what keeps an
// ERP account without Social Media access from registering itself in Postiz.
export async function hasActiveSocialMediaAccess(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ one: sql<number>`1` })
    .from(projectSocialMedia)
    .innerJoin(socialMediaUser, eq(socialMediaUser.erpUserId, userId))
    .where(
      and(
        eq(projectSocialMedia.status, 'ACTIVE'),
        eq(projectSocialMedia.enabled, true),
        sql`${userId} = ANY(${projectSocialMedia.syncedMemberIds})`,
      ),
    )
    .limit(1);
  return row != null;
}
