import { describe, it, expect, beforeEach } from 'bun:test';
import { authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';

// Team sidebars (Zescorp): 'agency' (Quick Action, Navigation) or 'standard' (Work
// items, Initiatives, ...). Chosen when a team is made, changed by a team owner or the
// instance admin, and never deletes anything.

const nav = async (api: Api, key: string) =>
  (await api.projects({ projectKey: key }).template.get()).data!.installation?.navigation ?? null;

const typeNames = async (api: Api, key: string) =>
  ((await api.projects({ projectKey: key }).get()).data?.issueTypes ?? []).map((t) => t.name).sort();

describe('team sidebar', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('asks at New team, defaulting to agency, and sets agency up in new projects', async () => {
    const god = await signUpTestUser();
    const api = authedApi(god.cookie);
    const agency = (await api.teams.post({ name: 'Studio' })).data!;
    expect(agency.sidebarLayout).toBe('agency');
    const plain = (await api.teams.post({ name: 'Ops', sidebarLayout: 'standard' })).data!;
    expect(plain.sidebarLayout).toBe('standard');

    await api.teams({ teamId: agency.id }).projects.post({ key: 'STU', name: 'Studio' });
    await api.teams({ teamId: plain.id }).projects.post({ key: 'OPS', name: 'Ops' });
    const groups = await nav(api, 'STU');
    expect(groups?.map((g) => g.name)).toEqual(['Quick Action', 'Navigation', 'Others']);
    expect(await typeNames(api, 'STU')).toEqual(
      expect.arrayContaining(['Client', 'Meeting', 'Project', 'Reference', 'Task']),
    );
    expect(await nav(api, 'OPS')).toBeNull();
  });

  it('switches an existing project to agency without losing anything, and back', async () => {
    const god = await signUpTestUser();
    const api = authedApi(god.cookie);
    const team = (await api.teams.post({ name: 'Ops', sidebarLayout: 'standard' })).data!;
    await api.teams({ teamId: team.id }).projects.post({ key: 'OPS', name: 'Ops', preset: 'general' });
    const ops = api.projects({ projectKey: 'OPS' });
    // A type that the agency layout also uses, with work in it already.
    const project = (await ops['issue-types'].post({ name: 'Project' })).data!;
    const board = (await ops.get()).data!;
    const item = (await ops.issues.post({ columnId: board.columns[0].id, title: 'Keep me', typeId: project.id })).data!;
    const before = await typeNames(api, 'OPS');

    const res = await api.teams({ teamId: team.id })['sidebar-layout'].patch({ sidebarLayout: 'agency' });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ sidebarLayout: 'agency', projectsSetUp: ['OPS'] });
    const after = await typeNames(api, 'OPS');
    expect(after.filter((n) => n === 'Project')).toHaveLength(1); // reused, not doubled
    expect(after).toEqual(expect.arrayContaining(before));
    const groups = await nav(api, 'OPS');
    const newProject = groups!.flatMap((g) => g.items).find((i) => i.label === 'New Project')!;
    expect(newProject.typeId).toBe(project.id);
    expect((await api.issues({ issueId: item.id }).get()).data!.title).toBe('Keep me');

    // Again: nothing more to set up.
    const again = await api.teams({ teamId: team.id })['sidebar-layout'].patch({ sidebarLayout: 'agency' });
    expect(again.data!.projectsSetUp).toEqual([]);
    expect(await typeNames(api, 'OPS')).toEqual(after);

    // Standard hides the navigation; agency brings it straight back.
    await api.teams({ teamId: team.id })['sidebar-layout'].patch({ sidebarLayout: 'standard' });
    expect(await nav(api, 'OPS')).toBeNull();
    expect(await typeNames(api, 'OPS')).toEqual(after);
    await api.teams({ teamId: team.id })['sidebar-layout'].patch({ sidebarLayout: 'agency' });
    expect((await nav(api, 'OPS'))?.length).toBe(3);
  });

  it('lets only a team owner or the instance admin change it', async () => {
    const god = await signUpTestUser();
    const owner = await signUpTestUser();
    const member = await signUpTestUser();
    const asOwner = authedApi(owner.cookie);
    const team = (await asOwner.teams.post({ name: 'Ops', sidebarLayout: 'standard' })).data!;
    await asOwner.teams({ teamId: team.id }).projects.post({ key: 'OPS', name: 'Ops' });
    const inv = await asOwner.projects({ projectKey: 'OPS' }).invites.post({ email: member.email, role: 'member' });
    await authedApi(member.cookie).invites({ token: inv.data!.token }).accept.post();

    const change = (api: Api, sidebarLayout: 'agency' | 'standard') =>
      api.teams({ teamId: team.id })['sidebar-layout'].patch({ sidebarLayout });
    expect((await change(authedApi(member.cookie), 'agency')).status).toBe(403);
    expect((await change(asOwner, 'agency')).status).toBe(200);
    // The admin is not in the team and can still change it.
    expect((await change(authedApi(god.cookie), 'standard')).status).toBe(200);
    const listed = (await asOwner.teams.get()).data!.find((t) => t.id === team.id)!;
    expect(listed.sidebarLayout).toBe('standard');
  });
});
