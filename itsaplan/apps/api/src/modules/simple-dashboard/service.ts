import {
  db,
  aiAgent,
  customField,
  issue,
  issueAssigner,
  issueFieldValue,
  issueType,
  issueWorker,
  project,
  projectColumn,
  projectDashboard,
  projectMember,
  team,
  teamMember,
  user,
  userDashboardPreference,
} from '@repo/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { HttpError, iso, num } from '#shared/lib';
import { getProjectByKey, listProjects } from '#modules/projects/service';
import { getMemberContext } from '#modules/members/service';
import { STATE_TYPE_ORDER } from '#modules/columns/service';
import { setIssueFieldValue, setIssuePaid, updateIssue } from '#modules/issues/service';

// The Simple Dashboard (Zescorp): the company's projects are work items of the
// "Project" type (Assist Tech, Paakashaala, House of Apakah, ...) inside the
// ERP workspaces (Agency, Technologies).
//
// What it lists depends on the scope (migration 0137, simple-dashboard-scope.patch):
//   team  the team that owns the workspace the dashboard is open in. Everyone sees
//         the workspaces of that team they are a member of; an owner of the team, the
//         instance admin (god) and HR see every workspace of the team.
//   all   every team. The instance admin and HR see the whole instance; team owners
//         see every team they own plus their own memberships; anyone who is in
//         workspaces of two or more teams (a newly made project owner included) sees
//         their own memberships across those teams (all-teams-multi-team.patch).
//         Anyone else asking for it gets the team scope back.
// Cards from a workspace the viewer is not a member of are read-only: edits keep
// going through the regular membership-guarded issue routes.

const PROJECT_TYPE = 'project';
const PROGRESS_FIELD = 'progress';

type StateType = 'pitch' | 'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled';

export interface SimpleItem {
  id: number;
  sequenceNumber: number;
  title: string;
  workspaceId: number;
  workspaceKey: string;
  columnId: number | null;
  stateName: string;
  stateType: StateType;
  stateColor: string;
  priority: string | null;
  startDate: string | null;
  dueDate: string | null;
  assignerUserIds: string[];
  workerUserIds: string[];
  subtasksDone: number;
  subtasksTotal: number;
  progress: number | null;
  paidAt: string | null;
  updatedAt: string;
}

export interface SimpleWorkspace {
  id: number;
  key: string;
  name: string;
  teamName: string;
  projectTypeId: number | null;
  columns: { id: number; name: string; stateType: StateType; color: string }[];
  members: { userId: string; name: string; image: string | null }[];
  canEdit: boolean;
  canCreate: boolean;
  // False for a workspace shown only through the All teams view (HR, admin, a team
  // owner): its cards are read-only and its pages are not linked.
  isMember: boolean;
}

export type SimpleScope = 'team' | 'all';
export const SIMPLE_SCOPES = ['team', 'all'] as const;

// Instance roles that see every team on the Simple Dashboard. "god" is the instance
// admin; "hr" is set in god mode, Users.
const INSTANCE_WIDE_ROLES = new Set(['god', 'hr']);

// How far the viewer reaches past their own memberships. Read from the database
// rather than the session, so a role changed in god mode applies on the next load.
export interface ViewerReach {
  instanceWide: boolean;
  // Teams the viewer owns that have at least one project. Every account owns a
  // personal team from sign-up, so an empty one does not count as running a team.
  ownedTeamIds: number[];
}

export async function viewerReach(userId: string): Promise<ViewerReach> {
  const [roleRows, owned] = await Promise.all([
    db.select({ role: user.role }).from(user).where(eq(user.id, userId)),
    db
      .selectDistinct({ teamId: teamMember.teamId })
      .from(teamMember)
      .innerJoin(project, eq(project.teamId, teamMember.teamId))
      .where(and(eq(teamMember.userId, userId), eq(teamMember.role, 'owner'))),
  ]);
  return {
    instanceWide: INSTANCE_WIDE_ROLES.has(roleRows[0]?.role ?? 'user'),
    ownedTeamIds: owned.map((r) => r.teamId),
  };
}

// memberTeamCount: how many different teams own a workspace the viewer is in, as a
// project owner or a member. Two or more means All teams has something more to show,
// so the switch is offered. It never widens access: such a viewer sees only their own
// memberships. Project owners count whatever their rank in the team, because an
// invite can make someone a project owner while they stay a plain team member
// (all-teams-multi-team.patch).
export function canSeeAllTeams(reach: ViewerReach, memberTeamCount = 0): boolean {
  return reach.instanceWide || reach.ownedTeamIds.length > 0 || memberTeamCount >= 2;
}

// Whether the viewer may read the cards of a team without being a member of its
// workspaces: the instance admin, HR, or an owner of that team.
function overseesTeam(reach: ViewerReach, teamId: number): boolean {
  return reach.instanceWide || reach.ownedTeamIds.includes(teamId);
}

// Read access to one card's details (its subtasks) for the Simple Dashboard: a member
// with work item read, or someone who oversees the workspace's team. Throws 403.
export async function assertCanViewSimpleItem(userId: string, projectId: number): Promise<void> {
  const ctx = await getMemberContext(projectId, userId);
  if (ctx && (ctx.role === 'owner' || ctx.permissions.work_items?.read)) return;
  const [row] = await db
    .select({ teamId: project.teamId })
    .from(project)
    .where(eq(project.id, projectId));
  if (row && overseesTeam(await viewerReach(userId), row.teamId)) return;
  throw new HttpError(403, 'You do not have access to this project');
}

function asState(v: string | null): StateType {
  return v === 'pitch' ||
    v === 'backlog' ||
    v === 'started' ||
    v === 'completed' ||
    v === 'canceled'
    ? v
    : 'unstarted';
}

function clampProgress(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

// The "Progress" number field of each workspace's Project type, when it has one.
async function progressFields(typeIds: number[]): Promise<Map<number, number>> {
  if (typeIds.length === 0) return new Map();
  const rows = await db
    .select({ id: customField.id, typeId: customField.issueTypeId, projectId: customField.projectId })
    .from(customField)
    .where(
      and(
        inArray(customField.issueTypeId, typeIds),
        eq(customField.fieldType, 'number'),
        sql`lower(${customField.name}) = ${PROGRESS_FIELD}`,
      ),
    );
  return new Map(rows.map((r) => [r.projectId, r.id]));
}

// A workspace on the dashboard: the caller's membership when they have one, or a
// read-only entry for a workspace they only oversee.
interface ScopedProject {
  id: number;
  key: string;
  name: string;
  teamId: number;
  teamName: string;
  isMember: boolean;
  owner: boolean;
  canRead: boolean;
  canEdit: boolean;
  canCreate: boolean;
}

export async function listSimpleDashboard(
  userId: string,
  projectKey: string,
  requested: SimpleScope = 'team',
) {
  const current = await getProjectByKey(projectKey);
  if (!current) throw new HttpError(404, `Project '${projectKey}' not found`);
  const memberships = await listProjects(userId, { withPermissions: true });
  // The dashboard lives inside a project, so the caller has to be in that one.
  if (!memberships.some((p) => p.id === current.id))
    throw new HttpError(403, 'You do not have access to this project');

  const reach = await viewerReach(userId);
  const memberTeamCount = new Set(memberships.map((p) => p.teamId)).size;
  const allowed = canSeeAllTeams(reach, memberTeamCount);
  const scope: SimpleScope = requested === 'all' && allowed ? 'all' : 'team';

  const scoped = new Map<number, ScopedProject>();
  for (const p of memberships) {
    if (scope === 'team' && p.teamId !== current.teamId) continue;
    const owner = p.role === 'owner';
    scoped.set(p.id, {
      id: p.id,
      key: p.key,
      name: p.name,
      teamId: p.teamId,
      teamName: p.teamName,
      isMember: true,
      owner,
      canRead: owner || !!p.permissions?.work_items?.read,
      canEdit: owner || !!p.permissions?.work_items?.edit,
      canCreate: owner || !!p.permissions?.work_items?.create,
    });
  }
  // Workspaces the caller oversees without being a member: the rest of the current
  // team (team scope), or of every team they may see (all scope). Read-only.
  const overseenTeams =
    scope === 'team'
      ? overseesTeam(reach, current.teamId)
        ? [current.teamId]
        : []
      : reach.instanceWide
        ? null // every team
        : reach.ownedTeamIds;
  if (overseenTeams === null || overseenTeams.length > 0) {
    const extra = await db
      .select({ id: project.id, key: project.key, name: project.name, teamId: project.teamId, teamName: team.name })
      .from(project)
      .innerJoin(team, eq(team.id, project.teamId))
      .where(overseenTeams === null ? undefined : inArray(project.teamId, overseenTeams))
      .orderBy(project.key);
    for (const p of extra) {
      if (scoped.has(p.id)) continue;
      scoped.set(p.id, {
        ...p,
        isMember: false,
        owner: false,
        canRead: true,
        canEdit: false,
        canCreate: false,
      });
    }
  }

  const projects = [...scoped.values()].sort((a, b) => a.key.localeCompare(b.key));
  const ids = projects.map((p) => p.id);
  const meta = { scope, canSeeAllTeams: allowed, teamName: current.teamName };
  if (ids.length === 0)
    return { items: [] as SimpleItem[], workspaces: [] as SimpleWorkspace[], ...meta };

  const [types, columns, memberRows] = await Promise.all([
    db
      .select({ id: issueType.id, projectId: issueType.projectId })
      .from(issueType)
      .where(and(inArray(issueType.projectId, ids), sql`lower(${issueType.name}) = ${PROJECT_TYPE}`)),
    db
      .select({
        id: projectColumn.id,
        projectId: projectColumn.projectId,
        name: projectColumn.name,
        stateType: projectColumn.stateType,
        color: projectColumn.color,
        position: projectColumn.position,
      })
      .from(projectColumn)
      .where(inArray(projectColumn.projectId, ids))
      .orderBy(STATE_TYPE_ORDER, projectColumn.position),
    db
      .select({
        projectId: projectMember.projectId,
        userId: projectMember.userId,
        name: user.name,
        image: user.image,
      })
      .from(projectMember)
      .innerJoin(user, eq(user.id, projectMember.userId))
      .leftJoin(aiAgent, eq(aiAgent.userId, projectMember.userId))
      .where(and(inArray(projectMember.projectId, ids), isNull(aiAgent.id)))
      .orderBy(user.name),
  ]);
  const typeByProject = new Map(types.map((t) => [t.projectId, t.id]));
  const typeIds = types.map((t) => t.id);
  const fieldByProject = await progressFields(typeIds);

  const workspaces: SimpleWorkspace[] = projects.map((p) => {
    return {
      id: p.id,
      key: p.key,
      name: p.name,
      teamName: p.teamName,
      projectTypeId: typeByProject.get(p.id) ?? null,
      columns: columns
        .filter((c) => c.projectId === p.id)
        .map((c) => ({ id: c.id, name: c.name, stateType: asState(c.stateType), color: c.color })),
      members: memberRows
        .filter((m) => m.projectId === p.id)
        .map((m) => ({ userId: m.userId, name: m.name, image: m.image })),
      canEdit: p.canEdit,
      canCreate: p.canCreate,
      isMember: p.isMember,
    };
  });
  // A workspace the caller cannot read work items in shows no cards.
  const readable = projects.filter((p) => p.canRead).map((p) => p.id);

  const items = typeIds.length && readable.length ? await loadItems(typeIds, readable, fieldByProject) : [];
  const keyById = new Map(projects.map((p) => [p.id, p.key]));
  return {
    items: items.map((i) => ({ ...i, workspaceKey: keyById.get(i.workspaceId) ?? '' })),
    workspaces,
    ...meta,
  };
}

async function loadItems(
  typeIds: number[],
  projectIds: number[],
  fieldByProject: Map<number, number>,
  onlyIssueId?: number,
): Promise<SimpleItem[]> {
  const where = [
    inArray(issue.typeId, typeIds),
    inArray(issue.projectId, projectIds),
    isNull(issue.archivedAt),
    isNull(issue.parentId),
  ];
  if (onlyIssueId != null) where.push(eq(issue.id, onlyIssueId));
  const rows = await db
    .select({
      id: issue.id,
      projectId: issue.projectId,
      sequenceNumber: issue.sequenceNumber,
      title: issue.title,
      columnId: issue.columnId,
      stateName: projectColumn.name,
      stateType: projectColumn.stateType,
      stateColor: projectColumn.color,
      priority: issue.priority,
      startDate: issue.startDate,
      dueDate: issue.dueDate,
      assignedByUserId: issue.assignedByUserId,
      manualProgress: issue.progress,
      paidAt: issue.paidAt,
      updatedAt: issue.updatedAt,
    })
    .from(issue)
    .leftJoin(projectColumn, eq(projectColumn.id, issue.columnId))
    .where(and(...where))
    .orderBy(issue.projectId, issue.sequenceNumber);
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [];

  const [assigners, workers, subtasks, fieldValues] = await Promise.all([
    db
      .select({ issueId: issueAssigner.issueId, userId: issueAssigner.userId })
      .from(issueAssigner)
      .where(inArray(issueAssigner.issueId, ids))
      .orderBy(issueAssigner.position, issueAssigner.createdAt),
    db
      .select({ issueId: issueWorker.issueId, userId: issueWorker.userId })
      .from(issueWorker)
      .where(inArray(issueWorker.issueId, ids))
      .orderBy(issueWorker.position, issueWorker.createdAt),
    db
      .select({
        parentId: issue.parentId,
        total: sql<string>`count(*) filter (where coalesce(${projectColumn.stateType}, 'unstarted') <> 'canceled')`,
        done: sql<string>`count(*) filter (where ${projectColumn.stateType} = 'completed')`,
      })
      .from(issue)
      .leftJoin(projectColumn, eq(projectColumn.id, issue.columnId))
      .where(and(inArray(issue.parentId, ids), isNull(issue.archivedAt)))
      .groupBy(issue.parentId),
    fieldByProject.size
      ? db
          .select({
            issueId: issueFieldValue.issueId,
            fieldId: issueFieldValue.fieldId,
            value: issueFieldValue.valueNumber,
          })
          .from(issueFieldValue)
          .where(
            and(
              inArray(issueFieldValue.issueId, ids),
              inArray(issueFieldValue.fieldId, [...fieldByProject.values()]),
            ),
          )
      : Promise.resolve([] as { issueId: number; fieldId: number; value: string | null }[]),
  ]);
  const listOf = (rs: { issueId: number; userId: string }[], id: number) =>
    rs.filter((r) => r.issueId === id).map((r) => r.userId);
  const subByParent = new Map(subtasks.map((s) => [s.parentId, s]));
  const fieldValue = new Map(fieldValues.map((f) => [f.issueId, f.value]));

  return rows.map((r) => {
    const own = listOf(assigners, r.id);
    const sub = subByParent.get(r.id);
    const progress = fieldByProject.has(r.projectId)
      ? clampProgress(fieldValue.get(r.id))
      : clampProgress(r.manualProgress);
    return {
      id: r.id,
      sequenceNumber: r.sequenceNumber,
      title: r.title,
      workspaceId: r.projectId,
      workspaceKey: '',
      columnId: r.columnId,
      stateName: r.stateName ?? '',
      stateType: asState(r.stateType),
      stateColor: r.stateColor ?? '#6b7280',
      priority: r.priority && r.priority !== 'none' ? r.priority : null,
      startDate: r.startDate,
      dueDate: r.dueDate,
      assignerUserIds: own.length ? own : r.assignedByUserId ? [r.assignedByUserId] : [],
      workerUserIds: listOf(workers, r.id),
      subtasksDone: num(sub?.done),
      subtasksTotal: num(sub?.total),
      progress,
      paidAt: r.paidAt ? iso(r.paidAt) : null,
      updatedAt: iso(r.updatedAt),
    };
  });
}

export interface SimpleSubtask {
  id: number;
  sequenceNumber: number;
  title: string;
  columnId: number;
  stateType: StateType;
  stateName: string;
  stateColor: string;
  dueDate: string | null;
  assignedByUserId: string | null;
  workerUserIds: string[];
}

// The open subtasks of one card, with who handed each out and who works on it, so
// the details panel can show and edit them in place. Edits go through the regular
// issue routes.
export async function listSimpleSubtasks(
  projectId: number,
  issueId: number,
): Promise<SimpleSubtask[]> {
  const rows = await db
    .select({
      id: issue.id,
      sequenceNumber: issue.sequenceNumber,
      title: issue.title,
      columnId: issue.columnId,
      stateType: projectColumn.stateType,
      stateName: projectColumn.name,
      stateColor: projectColumn.color,
      dueDate: issue.dueDate,
      assignedByUserId: issue.assignedByUserId,
    })
    .from(issue)
    .innerJoin(projectColumn, eq(projectColumn.id, issue.columnId))
    .where(
      and(eq(issue.parentId, issueId), eq(issue.projectId, projectId), isNull(issue.archivedAt)),
    )
    .orderBy(issue.sequenceNumber);
  if (rows.length === 0) return [];
  const workers = await db
    .select({ issueId: issueWorker.issueId, userId: issueWorker.userId })
    .from(issueWorker)
    .where(inArray(issueWorker.issueId, rows.map((r) => r.id)))
    .orderBy(issueWorker.position, issueWorker.createdAt);
  return rows.map((r) => ({
    ...r,
    stateType: asState(r.stateType),
    workerUserIds: workers.filter((w) => w.issueId === r.id).map((w) => w.userId),
  }));
}

export interface SimpleItemPatch {
  title?: string;
  columnId?: number;
  priority?: 'urgent' | 'high' | 'medium' | 'low' | null;
  startDate?: string | null;
  dueDate?: string | null;
  assignerUserIds?: string[];
  workerUserIds?: string[];
  progress?: number | null;
  paid?: boolean;
}

// Edits one card through the regular issue update, so activity, notifications,
// webhooks, WIP limits and the Outlook sync all see it as a normal edit.
export async function updateSimpleItem(
  userId: string,
  projectId: number,
  issueId: number,
  patch: SimpleItemPatch,
): Promise<SimpleItem> {
  const [row] = await db
    .select({ typeId: issue.typeId, projectId: issue.projectId })
    .from(issue)
    .where(eq(issue.id, issueId));
  if (!row || row.projectId !== projectId) throw new HttpError(404, 'Issue not found');
  const [type] = row.typeId
    ? await db.select({ name: issueType.name }).from(issueType).where(eq(issueType.id, row.typeId))
    : [];
  if (!type || type.name.toLowerCase() !== PROJECT_TYPE)
    throw new HttpError(400, 'Only Project work items are on the Simple Dashboard');

  const { assignerUserIds, progress, paid, ...rest } = patch;
  let assigners: string[] | undefined;
  if (assignerUserIds !== undefined) {
    assigners = [...new Set(assignerUserIds)];
    if (assigners.length) {
      const members = await db
        .select({ userId: projectMember.userId })
        .from(projectMember)
        .where(and(eq(projectMember.projectId, projectId), inArray(projectMember.userId, assigners)));
      if (members.length !== assigners.length)
        throw new HttpError(400, 'Every assigner must be a member of this workspace');
    }
  }

  const issuePatch = {
    ...rest,
    ...(assigners !== undefined ? { assignedByUserId: assigners[0] ?? null } : {}),
  };
  if (Object.keys(issuePatch).length > 0) {
    const updated = await updateIssue(issueId, issuePatch, userId);
    if (!updated) throw new HttpError(404, 'Issue not found');
  }
  if (assigners !== undefined) {
    const list = assigners;
    await db.transaction(async (tx) => {
      await tx.delete(issueAssigner).where(eq(issueAssigner.issueId, issueId));
      if (list.length)
        await tx
          .insert(issueAssigner)
          .values(list.map((uid, position) => ({ issueId, userId: uid, position })));
    });
  }
  if (paid !== undefined) await setIssuePaid(issueId, paid, userId);
  const fields = await progressFields([row.typeId!]);
  if (progress !== undefined) {
    const fieldId = fields.get(projectId);
    if (fieldId != null) await setIssueFieldValue(projectId, issueId, fieldId, { value: progress }, userId);
    else await db.update(issue).set({ progress }).where(eq(issue.id, issueId));
  }

  const [item] = await loadItems([row.typeId!], [projectId], fields, issueId);
  if (!item) throw new HttpError(404, 'Issue not found');
  const [ws] = await db.select({ key: project.key }).from(project).where(eq(project.id, projectId));
  return { ...item, workspaceKey: ws?.key ?? '' };
}

// --- Per-person dashboard preferences ------------------------------------------

export interface DashboardPreference {
  homeDashboardId: number | null;
  hiddenDashboardIds: number[];
  simpleDashboardInSidebar: boolean;
  // The Simple Dashboard's last scope here. Only honoured for someone allowed to
  // see all teams; the list endpoint falls back to the team scope otherwise.
  simpleDashboardScope: SimpleScope;
}

export async function getDashboardPreference(
  userId: string,
  projectId: number,
): Promise<DashboardPreference> {
  const rows = await db
    .select()
    .from(userDashboardPreference)
    .where(
      and(
        eq(userDashboardPreference.userId, userId),
        eq(userDashboardPreference.projectId, projectId),
      ),
    );
  const row = rows[0];
  return {
    homeDashboardId: row?.homeDashboardId ?? null,
    hiddenDashboardIds: row?.hiddenDashboardIds ?? [],
    simpleDashboardInSidebar: row?.simpleDashboardInSidebar ?? false,
    simpleDashboardScope: row?.simpleDashboardScope === 'all' ? 'all' : 'team',
  };
}

export async function setDashboardPreference(
  userId: string,
  projectId: number,
  patch: Partial<DashboardPreference>,
): Promise<DashboardPreference> {
  // Every dashboard id named must be one of this project's dashboards.
  const named = [
    ...(patch.homeDashboardId != null ? [patch.homeDashboardId] : []),
    ...(patch.hiddenDashboardIds ?? []),
  ];
  if (named.length > 0) {
    const own = await db
      .select({ id: projectDashboard.id })
      .from(projectDashboard)
      .where(
        and(eq(projectDashboard.projectId, projectId), inArray(projectDashboard.id, named)),
      );
    const ownIds = new Set(own.map((r) => r.id));
    if (named.some((id) => !ownIds.has(id)))
      throw new HttpError(400, 'Unknown dashboard for this project');
  }
  const current = await getDashboardPreference(userId, projectId);
  const next: DashboardPreference = {
    homeDashboardId:
      patch.homeDashboardId !== undefined ? patch.homeDashboardId : current.homeDashboardId,
    hiddenDashboardIds:
      patch.hiddenDashboardIds !== undefined
        ? [...new Set(patch.hiddenDashboardIds)]
        : current.hiddenDashboardIds,
    simpleDashboardInSidebar:
      patch.simpleDashboardInSidebar ?? current.simpleDashboardInSidebar,
    simpleDashboardScope: patch.simpleDashboardScope ?? current.simpleDashboardScope,
  };
  await db
    .insert(userDashboardPreference)
    .values({ userId, projectId, ...next })
    .onConflictDoUpdate({
      target: [userDashboardPreference.userId, userDashboardPreference.projectId],
      set: { ...next, updatedAt: new Date() },
    });
  return next;
}
