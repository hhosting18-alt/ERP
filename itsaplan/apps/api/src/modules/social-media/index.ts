import { Elysia, t } from 'elysia';
import { authContext } from '#shared/auth-context';
import { guards } from '#shared/guards';
import { assertProjectAdmin, requireUser, type AuthUser } from '#shared/access';
import { HttpError } from '#shared/lib';
import type { ProjectRow } from '#modules/projects/service';
import { accessErrors, commonErrors, errors } from '#shared/responses';
import {
  ProjectSocialMediaBody,
  ProjectSocialMediaResponse,
  SocialMediaAccessResponse,
  SocialMediaMemberResponse,
  SocialMediaProjectResponse,
} from './model';
import {
  getProjectSocialMedia,
  hasActiveSocialMediaAccess,
  launchTarget,
  listSocialMediaMembers,
  listSocialMediaProjects,
  requireConfig,
  setProjectSocialMedia,
} from './service';
import { postizReachable } from './postiz-client';
import { syncProjectNow } from './sync';
import { postizCookie } from './tokens';

// A project's Social Media workspace: a Postiz organization the ERP provisions and
// keeps in step with the project's members (docs/integrations/postiz.md).

async function canManage(project: ProjectRow, user: AuthUser | null | undefined): Promise<boolean> {
  return assertProjectAdmin(project, user).then(
    () => true,
    () => false,
  );
}

const YEAR_SECONDS = 365 * 24 * 60 * 60;

export const socialMediaRoutes = new Elysia({
  name: 'social-media',
  detail: { tags: ['Social Media'] },
})
  .use(authContext)
  .use(guards)
  .get(
    '/social-media/access',
    async ({ user }) => ({ allowed: await hasActiveSocialMediaAccess(requireUser(user).id) }),
    {
      response: { 200: SocialMediaAccessResponse, ...accessErrors },
      detail: {
        summary: 'Check whether the user may open the Social Media workspace',
        description:
          'True when the user is a synced member of at least one project whose Social Media ' +
          'is active. The web app asks this before it forwards a page under /social-media.',
      },
    },
  )
  .get('/social-media/projects', ({ user }) => listSocialMediaProjects(requireUser(user).id), {
    response: { 200: t.Array(SocialMediaProjectResponse), ...accessErrors },
    detail: {
      summary: 'List the projects whose Social Media workspace the user may open',
    },
  })
  .get(
    '/projects/:projectKey/social-media',
    async ({ project, user }) =>
      getProjectSocialMedia(project.id, requireUser(user).id, await canManage(project, user)),
    {
      projectMember: true,
      response: { 200: ProjectSocialMediaResponse, ...accessErrors },
      detail: { summary: "Get the project's Social Media integration state" },
    },
  )
  .get(
    '/projects/:projectKey/social-media/members',
    ({ project }) => listSocialMediaMembers(project.id),
    {
      memberAdmin: ['members_manage', 'read'],
      response: { 200: t.Array(SocialMediaMemberResponse), ...accessErrors },
      detail: {
        summary: 'List who has Social Media access in the project',
        description:
          'The members whose role grants `social_media.read` (owners always do), with the ' +
          'Postiz role each gets and whether Postiz already holds them. Access is changed ' +
          "through the members' roles, not here.",
      },
    },
  )
  .put(
    '/projects/:projectKey/social-media',
    async ({ project, user, body }) => {
      requireConfig();
      await setProjectSocialMedia(project.id, body.enabled);
      console.log(
        `[social-media] op=${body.enabled ? 'enable' : 'disable'} projectId=${project.id} erpUserId=${requireUser(user).id}`,
      );
      return getProjectSocialMedia(project.id, requireUser(user).id, true);
    },
    {
      projectAdmin: true,
      body: ProjectSocialMediaBody,
      response: { 200: ProjectSocialMediaResponse, ...commonErrors, ...errors(503) },
      detail: {
        summary: 'Turn the Social Media integration on or off for the project',
        description:
          'Records the requested state; the worker applies it to Postiz. Turning it off ' +
          'keeps the Postiz organization and its data and closes it to every member.',
      },
    },
  )
  .post(
    '/projects/:projectKey/social-media/launch',
    async ({ project, user }) => {
      const config = requireConfig();
      const current = requireUser(user);
      // Postiz down (most often: Temporal did not come back after a reboot, so the
      // Postiz backend never started) would otherwise land the user on a bare 502.
      if (!(await postizReachable(config))) {
        console.log(
          `[social-media] op=launch projectId=${project.id} erpUserId=${current.id} status=refused reason=postiz_unreachable`,
        );
        throw new HttpError(
          503,
          'Social Media is not responding right now. Please try again in a few minutes; if it keeps happening, tell Systems (Postiz backend is down).',
          'SOCIAL_MEDIA_UNAVAILABLE',
        );
      }
      let target = await launchTarget(project.id, current.id);
      if (!target) {
        await syncProjectNow(project.id);
        target = await launchTarget(project.id, current.id);
      }
      if (!target) {
        throw new HttpError(
          409,
          'Your Social Media access is still being set up. Try again in a minute.',
          'SOCIAL_MEDIA_SYNCING',
        );
      }
      console.log(
        `[social-media] op=launch projectId=${project.id} erpUserId=${current.id} postizOrganizationId=${target.organizationId}`,
      );
      // showorg selects the organization; Postiz only honours it for a member. The old
      // Postiz session is dropped so the sign-in that follows is always the current
      // ERP user's.
      const res = Response.json({ url: `${config.publicApiUrl}/erp-bridge/sso/start` });
      res.headers.append(
        'set-cookie',
        postizCookie('showorg', target.organizationId, config.cookieDomain, YEAR_SECONDS),
      );
      res.headers.append('set-cookie', postizCookie('auth', '', config.cookieDomain, 0));
      res.headers.set('cache-control', 'no-store');
      return res;
    },
    {
      permission: ['social_media', 'read'],
      response: { ...accessErrors, ...errors(409, 503) },
      detail: {
        summary: "Open the project's Social Media workspace",
        description:
          'Answers `{ url }` to navigate to and sets the Postiz organization cookie on the ' +
          'shared parent domain. Postiz signs the user in through the ERP OAuth provider.',
      },
    },
  );
