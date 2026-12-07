import { describe, it, expect, beforeEach } from 'bun:test';
import { authedApi } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';

// The Paid button on "Project" cards (payments-timesheet-viewers.patch).

async function setup() {
  const owner = await signUpTestUser();
  const api = authedApi(owner.cookie);
  await api.projects.post({ key: 'AGN', name: 'Agency' });
  const type = await api.projects({ projectKey: 'AGN' })['issue-types'].post({ name: 'Project' });
  const typeId = (type.data as { id: number }).id;
  const detail = await api.projects({ projectKey: 'AGN' }).get();
  const columnId = detail.data!.columns[0]!.id;
  const project = (
    await api.projects({ projectKey: 'AGN' }).issues.post({ columnId, title: 'Cosmix', typeId })
  ).data!.id;
  const task = (await api.projects({ projectKey: 'AGN' }).issues.post({ columnId, title: 'Task' }))
    .data!.id;
  return { owner, api, project, task };
}

describe('project payment', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('marks a project paid and unpaid', async () => {
    const s = await setup();
    const paid = await s.api.issues({ issueId: s.project }).paid.put({ paid: true });
    expect(paid.status).toBe(200);
    expect(paid.data!.paidAt).toBeTruthy();
    const again = await s.api.issues({ issueId: s.project }).paid.put({ paid: true });
    expect(String(again.data!.paidAt)).toBe(String(paid.data!.paidAt));
    const board = await s.api.projects({ projectKey: 'AGN' }).issues.board.get();
    expect(board.data!.issues.find((i) => i.id === s.project)!.paidAt).toBeTruthy();
    const unpaid = await s.api.issues({ issueId: s.project }).paid.put({ paid: false });
    expect(unpaid.data!.paidAt).toBeNull();
  });

  it('refuses work items that are not projects', async () => {
    const s = await setup();
    expect((await s.api.issues({ issueId: s.task }).paid.put({ paid: true })).status).toBe(400);
    expect((await s.api.issues({ issueId: 999999 }).paid.put({ paid: true })).status).toBe(404);
  });

  it('is refused to someone outside the project', async () => {
    const s = await setup();
    const stranger = authedApi((await signUpTestUser()).cookie);
    const res = await stranger.issues({ issueId: s.project }).paid.put({ paid: true });
    expect([403, 404]).toContain(res.status);
  });
});
