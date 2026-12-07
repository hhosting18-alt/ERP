import { describe, it, expect, beforeEach } from 'bun:test';
import { authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser, type TestUser } from '#tests/helpers/auth';
import { addProjectMember } from '#tests/helpers/members';
import { resetDb } from '#tests/helpers/db';

// Work allocation: who handed an item out (assignedByUserId) and who works on it
// (workerUserIds). The two are independent. assigneeUserId (issues) and
// ownerUserId (initiatives) mirror the first worker for older readers.

interface Setup {
  asOwner: Api;
  owner: TestUser;
  columnId: number;
  memberIds: string[];
}

async function userIdOf(api: Api): Promise<string> {
  const me = await api.projects({ projectKey: 'MKT' }).get();
  const members = me.data!.assignees.filter((a) => a.kind === 'member').map((a) => a.userId);
  // The newest member is the one this client was created for.
  return members[members.length - 1];
}

async function setupProject(): Promise<Setup> {
  const owner = await signUpTestUser({ name: 'Sutheekshan' });
  const asOwner = authedApi(owner.cookie);
  await asOwner.projects.post({ key: 'MKT', name: 'Client Website' });
  const memberIds: string[] = [];
  for (let i = 0; i < 3; i++) {
    const api = await addProjectMember(asOwner, 'MKT');
    memberIds.push(await userIdOf(api));
  }
  const view = await asOwner.projects({ projectKey: 'MKT' }).get();
  return { asOwner, owner, columnId: view.data!.columns[0].id, memberIds };
}

describe('work allocation', () => {
  beforeEach(async () => {
    await resetDb();
  });

  describe('issues', () => {
    it('creates with the caller as assigner and the given workers', async () => {
      const { asOwner, owner, columnId, memberIds } = await setupProject();
      const [anand, rahul] = memberIds;
      const res = await asOwner
        .projects({ projectKey: 'MKT' })
        .issues.post({ columnId, title: 'Build Frontend', workerUserIds: [anand, rahul] });
      expect(res.status).toBe(201);
      expect(res.data).toMatchObject({
        assignedByUserId: owner.userId,
        workerUserIds: [anand, rahul],
        assigneeUserId: anand,
      });
    });

    it('changing the workers leaves the assigner alone', async () => {
      const { asOwner, owner, columnId, memberIds } = await setupProject();
      const [anand, rahul, kiran] = memberIds;
      const issue = (
        await asOwner
          .projects({ projectKey: 'MKT' })
          .issues.post({ columnId, title: 'Task', workerUserIds: [anand] })
      ).data!;
      const res = await asOwner
        .issues({ issueId: issue.id })
        .patch({ workerUserIds: [rahul, kiran] });
      expect(res.status).toBe(200);
      expect(res.data).toMatchObject({
        assignedByUserId: owner.userId,
        workerUserIds: [rahul, kiran],
        assigneeUserId: rahul,
      });
    });

    it('changing the assigner leaves the workers alone', async () => {
      const { asOwner, columnId, memberIds } = await setupProject();
      const [anand, rahul, kiran] = memberIds;
      const issue = (
        await asOwner
          .projects({ projectKey: 'MKT' })
          .issues.post({ columnId, title: 'Task', workerUserIds: [anand, rahul] })
      ).data!;
      const res = await asOwner.issues({ issueId: issue.id }).patch({ assignedByUserId: kiran });
      expect(res.data).toMatchObject({
        assignedByUserId: kiran,
        workerUserIds: [anand, rahul],
        assigneeUserId: anand,
      });
    });

    it('a legacy assignee write adds that member first and keeps the others', async () => {
      const { asOwner, columnId, memberIds } = await setupProject();
      const [anand, rahul, kiran] = memberIds;
      const issue = (
        await asOwner
          .projects({ projectKey: 'MKT' })
          .issues.post({ columnId, title: 'Task', workerUserIds: [anand, rahul] })
      ).data!;
      const set = await asOwner.issues({ issueId: issue.id }).patch({ assigneeUserId: kiran });
      expect(set.data).toMatchObject({
        assigneeUserId: kiran,
        workerUserIds: [kiran, anand, rahul],
      });
      const cleared = await asOwner.issues({ issueId: issue.id }).patch({ assigneeUserId: null });
      expect(cleared.data).toMatchObject({ assigneeUserId: anand, workerUserIds: [anand, rahul] });
    });

    it('rejects a worker or assigner outside the project', async () => {
      const { asOwner, columnId } = await setupProject();
      const outsider = await signUpTestUser();
      const workers = await asOwner
        .projects({ projectKey: 'MKT' })
        .issues.post({ columnId, title: 'Task', workerUserIds: [outsider.userId] });
      expect(workers.status).toBe(400);
      const assigner = await asOwner
        .projects({ projectKey: 'MKT' })
        .issues.post({ columnId, title: 'Task', assignedByUserId: outsider.userId });
      expect(assigner.status).toBe(400);
    });

    it('lists by any worker, not only the first', async () => {
      const { asOwner, columnId, memberIds } = await setupProject();
      const [anand, rahul] = memberIds;
      await asOwner
        .projects({ projectKey: 'MKT' })
        .issues.post({ columnId, title: 'Both', workerUserIds: [anand, rahul] });
      await asOwner
        .projects({ projectKey: 'MKT' })
        .issues.post({ columnId, title: 'Anand only', workerUserIds: [anand] });
      const res = await asOwner
        .projects({ projectKey: 'MKT' })
        .issues.get({ query: { assigneeUserId: rahul } });
      expect(res.data!.map((i) => i.title)).toEqual(['Both']);
    });

    it('records worker and assigner changes in the feed', async () => {
      const { asOwner, columnId, memberIds } = await setupProject();
      const [anand, rahul] = memberIds;
      const issue = (
        await asOwner
          .projects({ projectKey: 'MKT' })
          .issues.post({ columnId, title: 'Task', workerUserIds: [anand] })
      ).data!;
      await asOwner
        .issues({ issueId: issue.id })
        .patch({ workerUserIds: [rahul], assignedByUserId: anand });
      const feed = await asOwner.issues({ issueId: issue.id }).feed.get({ query: {} });
      const actions = feed.data!.items.map((i) => i.action);
      expect(actions).toContain('worker_add');
      expect(actions).toContain('worker_remove');
      expect(actions).toContain('assigned_by');
      expect(actions).not.toContain('assignee');
    });
  });

  describe('initiatives', () => {
    it('keeps ownerUserId as the first worker and the assigner independent', async () => {
      const { asOwner, owner, memberIds } = await setupProject();
      const [anand, rahul, kiran] = memberIds;
      const created = await asOwner
        .projects({ projectKey: 'MKT' })
        .initiatives.post({ title: 'Q3 Launch', workerUserIds: [anand, rahul] });
      expect(created.status).toBe(201);
      expect(created.data).toMatchObject({
        ownerUserId: anand,
        assignedByUserId: owner.userId,
        workerUserIds: [anand, rahul],
      });
      const res = await asOwner
        .initiatives({ initiativeId: created.data!.id })
        .patch({ assignedByUserId: kiran });
      expect(res.data).toMatchObject({
        ownerUserId: anand,
        assignedByUserId: kiran,
        workerUserIds: [anand, rahul],
      });
    });
  });

  describe('projects', () => {
    it('starts handed out by its creator and takes workers from its members', async () => {
      const { asOwner, owner, memberIds } = await setupProject();
      const [anand, rahul, kiran] = memberIds;
      const before = await asOwner.projects({ projectKey: 'MKT' }).get();
      expect(before.data!.project).toMatchObject({
        assignedByUserId: owner.userId,
        workerUserIds: [],
      });
      const res = await asOwner
        .projects({ projectKey: 'MKT' })
        .patch({ workerUserIds: [anand, rahul, kiran] });
      expect(res.status).toBe(200);
      expect(res.data).toMatchObject({
        assignedByUserId: owner.userId,
        workerUserIds: [anand, rahul, kiran],
      });
      const reassigned = await asOwner
        .projects({ projectKey: 'MKT' })
        .patch({ assignedByUserId: anand });
      expect(reassigned.data).toMatchObject({
        assignedByUserId: anand,
        workerUserIds: [anand, rahul, kiran],
      });
    });

    it('rejects a worker who is not a project member', async () => {
      const { asOwner } = await setupProject();
      const outsider = await signUpTestUser();
      const res = await asOwner
        .projects({ projectKey: 'MKT' })
        .patch({ workerUserIds: [outsider.userId] });
      expect(res.status).toBe(400);
    });
  });
});
