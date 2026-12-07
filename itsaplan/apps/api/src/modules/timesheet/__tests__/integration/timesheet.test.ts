import { describe, it, expect, beforeEach } from 'bun:test';
import { authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { addProjectMember } from '#tests/helpers/members';
import { resetDb } from '#tests/helpers/db';
import { addDays, today } from '#modules/attendance/service';

// Timesheets (Zescorp, timesheet.patch).

async function otherMemberId(api: Api, notId: string): Promise<string> {
  const me = await api.projects({ projectKey: 'AGN' }).get();
  return me.data!.assignees.find((a) => a.kind === 'member' && a.userId !== notId)!.userId;
}

async function setup() {
  const god = await signUpTestUser({ name: 'Admin' });
  const owner = await signUpTestUser({ name: 'Yash' });
  const asOwner = authedApi(owner.cookie);
  await asOwner.projects.post({ key: 'AGN', name: 'Agency' });
  const type = await asOwner
    .projects({ projectKey: 'AGN' })
    ['issue-types'].post({ name: 'Project' });
  const typeId = (type.data as { id: number }).id;
  const asAnand = await addProjectMember(asOwner, 'AGN');
  const anand = await otherMemberId(asOwner, owner.userId);
  const view = await asOwner.projects({ projectKey: 'AGN' }).get();
  const columnId = view.data!.columns.find(
    (c) => c.stateType !== 'completed' && c.stateType !== 'canceled',
  )!.id;
  const card = async (title: string, workers: string[], project = true, parentId?: number) =>
    (
      await asOwner.projects({ projectKey: 'AGN' }).issues.post({
        columnId,
        title,
        workerUserIds: workers,
        ...(project ? { typeId } : {}),
        ...(parentId ? { parentId } : {}),
      })
    ).data!.id;
  const paak = await card('Paakashala', [anand]);
  const apakah = await card('House of Apakah', [anand]);
  const ownerOnly = await card('Assist Tech', [owner.userId]);
  const task = await card('Some task', [anand], false);
  const website = await card('Website', [anand], false, paak);
  const design = await card('Design', [anand], false, paak);
  return {
    god,
    owner,
    asOwner,
    asAnand,
    anand,
    paak,
    apakah,
    ownerOnly,
    task,
    website,
    design,
    asGod: authedApi(god.cookie),
  };
}

describe('timesheet', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('lists everything the person works on, grouped under its project', async () => {
    const s = await setup();
    const res = await s.asAnand.timesheet.me.get({ query: {} });
    expect(res.status).toBe(200);
    expect(res.data!.rows.map((r) => [r.title, r.groupTitle])).toEqual([
      ['House of Apakah', 'House of Apakah'],
      ['Paakashala', 'Paakashala'],
      ['Website', 'Paakashala'],
      ['Design', 'Paakashala'],
      ['Some task', 'Some task'],
    ]);
    expect(res.data!.rows.find((r) => r.issueId === s.design)!.groupId).toBe(s.paak);
    expect(res.data!.week.days.length).toBe(7);
    expect(res.data!.editable).toBe(true);
  });

  it('saves hours, totals the day and the week, and clears with 0', async () => {
    const s = await setup();
    const d = today();
    const saved = await s.asAnand.timesheet.me.put({
      entries: [
        { issueId: s.paak, day: d, hours: 3.5 },
        { issueId: s.apakah, day: d, hours: 2.25 },
      ],
    });
    expect(saved.status).toBe(200);
    expect(saved.data!.dayTotals[d]).toBe(5.75);
    expect(saved.data!.weekTotal).toBe(5.75);
    expect(saved.data!.rows.find((r) => r.issueId === s.paak)!.hours[d]).toBe(3.5);

    const cleared = await s.asAnand.timesheet.me.put({
      entries: [{ issueId: s.apakah, day: d, hours: 0 }],
    });
    expect(cleared.data!.weekTotal).toBe(3.5);
  });

  it("refuses other people's items, future days, old days and more than 24 hours", async () => {
    const s = await setup();
    const d = today();
    const put = (issueId: number, day: string, hours: number) =>
      s.asAnand.timesheet.me.put({ entries: [{ issueId, day, hours }] });
    expect((await put(s.ownerOnly, d, 1)).status).toBe(403);
    expect((await put(s.design, d, 1)).status).toBe(200);
    expect((await put(s.design, d, 0)).status).toBe(200);
    expect((await put(999999, d, 1)).status).toBe(404);
    expect((await put(s.paak, addDays(d, 1), 1)).status).toBe(400);
    expect((await put(s.paak, addDays(d, -40), 1)).status).toBe(400);
    const over = await s.asAnand.timesheet.me.put({
      entries: [
        { issueId: s.paak, day: d, hours: 20 },
        { issueId: s.apakah, day: d, hours: 5 },
      ],
    });
    expect(over.status).toBe(400);
    // All or nothing: the first entry was not kept.
    expect((await s.asAnand.timesheet.me.get({ query: {} })).data!.weekTotal).toBe(0);
  });

  it('keeps a project with logged hours after the person leaves it', async () => {
    const s = await setup();
    const d = today();
    await s.asAnand.timesheet.me.put({ entries: [{ issueId: s.paak, day: d, hours: 4 }] });
    await s.asOwner.issues({ issueId: s.paak }).patch({ workerUserIds: [] });
    const res = await s.asAnand.timesheet.me.get({ query: {} });
    const row = res.data!.rows.find((r) => r.issueId === s.paak)!;
    expect(row.isWorker).toBe(false);
    expect(row.total).toBe(4);
    // The hours already there can still be corrected.
    expect(
      (await s.asAnand.timesheet.me.put({ entries: [{ issueId: s.paak, day: d, hours: 3 }] }))
        .status,
    ).toBe(200);
  });

  it('lets team owners and the admin read, not others', async () => {
    const s = await setup();
    const d = today();
    await s.asAnand.timesheet.me.put({ entries: [{ issueId: s.paak, day: d, hours: 6 }] });

    const team = await s.asOwner.timesheet.team.get({ query: {} });
    expect(team.status).toBe(200);
    expect(team.data!.people.find((p) => p.userId === s.anand)!.weekTotal).toBe(6);
    const theirs = await s.asOwner.timesheet.people({ userId: s.anand }).get({ query: {} });
    expect(theirs.status).toBe(200);
    expect(theirs.data!.editable).toBe(false);
    expect(theirs.data!.weekTotal).toBe(6);
    expect((await s.asGod.timesheet.people({ userId: s.anand }).get({ query: {} })).status).toBe(
      200,
    );

    expect((await s.asAnand.timesheet.team.get({ query: {} })).status).toBe(403);
    expect(
      (await s.asAnand.timesheet.people({ userId: s.owner.userId }).get({ query: {} })).status,
    ).toBe(403);
  });
});
