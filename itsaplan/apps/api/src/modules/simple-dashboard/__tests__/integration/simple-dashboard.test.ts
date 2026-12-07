import { describe, it, expect, beforeEach } from 'bun:test';
import { authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';

// The Simple Dashboard (Zescorp): the cards are work items of the "Project" type, not
// the workspaces themselves. It lists the team of the project it is opened in; the
// instance admin, HR and team owners can widen it to all teams (read-only outside
// their memberships).

const board = (api: Api, project: string, scope?: 'team' | 'all') =>
  api['simple-dashboard'].get({ query: { project, ...(scope ? { scope } : {}) } });

async function invite(asOwner: Api, projectKey: string, email: string, cookie: string) {
  const inv = await asOwner.projects({ projectKey }).invites.post({ email, role: 'member' });
  await authedApi(cookie).invites({ token: inv.data!.token }).accept.post();
}

async function workspace(api: Api, key: string, name: string) {
  await api.projects.post({ key, name });
  const type = (await api.projects({ projectKey: key })['issue-types'].post({ name: 'Project' })).data!;
  const board = (await api.projects({ projectKey: key }).get()).data!;
  return { typeId: type.id, columns: board.columns };
}

describe('simple dashboard', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('lists Project work items across workspaces and nothing else', async () => {
    const owner = await signUpTestUser();
    const asOwner = authedApi(owner.cookie);
    const mkt = await workspace(asOwner, 'MKT', 'Agency');
    const open = mkt.columns[0];
    const ws = asOwner.projects({ projectKey: 'MKT' }).issues;
    const project = (await ws.post({ columnId: open.id, title: 'Assist Tech', typeId: mkt.typeId })).data!;
    await ws.post({ columnId: open.id, title: 'Just a task' });
    await ws.post({ columnId: open.id, title: 'Sub', typeId: mkt.typeId, parentId: project.id });

    const other = await signUpTestUser();
    const asOther = authedApi(other.cookie);
    const eng = await workspace(asOther, 'ENG', 'Technologies');
    await asOther
      .projects({ projectKey: 'ENG' })
      .issues.post({ columnId: eng.columns[0].id, title: 'V2 rollout', typeId: eng.typeId });

    let list = (await board(asOwner, 'MKT')).data!;
    expect(list.items.map((i) => i.title)).toEqual(['Assist Tech']);
    expect(list.items[0]).toMatchObject({ workspaceKey: 'MKT', subtasksTotal: 1, progress: null });

    await invite(asOther, 'ENG', owner.email, owner.cookie);
    // ENG belongs to another team: the team scope of MKT still shows MKT only.
    list = (await board(asOwner, 'MKT')).data!;
    expect(list.scope).toBe('team');
    expect(list.items.map((i) => i.title)).toEqual(['Assist Tech']);
    list = (await board(asOwner, 'MKT', 'all')).data!;
    expect(list.scope).toBe('all');
    expect(list.items.map((i) => i.title).sort()).toEqual(['Assist Tech', 'V2 rollout']);
    expect(list.workspaces.map((w) => w.key).sort()).toEqual(['ENG', 'MKT']);
    expect(list.workspaces.find((w) => w.key === 'ENG')).toMatchObject({
      projectTypeId: eng.typeId,
      isMember: true,
    });
  });

  it('edits a card: state, dates, several assigners and workers, typed progress', async () => {
    const owner = await signUpTestUser();
    const asOwner = authedApi(owner.cookie);
    const mkt = await workspace(asOwner, 'MKT', 'Agency');
    const other = await signUpTestUser();
    await invite(asOwner, 'MKT', other.email, other.cookie);
    const item = (
      await asOwner
        .projects({ projectKey: 'MKT' })
        .issues.post({ columnId: mkt.columns[0].id, title: 'FlynCare', typeId: mkt.typeId })
    ).data!;
    const done = mkt.columns.find((c) => c.stateType === 'completed')!;

    const res = await asOwner['simple-dashboard'].items({ issueId: item.id }).patch({
      columnId: done.id,
      priority: 'high',
      startDate: '2026-10-01',
      dueDate: '2026-10-30',
      assignerUserIds: [other.userId, owner.userId],
      workerUserIds: [owner.userId, other.userId],
      progress: 40,
    });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({
      stateType: 'completed',
      priority: 'high',
      assignerUserIds: [other.userId, owner.userId],
      workerUserIds: [owner.userId, other.userId],
      progress: 40,
    });
    // The work item's own single field mirrors the first assigner.
    const issue = (await asOwner.issues({ issueId: item.id }).get()).data!;
    expect(issue.assignedByUserId).toBe(other.userId);
  });

  it('writes progress to the "Progress" field where the Project type has one', async () => {
    const owner = await signUpTestUser();
    const asOwner = authedApi(owner.cookie);
    const mkt = await workspace(asOwner, 'MKT', 'Agency');
    const field = (
      await asOwner
        .projects({ projectKey: 'MKT' })
        ['custom-fields'].post({ name: 'Progress', fieldType: 'number', issueTypeId: mkt.typeId })
    ).data!;
    const item = (
      await asOwner
        .projects({ projectKey: 'MKT' })
        .issues.post({ columnId: mkt.columns[0].id, title: 'Paakashaala', typeId: mkt.typeId })
    ).data!;
    const res = await asOwner['simple-dashboard'].items({ issueId: item.id }).patch({ progress: 75 });
    expect(res.data!.progress).toBe(75);
    // Editing the field from the work item shows on the card: they are the same value.
    await asOwner.issues({ issueId: item.id }).fields({ fieldId: field.id }).put({ value: 20 });
    const list = (await board(asOwner, 'MKT')).data!;
    expect(list.items[0].progress).toBe(20);
  });

  it('refuses bad edits, non-Project items and people outside the workspace', async () => {
    const owner = await signUpTestUser();
    const asOwner = authedApi(owner.cookie);
    const mkt = await workspace(asOwner, 'MKT', 'Agency');
    const issues = asOwner.projects({ projectKey: 'MKT' }).issues;
    const item = (await issues.post({ columnId: mkt.columns[0].id, title: 'P', typeId: mkt.typeId })).data!;
    const task = (await issues.post({ columnId: mkt.columns[0].id, title: 'T' })).data!;
    const card = asOwner['simple-dashboard'].items;

    expect((await card({ issueId: item.id }).patch({ startDate: '2026-10-10', dueDate: '2026-10-01' })).status).toBe(400);
    expect((await card({ issueId: item.id }).patch({ progress: 150 })).status).toBe(400);
    expect((await card({ issueId: task.id }).patch({ title: 'x' })).status).toBe(400);
    const stranger = await signUpTestUser();
    expect((await card({ issueId: item.id }).patch({ assignerUserIds: [stranger.userId] })).status).toBe(400);
    expect((await authedApi(stranger.cookie)['simple-dashboard'].items({ issueId: item.id }).patch({ title: 'x' })).status).toBe(403);
  });

  it('starts every workspace with a Pitch column first, of the pitch state type', async () => {
    const owner = await signUpTestUser();
    const asOwner = authedApi(owner.cookie);
    const mkt = await workspace(asOwner, 'MKT', 'Agency');
    expect(mkt.columns[0]).toMatchObject({ name: 'Pitch', stateType: 'pitch' });
    const pitch = mkt.columns[0];
    await asOwner
      .projects({ projectKey: 'MKT' })
      .issues.post({ columnId: pitch.id, title: 'Pitched', typeId: mkt.typeId });
    const list = (await board(asOwner, 'MKT')).data!;
    expect(list.items[0]).toMatchObject({ stateType: 'pitch', stateName: 'Pitch' });
    expect(list.workspaces[0].columns[0].stateType).toBe('pitch');
  });

  it("lists a card's open subtasks with who handed each out and who works on it", async () => {
    const owner = await signUpTestUser();
    const asOwner = authedApi(owner.cookie);
    const mkt = await workspace(asOwner, 'MKT', 'Agency');
    const other = await signUpTestUser();
    await invite(asOwner, 'MKT', other.email, other.cookie);
    const todo = mkt.columns.find((c) => c.stateType === 'unstarted')!;
    const issues = asOwner.projects({ projectKey: 'MKT' }).issues;
    const card = (await issues.post({ columnId: todo.id, title: 'Assist Tech', typeId: mkt.typeId })).data!;
    const sub = (
      await issues.post({
        columnId: todo.id,
        title: 'Write the brief',
        parentId: card.id,
        workerUserIds: [other.userId],
      })
    ).data!;
    const archived = (await issues.post({ columnId: todo.id, title: 'Old', parentId: card.id })).data!;
    await asOwner.issues({ issueId: archived.id }).archive.post({});

    const res = await asOwner['simple-dashboard'].items({ issueId: card.id }).subtasks.get();
    expect(res.status).toBe(200);
    expect(res.data).toEqual([
      expect.objectContaining({
        id: sub.id,
        title: 'Write the brief',
        stateType: 'unstarted',
        assignedByUserId: owner.userId,
        workerUserIds: [other.userId],
      }),
    ]);

    const stranger = await signUpTestUser();
    const denied = await authedApi(stranger.cookie)['simple-dashboard'].items({ issueId: card.id }).subtasks.get();
    expect(denied.status).toBe(403);
  });

  describe('scope', () => {
    // Two teams: A owns AGN, B owns TEC and TE2. Each workspace has one card. The
    // first account of a fresh database is the instance admin (god).
    async function twoTeams() {
      const god = await signUpTestUser();
      const a = await signUpTestUser();
      const b = await signUpTestUser();
      const asA = authedApi(a.cookie);
      const asB = authedApi(b.cookie);
      const cards: Record<string, number> = {};
      for (const [api, key] of [
        [asA, 'AGN'],
        [asB, 'TEC'],
        [asB, 'TE2'],
      ] as const) {
        const ws = await workspace(api, key, key);
        cards[key] = (
          await api
            .projects({ projectKey: key })
            .issues.post({ columnId: ws.columns[0].id, title: `${key} card`, typeId: ws.typeId })
        ).data!.id;
      }
      return { god, a, b, asA, asB, cards };
    }
    const titles = (data: { items: { title: string }[] }) => data.items.map((i) => i.title).sort();

    it('offers All teams to a member of two or more teams, with only their own memberships', async () => {
      const { asA, asB } = await twoTeams();
      const member = await signUpTestUser();
      const asMember = authedApi(member.cookie);
      await invite(asA, 'AGN', member.email, member.cookie);

      // One team only: no switch, and asking for all teams gives the team scope back.
      let list = (await board(asMember, 'AGN')).data!;
      expect(titles(list)).toEqual(['AGN card']);
      expect(list).toMatchObject({ scope: 'team', canSeeAllTeams: false });
      list = (await board(asMember, 'AGN', 'all')).data!;
      expect(list.scope).toBe('team');
      expect(titles(list)).toEqual(['AGN card']);

      // A second team: the switch appears. The team scope is unchanged; All teams lists
      // their own workspaces in both teams, and nothing they were not invited to.
      await invite(asB, 'TEC', member.email, member.cookie);
      list = (await board(asMember, 'AGN')).data!;
      expect(list).toMatchObject({ scope: 'team', canSeeAllTeams: true });
      expect(titles(list)).toEqual(['AGN card']);
      list = (await board(asMember, 'AGN', 'all')).data!;
      expect(list.scope).toBe('all');
      expect(titles(list)).toEqual(['AGN card', 'TEC card']);
      expect(list.workspaces.every((w) => w.isMember)).toBe(true);
      // Opened in TEC: TEC only. TE2 is in the same team, but they were not invited.
      expect(titles((await board(asMember, 'TEC')).data!)).toEqual(['TEC card']);
      // Not a member of the project the dashboard is asked for.
      expect((await board(asMember, 'TE2')).status).toBe(403);
    });

    it('lets a team owner see every team they own, plus their memberships', async () => {
      const { a, asA, asB } = await twoTeams();
      // B owns the team: the team scope of TEC is the whole team, TE2 included.
      expect(titles((await board(asB, 'TEC')).data!)).toEqual(['TE2 card', 'TEC card']);
      const all = (await board(asB, 'TEC', 'all')).data!;
      expect(all).toMatchObject({ scope: 'all', canSeeAllTeams: true });
      expect(titles(all)).toEqual(['TE2 card', 'TEC card']); // not AGN: another team

      await invite(asB, 'TEC', a.email, a.cookie);
      const fromA = (await board(asA, 'AGN', 'all')).data!;
      expect(titles(fromA)).toEqual(['AGN card', 'TEC card']); // not TE2
    });

    it('gives HR a read-only view of every team, set from god mode', async () => {
      const { god, asA, cards } = await twoTeams();
      const hr = await signUpTestUser();
      const asHr = authedApi(hr.cookie);
      await invite(asA, 'AGN', hr.email, hr.cookie);
      expect((await board(asHr, 'AGN', 'all')).data!.scope).toBe('team');

      const asGod = authedApi(god.cookie);
      // Only the instance admin sets roles, and never their own.
      expect((await asA.god.users({ userId: hr.userId }).role.put({ role: 'hr' })).status).toBe(403);
      expect((await asGod.god.users({ userId: god.userId }).role.put({ role: 'hr' })).status).toBe(403);
      const set = await asGod.god.users({ userId: hr.userId }).role.put({ role: 'hr' });
      expect(set.status).toBe(200);
      expect(set.data!.role).toBe('hr');

      const list = (await board(asHr, 'AGN', 'all')).data!;
      expect(list).toMatchObject({ scope: 'all', canSeeAllTeams: true });
      expect(titles(list)).toEqual(['AGN card', 'TE2 card', 'TEC card']);
      expect(list.workspaces.find((w) => w.key === 'TEC')).toMatchObject({
        isMember: false,
        canEdit: false,
        canCreate: false,
      });
      // Read-only: details open, edits are refused.
      const sub = await asHr['simple-dashboard'].items({ issueId: cards.TEC }).subtasks.get();
      expect(sub.status).toBe(200);
      const edit = await asHr['simple-dashboard'].items({ issueId: cards.TEC }).patch({ title: 'x' });
      expect(edit.status).toBe(403);
      // HR is not project access either.
      expect((await board(asHr, 'TEC')).status).toBe(403);

      await asGod.god.users({ userId: hr.userId }).role.put({ role: 'user' });
      expect((await board(asHr, 'AGN', 'all')).data!.scope).toBe('team');
    });

    it('remembers the scope per person and project', async () => {
      const { asB } = await twoTeams();
      const prefs = asB.projects({ projectKey: 'TEC' }).dashboards.preferences;
      expect((await prefs.get()).data!.simpleDashboardScope).toBe('team');
      expect((await prefs.put({ simpleDashboardScope: 'all' })).data!.simpleDashboardScope).toBe('all');
      expect((await prefs.get()).data!.simpleDashboardScope).toBe('all');
    });
  });
});
