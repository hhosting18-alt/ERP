import {
  account,
  aiAgent,
  db,
  project,
  projectColumn,
  projectMember,
  session,
  team,
  teamMember,
  teamRole,
  user,
  userFeatureGrant,
  USER_FEATURES,
  type UserFeature,
} from '@repo/db';
import { and, asc, eq, sql } from 'drizzle-orm';
import { auth, generateUsername } from '@repo/auth';
import { HttpError } from '#shared/lib';
import {
  defaultMemberPermissions,
  fullPermissions,
  normalizePermissions,
  type Permissions,
} from '#shared/permissions';
import { assertTeamSeatFree, insertOwnedTeam } from '#modules/teams/service';
import { isPricingTeam } from '#modules/pricing-engine/service';
import { userFeatures } from './features';

// Admin access (Zescorp, admin-access.patch): the instance admin's direct control over
// who can reach what, from god mode, without invites.
//
// - Put anyone in any project, as owner or member on any role of the project's team,
//   or take them out. Joining a project puts them in its team as a plain member;
//   leaving the last project of a team takes that plain membership away again.
// - Give one person their own permission matrix in a project: a role of the team
//   named "Personal · <email>", created, updated and cleaned up here.
// - Per-person feature switches (user_feature_grant), e.g. the Pricing engine's
//   Studio setup.
// - Copy one person's access onto another, add someone to every project at once, and
//   create an account for someone who has not signed up yet.
//
// The rules the project screens keep are kept here too: a project never loses its
// last owner, an AI agent is never an owner, and SCIM-managed memberships are left to
// the identity provider.

export const PERSONAL_PREFIX = 'Personal · ';
export const personalRoleName = (email: string) => `${PERSONAL_PREFIX}${email}`;

export type AccessLevel = 'none' | 'member' | 'owner';

export interface AccessRole {
  id: number;
  name: string;
  isDefault: boolean;
  personal: boolean;
  permissions: Permissions;
}

export interface AccessMembership {
  role: 'owner' | 'member';
  roleId: number | null;
  roleName: string | null;
  source: string;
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
  membership: AccessMembership | null;
  roles: AccessRole[];
}

export interface AccessOverview {
  user: { id: string; name: string; email: string; role: string; isAgent: boolean };
  features: Record<UserFeature, boolean>;
  projects: AccessProject[];
}

// ---------- reading ----------

async function requireTarget(userId: string) {
  const [row] = await db
    .select({ id: user.id, name: user.name, email: user.email, role: user.role })
    .from(user)
    .where(eq(user.id, userId));
  if (!row) throw new HttpError(404, 'User not found');
  const [agent] = await db
    .select({ id: aiAgent.id })
    .from(aiAgent)
    .where(eq(aiAgent.userId, userId));
  return { ...row, role: row.role ?? 'user', isAgent: !!agent };
}

async function requireProject(projectId: number) {
  const [row] = await db
    .select({ id: project.id, key: project.key, teamId: project.teamId })
    .from(project)
    .where(eq(project.id, projectId));
  if (!row) throw new HttpError(404, 'Project not found');
  return row;
}

export async function getAccessOverview(userId: string): Promise<AccessOverview> {
  const target = await requireTarget(userId);
  const [projects, roles, memberships, teamMemberships, owners, features] = await Promise.all([
    db
      .select({
        projectId: project.id,
        projectKey: project.key,
        projectName: project.name,
        teamId: team.id,
        teamName: team.name,
      })
      .from(project)
      .innerJoin(team, eq(team.id, project.teamId))
      .orderBy(asc(project.name)),
    db
      .select({
        id: teamRole.id,
        teamId: teamRole.teamId,
        name: teamRole.name,
        isDefault: teamRole.isDefault,
        permissions: teamRole.permissions,
      })
      .from(teamRole)
      .orderBy(asc(teamRole.name)),
    db
      .select({
        projectId: projectMember.projectId,
        role: projectMember.role,
        roleId: projectMember.roleId,
        source: projectMember.source,
      })
      .from(projectMember)
      .where(eq(projectMember.userId, userId)),
    db
      .select({ teamId: teamMember.teamId, role: teamMember.role })
      .from(teamMember)
      .where(eq(teamMember.userId, userId)),
    db
      .select({ projectId: projectMember.projectId, n: sql<number>`count(*)::int` })
      .from(projectMember)
      .where(eq(projectMember.role, 'owner'))
      .groupBy(projectMember.projectId),
    userFeatures(userId),
  ]);

  const rolesByTeam = new Map<number, AccessRole[]>();
  const roleById = new Map<number, (typeof roles)[number]>();
  for (const r of roles) {
    roleById.set(r.id, r);
    // Another person's personal role is theirs alone, so it is not offered here.
    const personal = r.name.startsWith(PERSONAL_PREFIX);
    if (personal && r.name !== personalRoleName(target.email)) continue;
    const list = rolesByTeam.get(r.teamId) ?? [];
    list.push({
      id: r.id,
      name: r.name,
      isDefault: r.isDefault,
      personal,
      permissions: normalizePermissions(r.permissions),
    });
    rolesByTeam.set(r.teamId, list);
  }
  const memberOf = new Map(memberships.map((m) => [m.projectId, m]));
  const teamRoleOf = new Map(teamMemberships.map((m) => [m.teamId, m.role]));
  const ownerCount = new Map(owners.map((o) => [o.projectId, o.n]));

  return {
    user: {
      id: target.id,
      name: target.name,
      email: target.email,
      role: target.role,
      isAgent: target.isAgent,
    },
    features,
    projects: projects.map((p) => {
      const teamRoles = rolesByTeam.get(p.teamId) ?? [];
      const m = memberOf.get(p.projectId);
      let membership: AccessMembership | null = null;
      if (m) {
        const owner = m.role === 'owner';
        const role = m.roleId != null ? roleById.get(m.roleId) : undefined;
        const fallback = teamRoles.find((r) => r.isDefault);
        membership = {
          role: owner ? 'owner' : 'member',
          roleId: owner ? null : (m.roleId ?? null),
          roleName: owner ? null : (role?.name ?? fallback?.name ?? null),
          source: m.source,
          permissions: owner
            ? fullPermissions()
            : role
              ? normalizePermissions(role.permissions)
              : (fallback?.permissions ?? defaultMemberPermissions()),
        };
      }
      return {
        ...p,
        pricingTeam: isPricingTeam(p.teamName),
        teamRole: teamRoleOf.get(p.teamId) ?? null,
        ownerCount: ownerCount.get(p.projectId) ?? 0,
        membership,
        roles: teamRoles,
      };
    }),
  };
}

// ---------- project access ----------

async function countOwners(projectId: number): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(projectMember)
    .where(and(eq(projectMember.projectId, projectId), eq(projectMember.role, 'owner')));
  return row?.n ?? 0;
}

async function roleOfTeam(teamId: number, roleId: number) {
  const [row] = await db
    .select({ id: teamRole.id, name: teamRole.name })
    .from(teamRole)
    .where(and(eq(teamRole.id, roleId), eq(teamRole.teamId, teamId)));
  return row ?? null;
}

async function defaultRoleId(teamId: number): Promise<number | null> {
  const [row] = await db
    .select({ id: teamRole.id })
    .from(teamRole)
    .where(and(eq(teamRole.teamId, teamId), eq(teamRole.isDefault, true)));
  return row?.id ?? null;
}

// A personal role nobody uses any more is removed, so the team's role list does not
// collect them.
async function dropPersonalRoleIfUnused(teamId: number, roleId: number | null) {
  if (roleId == null) return;
  const [role] = await db
    .select({ name: teamRole.name })
    .from(teamRole)
    .where(and(eq(teamRole.id, roleId), eq(teamRole.teamId, teamId)));
  if (!role || !role.name.startsWith(PERSONAL_PREFIX)) return;
  const [used] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(projectMember)
    .where(eq(projectMember.roleId, roleId));
  if ((used?.n ?? 0) > 0) return;
  await db.delete(teamRole).where(and(eq(teamRole.id, roleId), eq(teamRole.teamId, teamId)));
}

// Joining a project needs a seat in its team; a plain member row is enough. A higher
// rank already held is left as it is.
async function ensureTeamMember(teamId: number, userId: string) {
  const [row] = await db
    .select({ role: teamMember.role })
    .from(teamMember)
    .where(and(eq(teamMember.teamId, teamId), eq(teamMember.userId, userId)));
  if (row) return;
  await assertTeamSeatFree(teamId);
  await db.insert(teamMember).values({ teamId, userId, role: 'member' }).onConflictDoNothing();
}

// After leaving a project: a plain team member with no project of the team left
// leaves the team too, so they stop seeing it. Owners and managers stay.
async function releaseTeamIfIdle(teamId: number, userId: string) {
  const [row] = await db
    .select({ role: teamMember.role, source: teamMember.source })
    .from(teamMember)
    .where(and(eq(teamMember.teamId, teamId), eq(teamMember.userId, userId)));
  if (!row || row.role !== 'member' || row.source === 'scim') return;
  const [left] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(projectMember)
    .innerJoin(project, eq(project.id, projectMember.projectId))
    .where(and(eq(projectMember.userId, userId), eq(project.teamId, teamId)));
  if ((left?.n ?? 0) > 0) return;
  await db
    .delete(teamMember)
    .where(and(eq(teamMember.teamId, teamId), eq(teamMember.userId, userId)));
}

export async function setProjectAccess(
  userId: string,
  projectId: number,
  access: AccessLevel,
  roleId?: number | null,
): Promise<void> {
  const target = await requireTarget(userId);
  const p = await requireProject(projectId);
  const [existing] = await db
    .select({
      role: projectMember.role,
      roleId: projectMember.roleId,
      source: projectMember.source,
    })
    .from(projectMember)
    .where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, userId)));

  if (existing?.source === 'scim')
    throw new HttpError(409, `${p.key}: this membership is managed by SCIM`);

  if (access === 'none') {
    if (!existing) return;
    if (existing.role === 'owner' && (await countOwners(projectId)) <= 1)
      throw new HttpError(
        409,
        `${p.key}: this is the project's only owner. Add another owner first.`,
      );
    await db.transaction(async (tx) => {
      await tx
        .delete(projectMember)
        .where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, userId)));
      await tx
        .update(projectColumn)
        .set({ autoAssignUserId: null })
        .where(
          and(eq(projectColumn.projectId, projectId), eq(projectColumn.autoAssignUserId, userId)),
        );
    });
    await dropPersonalRoleIfUnused(p.teamId, existing.roleId);
    await releaseTeamIfIdle(p.teamId, userId);
    return;
  }

  if (access === 'owner' && target.isAgent)
    throw new HttpError(400, 'An AI agent cannot be a project owner');
  if (existing?.role === 'owner' && access === 'member' && (await countOwners(projectId)) <= 1)
    throw new HttpError(
      409,
      `${p.key}: this is the project's only owner. Add another owner first.`,
    );

  let nextRoleId: number | null = null;
  if (access === 'member') {
    if (roleId != null) {
      if (!(await roleOfTeam(p.teamId, roleId)))
        throw new HttpError(400, "That role does not belong to this project's team");
      nextRoleId = roleId;
    } else if (roleId === undefined && existing?.role === 'member' && existing.roleId != null) {
      nextRoleId = existing.roleId;
    } else {
      nextRoleId = await defaultRoleId(p.teamId);
    }
  }

  await ensureTeamMember(p.teamId, userId);
  await db
    .insert(projectMember)
    .values({ projectId, userId, role: access, roleId: nextRoleId })
    .onConflictDoUpdate({
      target: [projectMember.projectId, projectMember.userId],
      set: { role: access, roleId: nextRoleId },
    });
  if (existing && existing.roleId !== nextRoleId)
    await dropPersonalRoleIfUnused(p.teamId, existing.roleId);
}

// Gives one member their own matrix in a project: their personal role in its team,
// created or rewritten, and assigned. An owner has everything, so it is refused.
export async function setPersonalPermissions(
  userId: string,
  projectId: number,
  permissions: unknown,
): Promise<void> {
  const target = await requireTarget(userId);
  const p = await requireProject(projectId);
  const [m] = await db
    .select({
      role: projectMember.role,
      roleId: projectMember.roleId,
      source: projectMember.source,
    })
    .from(projectMember)
    .where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, userId)));
  if (!m) throw new HttpError(400, `${p.key}: give them access to the project first`);
  if (m.role === 'owner')
    throw new HttpError(400, `${p.key}: an owner already has every permission`);
  if (m.source === 'scim') throw new HttpError(409, `${p.key}: this membership is managed by SCIM`);
  const roleId = await upsertPersonalRole(p.teamId, target.email, permissions);
  await db
    .update(projectMember)
    .set({ roleId })
    .where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, userId)));
  if (m.roleId !== roleId) await dropPersonalRoleIfUnused(p.teamId, m.roleId);
}

async function upsertPersonalRole(teamId: number, email: string, permissions: unknown) {
  const name = personalRoleName(email);
  const perms = normalizePermissions(permissions);
  const [found] = await db
    .select({ id: teamRole.id })
    .from(teamRole)
    .where(and(eq(teamRole.teamId, teamId), eq(teamRole.name, name)));
  if (found) {
    await db.update(teamRole).set({ permissions: perms }).where(eq(teamRole.id, found.id));
    return found.id;
  }
  const [row] = await db
    .insert(teamRole)
    .values({ teamId, name, isDefault: false, permissions: perms })
    .returning({ id: teamRole.id });
  return row!.id;
}

// ---------- features ----------

export async function setFeatures(
  userId: string,
  features: Partial<Record<UserFeature, boolean>>,
  grantedBy: string,
): Promise<void> {
  await requireTarget(userId);
  // The Studio setup lives inside the engine (pricing-access.patch): turning the
  // Studio on turns the engine on, and turning the engine off turns the Studio off.
  const wanted = { ...features };
  if (wanted.pricing_studio === true) wanted.pricing_engine = true;
  if (wanted.pricing_engine === false) wanted.pricing_studio = false;
  for (const f of USER_FEATURES) {
    const on = wanted[f];
    if (on === undefined) continue;
    if (on)
      await db
        .insert(userFeatureGrant)
        .values({ userId, feature: f, grantedBy })
        .onConflictDoNothing();
    else
      await db
        .delete(userFeatureGrant)
        .where(and(eq(userFeatureGrant.userId, userId), eq(userFeatureGrant.feature, f)));
  }
}

// ---------- bulk ----------

export interface BulkResult {
  changed: number;
  skipped: string[];
}

async function attempt(out: BulkResult, fn: () => Promise<void>) {
  try {
    await fn();
    out.changed++;
  } catch (err) {
    out.skipped.push(err instanceof Error ? err.message : String(err));
  }
}

// Puts someone in every project at once. As owner, a member is raised to owner; as
// member, an existing membership is left as it is.
export async function addToAllProjects(
  userId: string,
  level: 'owner' | 'member',
): Promise<BulkResult> {
  await requireTarget(userId);
  const out: BulkResult = { changed: 0, skipped: [] };
  const projects = await db.select({ id: project.id }).from(project);
  const mine = await db
    .select({ projectId: projectMember.projectId, role: projectMember.role })
    .from(projectMember)
    .where(eq(projectMember.userId, userId));
  const have = new Map(mine.map((m) => [m.projectId, m.role]));
  for (const p of projects) {
    const cur = have.get(p.id);
    if (cur === 'owner' || (cur && level === 'member')) continue;
    await attempt(out, () => setProjectAccess(userId, p.id, level));
  }
  return out;
}

// Copies one person's access onto another: every project membership with the same
// standing, the same team role (a personal role is copied as the target's own
// personal role with the same matrix), and the feature switches. "replace" also takes
// the target out of the projects the source is not in.
export async function copyAccess(
  targetId: string,
  sourceId: string,
  mode: 'add' | 'replace',
  grantedBy: string,
): Promise<BulkResult> {
  if (targetId === sourceId) throw new HttpError(400, 'Pick a different person to copy from');
  const target = await requireTarget(targetId);
  await requireTarget(sourceId);
  const out: BulkResult = { changed: 0, skipped: [] };
  const source = await db
    .select({
      projectId: projectMember.projectId,
      role: projectMember.role,
      roleId: projectMember.roleId,
      teamId: project.teamId,
      roleName: teamRole.name,
      rolePermissions: teamRole.permissions,
    })
    .from(projectMember)
    .innerJoin(project, eq(project.id, projectMember.projectId))
    .leftJoin(teamRole, eq(teamRole.id, projectMember.roleId))
    .where(eq(projectMember.userId, sourceId));

  for (const s of source) {
    const level: 'owner' | 'member' = s.role === 'owner' ? 'owner' : 'member';
    const personal = !!s.roleName?.startsWith(PERSONAL_PREFIX);
    await attempt(out, async () => {
      if (level === 'owner' && target.isAgent)
        throw new HttpError(400, 'An AI agent cannot be a project owner');
      if (personal) {
        await setProjectAccess(targetId, s.projectId, 'member', null);
        await setPersonalPermissions(targetId, s.projectId, s.rolePermissions);
      } else {
        await setProjectAccess(
          targetId,
          s.projectId,
          level,
          level === 'member' ? s.roleId : undefined,
        );
      }
    });
  }

  if (mode === 'replace') {
    const keep = new Set(source.map((s) => s.projectId));
    const extra = await db
      .select({ projectId: projectMember.projectId })
      .from(projectMember)
      .where(eq(projectMember.userId, targetId));
    for (const e of extra) {
      if (keep.has(e.projectId)) continue;
      await attempt(out, () => setProjectAccess(targetId, e.projectId, 'none'));
    }
  }

  const feats = await userFeatures(sourceId);
  if (mode === 'replace') await setFeatures(targetId, feats, grantedBy);
  else
    await setFeatures(
      targetId,
      Object.fromEntries(Object.entries(feats).filter(([, on]) => on)) as Partial<
        Record<UserFeature, boolean>
      >,
      grantedBy,
    );
  return out;
}

// ---------- people ----------

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
function generatePassword(length = 14): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => PASSWORD_ALPHABET[b % PASSWORD_ALPHABET.length]).join('');
}

// Creates an account for someone who has not signed up, ready to sign in with a
// password: confirmed address, their own team (as a sign-up gets), a password sign-in.
// Without a password one is generated and returned once. Bypasses the registration
// setting on purpose: the admin is the one creating it.
export async function createPerson(input: {
  name: string;
  email: string;
  password?: string;
}): Promise<{ userId: string; password: string | null }> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim() || email.split('@')[0]!;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new HttpError(400, 'Enter a valid email address');
  const [clash] = await db
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.email}) = ${email}`);
  if (clash) throw new HttpError(409, 'An account with this email already exists');
  const chosen = input.password?.trim() ?? '';
  if (chosen && chosen.length < 8)
    throw new HttpError(400, 'The password needs at least 8 characters');
  const password = chosen || generatePassword();
  const hash = await (await auth.$context).password.hash(password);
  const username = await generateUsername(email);
  const id = crypto.randomUUID();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(user).values({
      id,
      email,
      name,
      emailVerified: true,
      role: 'user',
      username,
      displayUsername: username,
    });
    await insertOwnedTeam(tx, username, id);
    await tx.insert(account).values({
      id: crypto.randomUUID(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password: hash,
      createdAt: now,
      updatedAt: now,
    });
  });
  return { userId: id, password: chosen ? null : password };
}

// Sets a new password for anyone, and ends their open sessions. Adds a password
// sign-in to an account that only had Google or a passkey.
export async function setPassword(
  userId: string,
  password?: string,
): Promise<{ password: string | null }> {
  const target = await requireTarget(userId);
  if (target.isAgent) throw new HttpError(400, 'An AI agent has no password');
  const chosen = password?.trim() ?? '';
  if (chosen && chosen.length < 8)
    throw new HttpError(400, 'The password needs at least 8 characters');
  const next = chosen || generatePassword();
  const hash = await (await auth.$context).password.hash(next);
  const now = new Date();
  const updated = await db
    .update(account)
    .set({ password: hash, updatedAt: now })
    .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
    .returning({ id: account.id });
  if (updated.length === 0)
    await db.insert(account).values({
      id: crypto.randomUUID(),
      accountId: userId,
      providerId: 'credential',
      userId,
      password: hash,
      createdAt: now,
      updatedAt: now,
    });
  await db.delete(session).where(eq(session.userId, userId));
  return { password: chosen ? null : next };
}
