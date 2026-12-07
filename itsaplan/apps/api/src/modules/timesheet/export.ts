import ExcelJS from 'exceljs';
import { db, issue, project, projectColumn, timesheetEntry, user } from '@repo/db';
import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import {
  ATTENDANCE_TIMEZONE,
  daysBetween,
  listHolidays,
  weekday,
} from '#modules/attendance/service';
import { requireExporter, rootsOf, timesheetPeople } from './service';

// The timesheet workbook (Zescorp, timesheet-export.patch). Only owners, HR and the
// admin get it (requireExporter, checked from the database on every request), for the
// same people their Team view shows. Sheets, in order:
//   Summary            everyone together: one row per person, one column per day, total
//   By workspace       one row per person, one column per workspace, total
//   Project totals     one row per project card: workspace, people, hours
//   By project         one row per project and person
//   All entries        every logged cell: date, person, workspace, project, item, hours
//   <workspace>        one sheet per workspace: person by day, then its entries
// Hours belong to the workspace of the work item they were logged on.

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DARK = 'FF33302A';
const OFF = 'FFEDEDED';
const TOTAL = 'FFF3EFE6';

const toHours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;
const blankZero = (minutes: number) => (minutes ? toHours(minutes) : null);
const dayLabel = (d: string) => `${WEEKDAY[weekday(d)]} ${d.slice(8, 10)}/${d.slice(5, 7)}`;

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: DARK } };
  row.alignment = { vertical: 'middle' };
}

function header(sheet: ExcelJS.Worksheet, xSplit = 0) {
  styleHeader(sheet.getRow(1));
  sheet.views = [{ state: 'frozen', xSplit, ySplit: 1 }];
}

function totalRow(row: ExcelJS.Row) {
  row.font = { bold: true };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL } };
}

// Excel sheet names: at most 31 characters, none of []:*?/\, unique.
function sheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Workspace').slice(0, 28);
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base.slice(0, 26)} ${n}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

interface Entry {
  userId: string;
  day: string;
  minutes: number;
  issueId: number;
  identifier: string;
  title: string;
  stateName: string;
  workspaceKey: string;
  workspaceName: string;
  projectId: number;
  projectIdentifier: string;
  projectTitle: string;
}

export async function exportTimesheets(
  viewerId: string,
  opts: { from: string; to: string },
): Promise<{ buffer: ArrayBuffer; filename: string }> {
  const reach = await requireExporter(viewerId);
  const people = await timesheetPeople(reach);
  const ids = people.map((p) => p.userId);
  const days = daysBetween(opts.from, opts.to);

  const [raw, holidays, me] = await Promise.all([
    ids.length
      ? db
          .select({
            userId: timesheetEntry.userId,
            day: timesheetEntry.day,
            minutes: timesheetEntry.minutes,
            issueId: issue.id,
            parentId: issue.parentId,
            sequenceNumber: issue.sequenceNumber,
            title: issue.title,
            workspaceKey: project.key,
            workspaceName: project.name,
            stateName: projectColumn.name,
          })
          .from(timesheetEntry)
          .innerJoin(issue, eq(issue.id, timesheetEntry.issueId))
          .innerJoin(project, eq(project.id, issue.projectId))
          .leftJoin(projectColumn, eq(projectColumn.id, issue.columnId))
          .where(
            and(
              inArray(timesheetEntry.userId, ids),
              gte(timesheetEntry.day, opts.from),
              lte(timesheetEntry.day, opts.to),
            ),
          )
          .orderBy(asc(timesheetEntry.day))
      : Promise.resolve([]),
    listHolidays(opts.from, opts.to),
    db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, viewerId)),
  ]);

  const rootOf = await rootsOf(raw);
  const entries: Entry[] = raw.map((r) => {
    const identifier = `${r.workspaceKey}-${r.sequenceNumber}`;
    const root = rootOf(r.parentId) ?? { id: r.issueId, identifier, title: r.title };
    return {
      userId: r.userId,
      day: r.day,
      minutes: r.minutes,
      issueId: r.issueId,
      identifier,
      title: r.title,
      stateName: r.stateName ?? '',
      workspaceKey: r.workspaceKey,
      workspaceName: r.workspaceName,
      projectId: root.id,
      projectIdentifier: root.identifier,
      projectTitle: root.title,
    };
  });

  const personBy = new Map(people.map((p) => [p.userId, p]));
  const holidaySet = new Set(holidays.map((h) => h.day));
  const offDay = (d: string) => weekday(d) === 0 || holidaySet.has(d);
  const workspaces = [...new Set(entries.map((e) => e.workspaceName))].sort((a, b) =>
    a.localeCompare(b),
  );
  const sum = (list: Entry[]) => list.reduce((a, e) => a + e.minutes, 0);
  const byPerson = new Map<string, Entry[]>();
  for (const e of entries) {
    if (!byPerson.has(e.userId)) byPerson.set(e.userId, []);
    byPerson.get(e.userId)!.push(e);
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Zescorp ERP';
  wb.created = new Date();

  // A person-by-day grid (Summary and each workspace sheet). Returns the next free row.
  function dayGrid(
    sheet: ExcelJS.Worksheet,
    rows: { name: string; email: string; teams?: string; list: Entry[] }[],
    withTeams: boolean,
  ) {
    const lead = withTeams ? ['Person', 'Email', 'Teams'] : ['Person', 'Email'];
    sheet.addRow([...lead, ...days.map(dayLabel), 'Total hours']);
    header(sheet, 1);
    sheet.getColumn(1).width = 24;
    sheet.getColumn(2).width = 28;
    if (withTeams) sheet.getColumn(3).width = 30;
    const first = lead.length + 1;
    days.forEach((d, i) => {
      sheet.getColumn(first + i).width = 10;
      if (offDay(d))
        sheet.getRow(1).getCell(first + i).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF6B6558' },
        };
    });
    sheet.getColumn(first + days.length).width = 12;
    const dayTotals = new Map<string, number>();
    for (const r of rows) {
      const perDay = new Map<string, number>();
      for (const e of r.list) perDay.set(e.day, (perDay.get(e.day) ?? 0) + e.minutes);
      for (const [d, m] of perDay) dayTotals.set(d, (dayTotals.get(d) ?? 0) + m);
      const row = sheet.addRow([
        r.name,
        r.email,
        ...(withTeams ? [r.teams ?? ''] : []),
        ...days.map((d) => blankZero(perDay.get(d) ?? 0)),
        toHours(sum(r.list)),
      ]);
      days.forEach((d, i) => {
        const cell = row.getCell(first + i);
        cell.alignment = { horizontal: 'center' };
        if (offDay(d)) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: OFF } };
      });
      row.getCell(first + days.length).font = { bold: true };
    }
    totalRow(
      sheet.addRow([
        'All people',
        '',
        ...(withTeams ? [''] : []),
        ...days.map((d) => blankZero(dayTotals.get(d) ?? 0)),
        toHours(rows.reduce((a, r) => a + sum(r.list), 0)),
      ]),
    );
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: first + days.length } };
  }

  // Summary: everyone together, people with no hours included.
  const summary = wb.addWorksheet('Summary');
  dayGrid(
    summary,
    people.map((p) => ({
      name: p.name || p.email,
      email: p.email,
      teams: p.teams.join(', '),
      list: byPerson.get(p.userId) ?? [],
    })),
    true,
  );
  summary.addRow([]);
  summary.addRow([`Period: ${opts.from} to ${opts.to} (${days.length} days)`]);
  summary.addRow([
    `People: ${people.length} (${reach.all ? 'everyone' : 'the people you cover'}) · ` +
      `Workspaces with hours: ${workspaces.length} · Entries: ${entries.length}`,
  ]);
  summary.addRow([
    `Exported by ${me[0]?.name || me[0]?.email || viewerId} on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  ]);
  summary.addRow([
    `Days are company days in ${ATTENDANCE_TIMEZONE}. Grey columns are Sundays and holidays. Hours are decimal (1.5 = 1 h 30 min).`,
  ]);

  // By workspace: person by workspace.
  const byWs = wb.addWorksheet('By workspace');
  byWs.addRow(['Person', 'Email', 'Teams', ...workspaces, 'Total hours']);
  header(byWs, 1);
  byWs.getColumn(1).width = 24;
  byWs.getColumn(2).width = 28;
  byWs.getColumn(3).width = 30;
  workspaces.forEach((_, i) => (byWs.getColumn(4 + i).width = 16));
  byWs.getColumn(4 + workspaces.length).width = 12;
  for (const p of people) {
    const list = byPerson.get(p.userId) ?? [];
    const row = byWs.addRow([
      p.name || p.email,
      p.email,
      p.teams.join(', '),
      ...workspaces.map((w) => blankZero(sum(list.filter((e) => e.workspaceName === w)))),
      toHours(sum(list)),
    ]);
    row.getCell(4 + workspaces.length).font = { bold: true };
  }
  totalRow(
    byWs.addRow([
      'All people',
      '',
      '',
      ...workspaces.map((w) => toHours(sum(entries.filter((e) => e.workspaceName === w)))),
      toHours(sum(entries)),
    ]),
  );
  byWs.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 4 + workspaces.length } };

  // Projects: totals, then by person.
  const projectKey = (e: Entry) => `${e.workspaceName}|${e.projectId}`;
  const projects = new Map<string, Entry[]>();
  for (const e of entries) {
    if (!projects.has(projectKey(e))) projects.set(projectKey(e), []);
    projects.get(projectKey(e))!.push(e);
  }
  const projectList = [...projects.values()].sort(
    (a, b) =>
      a[0]!.workspaceName.localeCompare(b[0]!.workspaceName) ||
      a[0]!.projectTitle.localeCompare(b[0]!.projectTitle),
  );

  const pTotals = wb.addWorksheet('Project totals');
  pTotals.columns = [
    { header: 'Workspace', key: 'ws', width: 20 },
    { header: 'Project ID', key: 'id', width: 12 },
    { header: 'Project', key: 'title', width: 40 },
    { header: 'People', key: 'people', width: 9 },
    { header: 'Hours', key: 'hours', width: 10 },
  ];
  header(pTotals);
  for (const list of projectList)
    pTotals.addRow({
      ws: list[0]!.workspaceName,
      id: list[0]!.projectIdentifier,
      title: list[0]!.projectTitle,
      people: new Set(list.map((e) => e.userId)).size,
      hours: toHours(sum(list)),
    });
  totalRow(pTotals.addRow({ ws: 'All projects', hours: toHours(sum(entries)) }));
  pTotals.autoFilter = { from: 'A1', to: 'E1' };

  const pPeople = wb.addWorksheet('By project');
  pPeople.columns = [
    { header: 'Workspace', key: 'ws', width: 20 },
    { header: 'Project ID', key: 'id', width: 12 },
    { header: 'Project', key: 'title', width: 36 },
    { header: 'Person', key: 'name', width: 24 },
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Hours', key: 'hours', width: 10 },
  ];
  header(pPeople);
  for (const list of projectList) {
    const perPerson = new Map<string, number>();
    for (const e of list) perPerson.set(e.userId, (perPerson.get(e.userId) ?? 0) + e.minutes);
    const sorted = [...perPerson].sort((a, b) =>
      (personBy.get(a[0])?.name ?? '').localeCompare(personBy.get(b[0])?.name ?? ''),
    );
    for (const [uid, minutes] of sorted) {
      const p = personBy.get(uid);
      pPeople.addRow({
        ws: list[0]!.workspaceName,
        id: list[0]!.projectIdentifier,
        title: list[0]!.projectTitle,
        name: p?.name || p?.email || uid,
        email: p?.email ?? '',
        hours: toHours(minutes),
      });
    }
  }
  pPeople.autoFilter = { from: 'A1', to: 'F1' };

  // All entries: the raw log, for pivot tables.
  const all = wb.addWorksheet('All entries');
  all.columns = [
    { header: 'Date', key: 'day', width: 12 },
    { header: 'Day', key: 'weekday', width: 6 },
    { header: 'Person', key: 'name', width: 24 },
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Teams', key: 'teams', width: 28 },
    { header: 'Workspace key', key: 'wsKey', width: 14 },
    { header: 'Workspace', key: 'ws', width: 20 },
    { header: 'Project ID', key: 'pid', width: 12 },
    { header: 'Project', key: 'ptitle', width: 32 },
    { header: 'Work item ID', key: 'iid', width: 13 },
    { header: 'Work item', key: 'ititle', width: 36 },
    { header: 'State', key: 'state', width: 14 },
    { header: 'Hours', key: 'hours', width: 8 },
  ];
  header(all);
  const sortedEntries = [...entries].sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      (personBy.get(a.userId)?.name ?? '').localeCompare(personBy.get(b.userId)?.name ?? '') ||
      a.workspaceName.localeCompare(b.workspaceName) ||
      a.identifier.localeCompare(b.identifier, undefined, { numeric: true }),
  );
  for (const e of sortedEntries) {
    const p = personBy.get(e.userId);
    all.addRow({
      day: e.day,
      weekday: WEEKDAY[weekday(e.day)],
      name: p?.name || p?.email || e.userId,
      email: p?.email ?? '',
      teams: p?.teams.join(', ') ?? '',
      wsKey: e.workspaceKey,
      ws: e.workspaceName,
      pid: e.projectIdentifier,
      ptitle: e.projectTitle,
      iid: e.identifier,
      ititle: e.title,
      state: e.stateName,
      hours: toHours(e.minutes),
    });
  }
  all.autoFilter = { from: 'A1', to: 'M1' };

  // One sheet per workspace.
  const used = new Set(['summary', 'by workspace', 'project totals', 'by project', 'all entries']);
  for (const w of workspaces) {
    const list = sortedEntries.filter((e) => e.workspaceName === w);
    const sheet = wb.addWorksheet(sheetName(w, used));
    const inWs = [...new Set(list.map((e) => e.userId))]
      .map((uid) => personBy.get(uid))
      .filter((p): p is NonNullable<typeof p> => !!p)
      .sort((a, b) => a.name.localeCompare(b.name));
    dayGrid(
      sheet,
      inWs.map((p) => ({
        name: p.name || p.email,
        email: p.email,
        list: list.filter((e) => e.userId === p.userId),
      })),
      false,
    );
    sheet.addRow([]);
    sheet.addRow([]);
    const head = sheet.addRow([
      'Date',
      'Person',
      'Project ID',
      'Project',
      'Work item ID',
      'Work item',
      'Hours',
    ]);
    styleHeader(head);
    for (const e of list) {
      const p = personBy.get(e.userId);
      sheet.addRow([
        e.day,
        p?.name || p?.email || e.userId,
        e.projectIdentifier,
        e.projectTitle,
        e.identifier,
        e.title,
        toHours(e.minutes),
      ]);
    }
  }

  console.info(
    `[timesheet] op=export viewer=${viewerId} from=${opts.from} to=${opts.to} people=${people.length} entries=${entries.length}`,
  );
  const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return { buffer, filename: `timesheet_${opts.from}_to_${opts.to}.xlsx` };
}
