import { t } from 'elysia';

// The Simple Dashboard (Zescorp, migrations 0134-0135, scope in 0137): work items
// of the "Project" type as cards, for the caller's team or for all teams.

// A calendar day, YYYY-MM-DD, the way issue dates are sent.
const Day = t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });

const Person = t.Object({
  userId: t.String(),
  name: t.String(),
  image: t.Nullable(t.String()),
});

const StateType = t.UnionEnum(['pitch', 'backlog', 'unstarted', 'started', 'completed', 'canceled']);

// One card: a work item of the "Project" type (Assist Tech, Paakashaala, ...).
export const SimpleDashboardItem = t.Object({
  id: t.Number(),
  sequenceNumber: t.Number(),
  title: t.String(),
  workspaceId: t.Number(),
  workspaceKey: t.String(),
  columnId: t.Nullable(t.Number()),
  stateName: t.String(),
  stateType: StateType,
  stateColor: t.String(),
  priority: t.Nullable(t.String()),
  startDate: t.Nullable(t.String()),
  dueDate: t.Nullable(t.String()),
  assignerUserIds: t.Array(t.String()),
  workerUserIds: t.Array(t.String()),
  subtasksDone: t.Number(),
  subtasksTotal: t.Number(),
  // 0..100, typed in by hand. Null until someone sets it; subtasks are shown beside.
  progress: t.Nullable(t.Number()),
  // When someone pressed Paid on the card, or null.
  paidAt: t.Nullable(t.String()),
  updatedAt: t.String(),
});

// A workspace (an ERP project such as Agency or Technologies) the caller is in.
export const SimpleDashboardWorkspace = t.Object({
  id: t.Number(),
  key: t.String(),
  name: t.String(),
  teamName: t.String(),
  // The id of its "Project" work item type, or null when it has none.
  projectTypeId: t.Nullable(t.Number()),
  columns: t.Array(
    t.Object({ id: t.Number(), name: t.String(), stateType: StateType, color: t.String() }),
  ),
  members: t.Array(Person),
  canEdit: t.Boolean(),
  canCreate: t.Boolean(),
  // False when the workspace is shown only through the All teams view.
  isMember: t.Boolean(),
});

const Scope = t.UnionEnum(['team', 'all']);

export const simpleDashboardQuery = t.Object({
  // The project the dashboard is open in; its team is the "team" scope.
  project: t.String({ minLength: 1 }),
  scope: t.Optional(Scope),
});

export const SimpleDashboardResponse = t.Object({
  items: t.Array(SimpleDashboardItem),
  workspaces: t.Array(SimpleDashboardWorkspace),
  // The scope applied: "team" when "all" was asked for by someone not allowed it.
  scope: Scope,
  // Whether the caller may switch to all teams (admin, HR, a team owner).
  canSeeAllTeams: t.Boolean(),
  // The team that owns the project the dashboard is open in.
  teamName: t.String(),
});

export const simpleItemParams = t.Object({ issueId: t.Numeric() });

// One open subtask of a card, as the details panel lists it.
export const SimpleSubtask = t.Object({
  id: t.Number(),
  sequenceNumber: t.Number(),
  title: t.String(),
  columnId: t.Number(),
  stateType: StateType,
  stateName: t.String(),
  stateColor: t.String(),
  dueDate: t.Nullable(t.String()),
  assignedByUserId: t.Nullable(t.String()),
  workerUserIds: t.Array(t.String()),
});

export const updateSimpleItemBody = t.Object({
  title: t.Optional(t.String({ minLength: 1 })),
  columnId: t.Optional(t.Integer()),
  priority: t.Optional(t.Nullable(t.UnionEnum(['urgent', 'high', 'medium', 'low']))),
  startDate: t.Optional(t.Nullable(Day)),
  dueDate: t.Optional(t.Nullable(Day)),
  assignerUserIds: t.Optional(t.Array(t.String())),
  workerUserIds: t.Optional(t.Array(t.String())),
  progress: t.Optional(t.Nullable(t.Integer({ minimum: 0, maximum: 100 }))),
  paid: t.Optional(t.Boolean()),
});

export const DashboardPreferenceResponse = t.Object({
  homeDashboardId: t.Nullable(t.Number()),
  hiddenDashboardIds: t.Array(t.Number()),
  simpleDashboardInSidebar: t.Boolean(),
  simpleDashboardScope: Scope,
});

export const updateDashboardPreferenceBody = t.Partial(DashboardPreferenceResponse);
