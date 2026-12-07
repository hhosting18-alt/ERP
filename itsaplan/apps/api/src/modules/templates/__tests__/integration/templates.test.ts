import { describe, it, expect, beforeEach } from 'bun:test';
import { authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';
import { oneManAgencyDashboard as mcc } from '../../definitions/one-man-agency-dashboard';

// The templates feature owns four routes: the registry list and detail, the install,
// and the installation record of a project. Install is covered against the One-Man
// Agency Dashboard definition, the one template in the registry.

async function signUpClient() {
  const user = await signUpTestUser();
  return { user, api: authedApi(user.cookie) };
}

async function install(
  api: Api,
  body: { key: string; name: string; description?: string } = { key: 'MKT', name: 'Marketing' },
) {
  return api.templates({ templateId: mcc.id }).install.post(body);
}

describe('templates', () => {
  beforeEach(async () => {
    await resetDb();
  });

  describe('registry', () => {
    it('lists the templates with their counts', async () => {
      const { api } = await signUpClient();
      const res = await api.templates.get();
      expect(res.status).toBe(200);
      const summary = res.data!.find((t) => t.id === mcc.id)!;
      expect(summary).toMatchObject({
        name: mcc.name,
        version: mcc.version,
        suggestedKey: 'MKT',
        counts: {
          states: mcc.states.length,
          issueTypes: mcc.issueTypes.length,
          labels: 0,
          customFields: mcc.customFields!.length,
          views: mcc.views!.length,
          dashboards: 1,
          actions: 0,
        },
      });
    });

    it('describes one template by name', async () => {
      const { api } = await signUpClient();
      const res = await api.templates({ templateId: mcc.id }).get();
      expect(res.status).toBe(200);
      expect(res.data?.states.map((s) => s.name)).toEqual(mcc.states.map((s) => s.name));
      expect(res.data?.issueTypes.find((t) => t.isDefault)?.name).toBe('Task');
      expect(res.data?.labelGroups).toEqual([]);
      expect(res.data?.views.map((v) => v.layout)).toContain('timeline');
      expect(res.data?.views.map((v) => v.layout)).toContain('calendar');
    });

    it('404s an unknown template', async () => {
      const { api } = await signUpClient();
      const res = await api.templates({ templateId: 'nope' }).get();
      expect(res.status).toBe(404);
    });

    it('needs a session', async () => {
      const { api } = await signUpClient();
      const res = await authedApi('').templates.get();
      expect(res.status).toBe(401);
      expect(api).toBeDefined();
    });
  });

  describe('install', () => {
    it('creates the project with every section of the definition', async () => {
      const { api } = await signUpClient();

      const created = await install(api, {
        key: 'MKT',
        name: 'Marketing',
        description: 'Our content',
      });
      expect(created.status).toBe(201);
      expect(created.data).toMatchObject({
        key: 'MKT',
        name: 'Marketing',
        description: 'Our content',
      });

      const detail = await api.projects({ projectKey: 'MKT' }).get();
      expect(detail.status).toBe(200);
      expect(detail.data?.columns.map((c) => c.name)).toEqual(mcc.states.map((s) => s.name));
      expect(detail.data?.columns.find((c) => c.name === 'Completed')).toMatchObject({
        stateType: 'completed',
      });
      expect(detail.data?.issueTypes.map((t) => t.name)).toEqual(mcc.issueTypes.map((t) => t.name));
      expect(detail.data?.issueTypes.filter((t) => t.isDefault).map((t) => t.name)).toEqual([
        'Task',
      ]);
      expect(detail.data?.labelGroups).toEqual([]);
      expect(detail.data?.labels).toEqual([]);
      expect(detail.data?.customFields.map((f) => f.name)).toEqual(
        mcc.customFields!.map((f) => f.name),
      );
      expect(detail.data?.customFields.find((f) => f.name === 'Notes')).toMatchObject({
        fieldType: 'markdown',
        showInBody: true,
      });
    });

    it('resolves the names in views, dashboards and actions to the created ids', async () => {
      const { api } = await signUpClient();
      await install(api);

      const detail = await api.projects({ projectKey: 'MKT' }).get();
      const fieldId = (name: string) => detail.data!.customFields.find((f) => f.name === name)!.id;
      const typeId = (name: string) => detail.data!.issueTypes.find((t) => t.name === name)!.id;

      const views = await api.projects({ projectKey: 'MKT' }).views.get();
      expect(views.status).toBe(200);
      expect(views.data?.map((v) => v.name)).toEqual(mcc.views!.map((v) => v.name));
      const timeline = views.data!.find((v) => v.name === 'Projects Timeline')!;
      expect(timeline.display).toMatchObject({ layout: 'timeline', timelineScale: 'month' });
      expect(timeline.filters).toMatchObject({
        conditions: [{ field: 'type', op: 'is', values: [typeId('Project')] }],
      });
      const board = views.data!.find((v) => v.name === 'Tasks To-Do')!;
      expect(board.display).toMatchObject({
        properties: [
          'priority',
          `cf:${fieldId('Project')}`,
          'status',
          'dueDate',
          `cf:${fieldId('Complete')}`,
        ],
      });

      const dashboards = await api.projects({ projectKey: 'MKT' }).dashboards.get();
      expect(dashboards.status).toBe(200);
      expect(dashboards.data).toHaveLength(1);
      const layout = dashboards.data![0]!.layout as {
        type: string;
        title?: string;
        config: { filters?: { conditions: { values: unknown[] }[] }; viewId?: number };
      }[];
      expect(layout).toHaveLength(mcc.dashboards![0]!.layout.length);
      const paid = layout.find((w) => w.title === 'Paid')!;
      expect(paid.config.filters?.conditions[0]?.values).toEqual([typeId('Project')]);
      expect(paid.config.filters?.conditions[1]?.values).toEqual(['paid']);
      const boardWidget = layout.find((w) => w.title?.startsWith('Tasks To-Do'))!;
      expect(boardWidget.type).toBe('view');
      expect(boardWidget.config.viewId).toBe(board.id);

      const actions = await api.projects({ projectKey: 'MKT' }).actions.get();
      expect(actions.status).toBe(200);
      expect(actions.data).toEqual([]);
    });

    it('records the installation on the project', async () => {
      const { user, api } = await signUpClient();
      await install(api);

      const res = await api.projects({ projectKey: 'MKT' }).template.get();
      expect(res.status).toBe(200);
      expect(res.data?.installation).toMatchObject({
        templateId: mcc.id,
        version: mcc.version,
        latestVersion: mcc.version,
        installedBy: user.userId,
      });
      // The sidebar navigation, resolved to the created view and type ids.
      const detail = await api.projects({ projectKey: 'MKT' }).get();
      const views = await api.projects({ projectKey: 'MKT' }).views.get();
      const nav = res.data!.installation!.navigation!;
      expect(nav.map((g) => g.name)).toEqual(['Quick Action', 'Navigation', 'Others']);
      expect(nav[0]!.items[0]).toMatchObject({
        label: 'New Task',
        typeId: detail.data!.issueTypes.find((t) => t.name === 'Task')!.id,
      });
      expect(nav[1]!.items[0]).toMatchObject({
        label: 'Projects & Tasks',
        viewId: views.data!.find((v) => v.name === 'Projects & Tasks')!.id,
      });
    });

    it('answers null for a project not created from a template', async () => {
      const { api } = await signUpClient();
      await api.projects.post({ key: 'PLAIN', name: 'Plain' });
      const res = await api.projects({ projectKey: 'PLAIN' }).template.get();
      expect(res.status).toBe(200);
      expect(res.data).toEqual({ installation: null });
    });

    it('makes the installer the owner and keeps the project theirs', async () => {
      const first = await signUpClient();
      const second = await signUpClient();

      expect((await install(first.api)).status).toBe(201);
      const created = await install(second.api, { key: 'MKT2', name: 'Marketing 2' });
      expect(created.status).toBe(201);

      const list = await second.api.projects.get();
      expect(list.data?.map((p) => p.key)).toEqual(['MKT2']);
      expect(list.data?.[0]).toMatchObject({ role: 'owner' });
      // The default role a created project has, so invited members land on one.
      const roles = await second.api.projects({ projectKey: 'MKT2' }).roles.get();
      expect(roles.status).toBe(200);
      expect(roles.data?.find((r) => r.isDefault)).toMatchObject({ name: 'Member' });
    });

    it('refuses a key another project holds', async () => {
      const { api } = await signUpClient();
      expect((await install(api)).status).toBe(201);
      expect((await install(api)).status).toBe(409);
    });

    it('rejects an empty key and an unknown template', async () => {
      const { api } = await signUpClient();
      const bad = await install(api, { key: '', name: 'Marketing' });
      expect(bad.status).toBe(400);
      const unknown = await api
        .templates({ templateId: 'nope' })
        .install.post({ key: 'MKT', name: 'Marketing' });
      expect(unknown.status).toBe(404);
    });
  });
});
