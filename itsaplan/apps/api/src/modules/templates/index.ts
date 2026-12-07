import { Elysia } from 'elysia';
import { requireUser } from '#shared/access';
import { authContext } from '#shared/auth-context';
import { guards } from '#shared/guards';
import { HttpError } from '#shared/lib';
import { errors } from '#shared/responses';
import { mcpTool } from '#mcp/generate';
import { ProjectResponse } from '#modules/projects/model';
import { getTemplateDefinition } from './registry';
import { installTemplate } from './install';
import { adoptTemplateLayout } from './layout';
import { getProjectTemplateInstallation, getTemplate, listTemplates } from './service';
import {
  TemplateDetailResponse,
  TemplateInstallationResponse,
  TemplateListResponse,
  installTemplateBody,
  templateParams,
} from './model';

export const templateRoutes = new Elysia({ name: 'templates', detail: { tags: ['Templates'] } })
  .use(authContext)
  .use(guards)
  .get('/templates', () => listTemplates(), {
    response: { 200: TemplateListResponse, ...errors(401) },
    detail: {
      summary: 'List project templates',
      description:
        'The templates a project can be installed from, with a count of what each creates.',
      ...mcpTool('list_templates'),
    },
  })

  .get(
    '/templates/:templateId',
    ({ params }) => {
      const detail = getTemplate(params.templateId);
      if (!detail) throw new HttpError(404, 'Template not found');
      return detail;
    },
    {
      params: templateParams,
      response: { 200: TemplateDetailResponse, ...errors(401, 404) },
      detail: {
        summary: 'Get a project template',
        description:
          'Everything the template creates, by name: states, issue types, labels, ' +
          'custom fields, views, dashboards and actions.',
        ...mcpTool('get_template'),
      },
    },
  )

  .post(
    '/templates/:templateId/install',
    async ({ params, body, user, set }) => {
      const definition = getTemplateDefinition(params.templateId);
      if (!definition) throw new HttpError(404, 'Template not found');
      set.status = 201;
      const created = await installTemplate(definition, body, requireUser(user).id);
      if (definition.navigation?.length) await adoptTemplateLayout(created.id);
      return created;
    },
    {
      params: templateParams,
      body: installTemplateBody,
      response: { 201: ProjectResponse, ...errors(400, 401, 404, 409) },
      detail: {
        summary: 'Install a project template',
        description:
          'Create a project you own from a template: its states, issue types, labels, ' +
          'custom fields, views, dashboards and actions. Takes the same `key`, `name` and ' +
          '`description` as create_project.',
        ...mcpTool('install_template'),
      },
    },
  )

  .get(
    '/projects/:projectKey/template',
    ({ project }) => getProjectTemplateInstallation(project.id),
    {
      projectMember: true,
      response: { 200: TemplateInstallationResponse, ...errors(401, 403, 404) },
      detail: {
        summary: 'Get the template a project was installed from',
        description:
          'installation is null for a project not created from a template. Carries the version installed and ' +
          "the registry's current version of that template.",
      },
    },
  );
