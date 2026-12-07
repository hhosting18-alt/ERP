import { Elysia, t } from 'elysia';
import { authContext } from '#shared/auth-context';
import { assertMcpAllowed, entityGuard, guards } from '#shared/guards';
import { requireUser } from '#shared/access';
import { HttpError } from '#shared/lib';
import { accessErrors, commonErrors, errors } from '#shared/responses';
import { getIssueProjectId } from '#modules/issues/service';
import {
  DashboardPreferenceResponse,
  SimpleDashboardItem,
  SimpleDashboardResponse,
  SimpleSubtask,
  simpleDashboardQuery,
  simpleItemParams,
  updateDashboardPreferenceBody,
  updateSimpleItemBody,
} from './model';
import {
  assertCanViewSimpleItem,
  getDashboardPreference,
  listSimpleDashboard,
  listSimpleSubtasks,
  setDashboardPreference,
  updateSimpleItem,
} from './service';

// Simple Dashboard (Zescorp). Not exposed as MCP tools: an assistant already has
// the issue tools for the same work items.
export const simpleDashboardRoutes = new Elysia({
  name: 'simple-dashboard',
  detail: { tags: ['Simple Dashboard'] },
})
  .use(authContext)
  .use(guards)
  .macro({
    workItem: entityGuard('work_items', 'Issue not found', (p) =>
      getIssueProjectId(Number(p.issueId)),
    ),
  })
  .get(
    '/simple-dashboard',
    ({ user, query }) =>
      listSimpleDashboard(requireUser(user).id, query.project, query.scope ?? 'team'),
    {
      query: simpleDashboardQuery,
      response: { 200: SimpleDashboardResponse, ...commonErrors },
      detail: {
        summary: 'List the Simple Dashboard',
        description:
          'Work items of the "Project" type, with state, priority, dates, assigners, working ' +
          'members and progress. scope=team (default) lists the team that owns `project`; ' +
          'scope=all lists every team, and is honoured for the instance admin, HR, team ' +
          'owners and anyone in workspaces of two or more teams, who see only their own ' +
          'memberships (the response says which scope was applied). Workspaces the caller ' +
          'is not a member of come back read-only.',
      },
    },
  )

  // Read access for the details panel: a member with work item read, or someone who
  // oversees the workspace's team from the All teams view (read-only for them).
  .get(
    '/simple-dashboard/items/:issueId/subtasks',
    async ({ params, user, request }) => {
      const projectId = await getIssueProjectId(Number(params.issueId));
      if (projectId == null) throw new HttpError(404, 'Issue not found');
      await assertCanViewSimpleItem(requireUser(user).id, projectId);
      await assertMcpAllowed(projectId, request.headers);
      return listSimpleSubtasks(projectId, params.issueId);
    },
    {
      params: simpleItemParams,
      response: { 200: t.Array(SimpleSubtask), ...accessErrors },
      detail: {
        summary: "List a Project card's subtasks",
        description:
          'Open subtasks of the work item, with the state, due date, who handed each ' +
          'out and who works on it. Create, edit and delete them through the issue routes.',
      },
    },
  )

  // One card's edits, with the same permission as editing the work item itself.
  .patch(
    '/simple-dashboard/items/:issueId',
    ({ params, body, user, projectId }) =>
      updateSimpleItem(requireUser(user).id, projectId, params.issueId, body),
    {
      params: simpleItemParams,
      body: updateSimpleItemBody,
      workItem: 'edit',
      response: { 200: SimpleDashboardItem, ...commonErrors, ...errors(409) },
      detail: { summary: 'Update a Project card on the Simple Dashboard' },
    },
  )

  .get(
    '/projects/:projectKey/dashboards/preferences',
    ({ project, user }) => getDashboardPreference(requireUser(user).id, project.id),
    {
      projectMember: true,
      response: { 200: DashboardPreferenceResponse, ...accessErrors },
      detail: { summary: 'Get your own dashboard choices in a project' },
    },
  )

  .put(
    '/projects/:projectKey/dashboards/preferences',
    ({ project, user, body }) => setDashboardPreference(requireUser(user).id, project.id, body),
    {
      body: updateDashboardPreferenceBody,
      projectMember: true,
      response: { 200: DashboardPreferenceResponse, ...commonErrors },
      detail: { summary: 'Set your own dashboard choices in a project' },
    },
  );
