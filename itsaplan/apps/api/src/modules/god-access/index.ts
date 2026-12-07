import { Elysia } from 'elysia';
import { authContext } from '#shared/auth-context';
import { requireGod } from '#shared/access';
import { commonErrors, errors } from '#shared/responses';
import {
  AccessOverviewResponse,
  BulkResponse,
  CreatedPersonResponse,
  PasswordResponse,
  accessProjectParams,
  accessUserParams,
  allProjectsBody,
  copyBody,
  createPersonBody,
  passwordBody,
  setAccessBody,
  setFeaturesBody,
  setPermissionsBody,
  setTimesheetViewingBody,
  TimesheetViewingResponse,
  PricingAccessListResponse,
  PricingAccessPersonResponse,
  setPricingAccessBody,
} from './model';
import {
  addToAllProjects,
  copyAccess,
  createPerson,
  getAccessOverview,
  setFeatures,
  setPassword,
  setPersonalPermissions,
  setProjectAccess,
} from './service';
import { getTimesheetViewing, setTimesheetViewing } from './timesheet-viewing';
import { listPricingAccess, setPricingAccess } from './pricing-access';

// Admin access (Zescorp, admin-access.patch): god mode's direct control over who can
// reach what. Open to the instance admin only, like the rest of god mode. Every
// change answers with the person's updated overview.
export const godAccessRoutes = new Elysia({ name: 'god-access', detail: { tags: ['God'] } })
  .use(authContext)
  .onBeforeHandle(({ user }) => {
    requireGod(user);
  })
  .get('/god/access/users/:userId', ({ params }) => getAccessOverview(params.userId), {
    params: accessUserParams,
    response: { 200: AccessOverviewResponse, ...commonErrors },
    detail: {
      summary: "A person's access",
      description:
        "Every project with this person's standing in it, the roles its team offers, and their feature switches.",
    },
  })
  .put(
    '/god/access/users/:userId/projects/:projectId',
    async ({ params, body }) => {
      await setProjectAccess(params.userId, params.projectId, body.access, body.roleId);
      return getAccessOverview(params.userId);
    },
    {
      params: accessProjectParams,
      body: setAccessBody,
      response: { 200: AccessOverviewResponse, ...commonErrors, ...errors(409) },
      detail: {
        summary: "Set a person's access to a project",
        description:
          'none, member (on roleId, or the default role) or owner. No invite: joining the project also joins its team.',
      },
    },
  )
  .put(
    '/god/access/users/:userId/projects/:projectId/permissions',
    async ({ params, body }) => {
      await setPersonalPermissions(params.userId, params.projectId, body.permissions);
      return getAccessOverview(params.userId);
    },
    {
      params: accessProjectParams,
      body: setPermissionsBody,
      response: { 200: AccessOverviewResponse, ...commonErrors, ...errors(409) },
      detail: {
        summary: 'Give a member their own permissions in a project',
        description: "Writes and assigns their personal role in the project's team.",
      },
    },
  )
  .put(
    '/god/access/users/:userId/features',
    async ({ params, body, user }) => {
      await setFeatures(params.userId, body, requireGod(user).id);
      return getAccessOverview(params.userId);
    },
    {
      params: accessUserParams,
      body: setFeaturesBody,
      response: { 200: AccessOverviewResponse, ...commonErrors },
      detail: { summary: "Turn a person's feature switches on or off" },
    },
  )
  .get(
    '/god/access/users/:userId/timesheet-viewing',
    ({ params }) => getTimesheetViewing(params.userId),
    {
      params: accessUserParams,
      response: { 200: TimesheetViewingResponse, ...commonErrors },
      detail: { summary: 'Whose timesheets a person can read' },
    },
  )
  .put(
    '/god/access/users/:userId/timesheet-viewing',
    ({ params, body, user }) =>
      setTimesheetViewing(params.userId, body.subjectUserIds, requireGod(user).id),
    {
      params: accessUserParams,
      body: setTimesheetViewingBody,
      response: { 200: TimesheetViewingResponse, ...commonErrors },
      detail: {
        summary: 'Set whose timesheets a person can read',
        description:
          'Replaces the whole list. Read-only access, on top of what their role gives them; owners, HR and the admin already read everyone.',
      },
    },
  )
  // The Pricing engine page (pricing-access.patch).
  .get('/god/access/pricing-engine', () => listPricingAccess(), {
    response: { 200: PricingAccessListResponse, ...commonErrors },
    detail: { summary: 'Who opens the Pricing engine and who edits its Studio setup' },
  })
  .put(
    '/god/access/pricing-engine/:userId',
    ({ params, body, user }) => setPricingAccess(params.userId, body, requireGod(user).id),
    {
      params: accessUserParams,
      body: setPricingAccessBody,
      response: { 200: PricingAccessPersonResponse, ...commonErrors },
      detail: {
        summary: "Switch a person's Pricing engine or Studio setup access",
        description:
          'Studio on also turns the engine on; engine off also turns the Studio off. The engine opens in the workspaces of the pricing teams the person is a member of.',
      },
    },
  )
  .post(
    '/god/access/users/:userId/copy',
    async ({ params, body, user }) =>
      copyAccess(params.userId, body.fromUserId, body.mode, requireGod(user).id),
    {
      params: accessUserParams,
      body: copyBody,
      response: { 200: BulkResponse, ...commonErrors },
      detail: {
        summary: "Copy another person's access",
        description:
          'Every project membership, role and feature switch of fromUserId. replace also removes what fromUserId does not have.',
      },
    },
  )
  .post(
    '/god/access/users/:userId/all-projects',
    ({ params, body }) => addToAllProjects(params.userId, body.access),
    {
      params: accessUserParams,
      body: allProjectsBody,
      response: { 200: BulkResponse, ...commonErrors },
      detail: { summary: 'Add a person to every project' },
    },
  )
  .post(
    '/god/access/users/:userId/password',
    ({ params, body }) => setPassword(params.userId, body.password),
    {
      params: accessUserParams,
      body: passwordBody,
      response: { 200: PasswordResponse, ...commonErrors },
      detail: {
        summary: "Set a person's password",
        description: 'Without a password one is generated and returned once. Their sessions end.',
      },
    },
  )
  .post(
    '/god/access/people',
    async ({ body, set }) => {
      set.status = 201;
      return createPerson(body);
    },
    {
      body: createPersonBody,
      response: { 201: CreatedPersonResponse, ...commonErrors, ...errors(409) },
      detail: {
        summary: 'Create an account for someone',
        description:
          'Confirmed address, own team, password sign-in. Without a password one is generated and returned once.',
      },
    },
  );
