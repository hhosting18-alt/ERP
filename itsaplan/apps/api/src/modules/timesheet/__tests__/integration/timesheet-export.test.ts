import { describe, it, expect, beforeEach } from 'bun:test';
import ExcelJS from 'exceljs';
import { app, authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';
import { addDays, today } from '#modules/attendance/service';

// Exporting timesheets (timesheet-export.patch): owners, HR and the admin only,
// worked out on every request, so a promotion or demotion applies at once.

async function memberIds(api: Api, key: string): Promise<string[]> {
  const res = await api.projects({ projectKey: key }).get();
  return res.data!.assignees.filter((a) => a.kind === 'member').map((a) => a.userId);
}

async function download(cookie: string, from: string, to: string) {
  return app.handle(
    new Request(`http://localhost/timesheet/export?from=${from}&to=${to}`, {
      headers: { cookie },
    }),
  );
}

async function setup() {
  const god = await signUpTestUser({ name: 'Admin' });
  const yash = await signUpTestUser({ name: 'Yash' });
  const zed = await signUpTestUser({ name: 'Zed' });
  const asYash = authedApi(yash.cookie);
  const asZed = authedApi(zed.cookie);
  await asYash.projects.post({ key: 'AGN', name: 'Agency' });
  await asZed.projects.post({ key: 'TEC', name: 'Technologies' });
  const isha = await signUpTestUser({ name: 'Isha' });
  const invite = await asYash
    .projects({ projectKey: 'AGN' })
    .invites.post({ email: isha.email, role: 'member' });
  await authedApi(isha.cookie).invites({ token: invite.data!.token }).accept.post();
  const view = await asYash.projects({ projectKey: 'AGN' }).get();
  const columnId = view.data!.columns.find(
    (c) => c.stateType !== 'completed' && c.stateType !== 'canceled',
  )!.id;
  const card = (
    await asYash.projects({ projectKey: 'AGN' }).issues.post({
      columnId,
      title: 'Website',
      workerUserIds: [isha.userId],
    })
  ).data!.id;
  return {
    god,
    yash,
    zed,
    isha,
    asGod: authedApi(god.cookie),
    asIsha: authedApi(isha.cookie),
    card,
  };
}

describe('timesheet export', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('gives owners and the admin the button and the workbook', async () => {
    const s = await setup();
    await s.asIsha.timesheet.me.put({ entries: [{ issueId: s.card, day: today(), hours: 2.5 }] });
    expect((await authedApi(s.yash.cookie).timesheet.me.get({ query: {} })).data!.canExport).toBe(
      true,
    );
    expect((await s.asGod.timesheet.me.get({ query: {} })).data!.canExport).toBe(true);

    const from = addDays(today(), -3);
    const res = await download(s.yash.cookie, from, today());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain(
      `timesheet_${from}_to_${today()}.xlsx`,
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Summary',
      'By workspace',
      'Project totals',
      'By project',
      'All entries',
      'Agency',
    ]);
    const entries = wb.getWorksheet('All entries')!;
    expect(entries.getRow(2).getCell(3).value).toBe('Isha');
    expect(entries.getRow(2).getCell(13).value).toBe(2.5);
    expect((await download(s.god.cookie, from, today())).status).toBe(200);
  });

  it('refuses plain members, and grant-only viewers', async () => {
    const s = await setup();
    expect((await s.asIsha.timesheet.me.get({ query: {} })).data!.canExport).toBe(false);
    expect((await download(s.isha.cookie, today(), today())).status).toBe(403);

    // A god-mode viewing grant lets Isha read Zed's timesheet, not export.
    await s.asGod.god.access
      .users({ userId: s.isha.userId })
      ['timesheet-viewing'].put({ subjectUserIds: [s.zed.userId] });
    const me = (await s.asIsha.timesheet.me.get({ query: {} })).data!;
    expect(me.canReview).toBe(true);
    expect(me.canExport).toBe(false);
    expect((await download(s.isha.cookie, today(), today())).status).toBe(403);
  });

  it('follows a promotion to HR and back, with no sign-out', async () => {
    const s = await setup();
    expect((await download(s.isha.cookie, today(), today())).status).toBe(403);
    await s.asGod.god.users({ userId: s.isha.userId }).role.put({ role: 'hr' });
    expect((await s.asIsha.timesheet.me.get({ query: {} })).data!.canExport).toBe(true);
    expect((await download(s.isha.cookie, today(), today())).status).toBe(200);
    await s.asGod.god.users({ userId: s.isha.userId }).role.put({ role: 'user' });
    expect((await s.asIsha.timesheet.me.get({ query: {} })).data!.canExport).toBe(false);
    expect((await download(s.isha.cookie, today(), today())).status).toBe(403);
  });

  it('rejects a bad range', async () => {
    const s = await setup();
    expect((await download(s.yash.cookie, today(), addDays(today(), -1))).status).toBe(400);
  });

  it('lists the member ids it was given', async () => {
    const s = await setup();
    expect(await memberIds(authedApi(s.yash.cookie), 'AGN')).toContain(s.isha.userId);
  });
});
