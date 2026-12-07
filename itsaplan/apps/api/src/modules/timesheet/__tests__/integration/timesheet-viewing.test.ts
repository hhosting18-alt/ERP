import { describe, it, expect, beforeEach } from 'bun:test';
import { authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { addProjectMember } from '#tests/helpers/members';
import { resetDb } from '#tests/helpers/db';

// Who reads other people's timesheets (payments-timesheet-viewers.patch): owners and
// the admin read everyone's, anyone else only the people the admin granted them.

async function memberIds(api: Api, key: string): Promise<string[]> {
  const res = await api.projects({ projectKey: key }).get();
  return res.data!.assignees.filter((a) => a.kind === 'member').map((a) => a.userId);
}

async function setup() {
  const god = await signUpTestUser({ name: 'Admin' });
  const yash = await signUpTestUser({ name: 'Yash' });
  const zed = await signUpTestUser({ name: 'Zed' });
  const asYash = authedApi(yash.cookie);
  const asZed = authedApi(zed.cookie);
  await asYash.projects.post({ key: 'AGN', name: 'Agency' });
  await asZed.projects.post({ key: 'TEC', name: 'Technologies' });
  const asIsha = await addProjectMember(asYash, 'AGN');
  const isha = (await memberIds(asYash, 'AGN')).find((id) => id !== yash.userId)!;
  await addProjectMember(asZed, 'TEC');
  const hita = (await memberIds(asZed, 'TEC')).find((id) => id !== zed.userId)!;
  return { god, yash, zed, asGod: authedApi(god.cookie), asYash, asIsha, isha, hita };
}

describe('timesheet viewing', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("lets an owner read everyone's, including other teams", async () => {
    const s = await setup();
    const team = await s.asYash.timesheet.team.get({ query: {} });
    expect(team.status).toBe(200);
    const ids = team.data!.people.map((p) => p.userId);
    expect(ids).toContain(s.hita);
    expect(ids).toContain(s.zed.userId);
    expect((await s.asYash.timesheet.people({ userId: s.hita }).get({ query: {} })).status).toBe(
      200,
    );
  });

  it('lets a member read only the people the admin granted', async () => {
    const s = await setup();
    expect((await s.asIsha.timesheet.team.get({ query: {} })).status).toBe(403);
    expect((await s.asIsha.timesheet.me.get({ query: {} })).data!.canReview).toBe(false);

    const set = await s.asGod.god.access
      .users({ userId: s.isha })
      ['timesheet-viewing'].put({ subjectUserIds: [s.hita] });
    expect(set.status).toBe(200);
    expect(set.data).toEqual({ userId: s.isha, seesEveryone: false, subjectUserIds: [s.hita] });

    expect((await s.asIsha.timesheet.me.get({ query: {} })).data!.canReview).toBe(true);
    const team = await s.asIsha.timesheet.team.get({ query: {} });
    expect(team.status).toBe(200);
    expect(team.data!.people.map((p) => p.userId)).toEqual([s.hita]);
    const theirs = await s.asIsha.timesheet.people({ userId: s.hita }).get({ query: {} });
    expect(theirs.status).toBe(200);
    expect(theirs.data!.editable).toBe(false);
    expect(
      (await s.asIsha.timesheet.people({ userId: s.zed.userId }).get({ query: {} })).status,
    ).toBe(403);

    await s.asGod.god.access
      .users({ userId: s.isha })
      ['timesheet-viewing'].put({ subjectUserIds: [] });
    expect((await s.asIsha.timesheet.people({ userId: s.hita }).get({ query: {} })).status).toBe(
      403,
    );
  });

  it('is set by the admin only, and checks the list', async () => {
    const s = await setup();
    const asIsha = s.asIsha.god.access.users({ userId: s.isha })['timesheet-viewing'];
    expect((await asIsha.put({ subjectUserIds: [s.hita] })).status).toBe(403);
    const asGod = s.asGod.god.access.users({ userId: s.isha })['timesheet-viewing'];
    expect((await asGod.put({ subjectUserIds: [s.isha] })).status).toBe(400);
    expect((await asGod.put({ subjectUserIds: ['nobody'] })).status).toBe(400);
    const owner = await s.asGod.god.access
      .users({ userId: s.yash.userId })
      ['timesheet-viewing'].get();
    expect(owner.data!.seesEveryone).toBe(true);
  });
});
