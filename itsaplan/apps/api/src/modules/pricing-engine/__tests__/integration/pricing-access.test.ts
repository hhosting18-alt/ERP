import { describe, it, expect, beforeEach } from 'bun:test';
import { db, team } from '@repo/db';
import { eq } from 'drizzle-orm';
import { authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';
import { addProjectMember } from '#tests/helpers/members';
import { teamIdOf } from '#tests/helpers/roles';

// The god-mode switches for the Pricing engine (pricing-access.patch).

const engine = (api: Api, projectKey: string) => api['pricing-engine'].projects({ projectKey });

async function memberId(api: Api, notIds: string[]): Promise<string> {
  const res = await api.projects({ projectKey: 'AGN' }).get();
  return res.data!.assignees.find((a) => a.kind === 'member' && !notIds.includes(a.userId))!.userId;
}

async function setup() {
  const god = await signUpTestUser({ name: 'Admin' });
  const owner = await signUpTestUser({ name: 'Owner' });
  const asOwner = authedApi(owner.cookie);
  await asOwner.projects.post({ key: 'AGN', name: 'Agency' });
  await db
    .update(team)
    .set({ name: 'Agency' })
    .where(eq(team.id, await teamIdOf(asOwner, 'AGN')));
  const asNew = await addProjectMember(asOwner, 'AGN');
  const newId = await memberId(asOwner, [owner.userId]);
  const outsider = await signUpTestUser({ name: 'Outsider' });
  return { asGod: authedApi(god.cookie), asOwner, asNew, newId, outsider };
}

describe('pricing engine access from god mode', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('opens the engine for a member the admin switched it on for', async () => {
    const s = await setup();
    const allowed = async () => (await engine(s.asNew, 'AGN').access.get()).data!.allowed;
    expect(await allowed()).toBe(false);

    const on = await s.asGod.god.access['pricing-engine']({ userId: s.newId }).put({
      engine: true,
    });
    expect(on.status).toBe(200);
    expect(on.data).toMatchObject({ engine: true, studio: false });
    expect(await allowed()).toBe(true);
    const session = await engine(s.asNew, 'AGN').session.get({ query: {} });
    expect(session.status).toBe(200);
    expect(session.data!.canEditSetup).toBe(false);

    await s.asGod.god.access['pricing-engine']({ userId: s.newId }).put({ engine: false });
    expect(await allowed()).toBe(false);
  });

  it('turns the engine on with the Studio, and the Studio off with the engine', async () => {
    const s = await setup();
    const put = (v: { engine?: boolean; studio?: boolean }) =>
      s.asGod.god.access['pricing-engine']({ userId: s.newId }).put(v);
    expect((await put({ studio: true })).data).toMatchObject({ engine: true, studio: true });
    const session = await engine(s.asNew, 'AGN').session.get({ query: {} });
    expect(session.data!.canEditSetup).toBe(true);
    expect((await put({ engine: false })).data).toMatchObject({ engine: false, studio: false });
    expect((await engine(s.asNew, 'AGN').access.get()).data!.allowed).toBe(false);
  });

  it('never opens a workspace the person is not a member of', async () => {
    const s = await setup();
    await s.asGod.god.access['pricing-engine']({ userId: s.outsider.userId }).put({ engine: true });
    const asOutsider = authedApi(s.outsider.cookie);
    expect((await engine(asOutsider, 'AGN').access.get()).data!.allowed).toBe(false);
  });

  it('lists everyone for the admin only', async () => {
    const s = await setup();
    const list = await s.asGod.god.access['pricing-engine'].get();
    expect(list.status).toBe(200);
    expect(list.data!.teams).toEqual(['agency']);
    expect(list.data!.people.map((p) => p.name).sort()).toEqual(
      expect.arrayContaining(['Admin', 'Outsider', 'Owner']),
    );
    expect((await s.asOwner.god.access['pricing-engine'].get()).status).toBe(403);
    expect(
      (await s.asOwner.god.access['pricing-engine']({ userId: s.newId }).put({ engine: true }))
        .status,
    ).toBe(403);
  });
});
