import { Elysia } from 'elysia';
import { authContext } from '#shared/auth-context';
import { requireUser } from '#shared/access';
import { commonErrors, errors } from '#shared/responses';
import { AccessResponse, exportParams, exportQuery } from './model';
import { canExportProjects, exportProjects } from './service';

// Projects export (Zescorp, project-export.patch). Who may use it is in service.ts.
// Not exposed as MCP tools.
export const projectExportRoutes = new Elysia({
  name: 'project-export',
  detail: { tags: ['Projects export'] },
})
  .use(authContext)

  // Whether to show the Export projects button. Never fails for a signed-in user.
  .get(
    '/project-export/projects/:projectKey/access',
    async ({ user, set }) => {
      // Never cached: a promotion to HR or owner must show the button straight away.
      set.headers['Cache-Control'] = 'no-store';
      return { allowed: await canExportProjects(requireUser(user).id) };
    },
    {
      params: exportParams,
      response: { 200: AccessResponse, ...errors(401) },
      detail: { summary: 'Whether you may export projects to Excel' },
    },
  )

  .get(
    '/project-export/projects/:projectKey',
    async ({ params, query, user }) => {
      const { buffer, filename } = await exportProjects(
        requireUser(user).id,
        params.projectKey,
        query.status ?? 'running',
      );
      return new Response(buffer, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    },
    {
      params: exportParams,
      query: exportQuery,
      // A raw Response (bytes): no typed 200 body.
      response: { ...commonErrors },
      detail: {
        summary: 'Export projects to Excel (admin, HR, team and workspace owners)',
        description:
          'The Project cards the caller sees in the All teams view of the Simple Dashboard, ' +
          "with their working members, each member's subtask progress, and the subtasks. " +
          'status=running (default) is In progress only; open adds Pitch and To-Do; all adds Done.',
      },
    },
  );
