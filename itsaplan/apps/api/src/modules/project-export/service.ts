import ExcelJS from 'exceljs';
import {
  db,
  issue,
  issueAssigner,
  issueWorker,
  project,
  projectColumn,
  projectMember,
  user,
} from '@repo/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import {
  listSimpleDashboard,
  viewerReach,
  type SimpleItem,
} from '#modules/simple-dashboard/service';
import { dayInZone, timeInZone, today } from '#modules/attendance/service';

// Projects export (Zescorp, project-export.patch): the Simple Dashboard's Project
// cards as an Excel workbook, for the instance admin, HR and team owners. It lists
// the same cards the caller sees in the All teams view, so it never shows more than
// the dashboard does. Sheets, in order:
//   Projects          one row per project: state, dates, progress, payment, people
//   Members progress  one row per person per project: their subtasks done and open
//   People summary    one row per person across every exported project
//   Subtasks          every subtask of the exported projects

export const EXPORT_STATUSES = ['running', 'open', 'all'] as const;
export type ExportStatus = (typeof EXPORT_STATUSES)[number];

const STATES: Record<ExportStatus, ReadonlySet<string>> = {
  running: new Set(['started']),
  open: new Set(['pitch', 'backlog', 'unstarted', 'started']),
  all: new Set(['pitch', 'backlog', 'unstarted', 'started', 'completed']),
};

const STATUS_LABEL: Record<ExportStatus, string> = {
  running: 'In progress',
  open: 'Pitch, To-Do and In progress',
  all: 'All (canceled left out)',
};

const PRIORITY_LABEL: Record<string, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

// Who may export (project-export-access.patch):
//   admin (god) and HR          the instance role, set in god mode, Users
//   a team owner                owner in Team members of a team that has projects
//   a workspace owner           owner of any project (Project members), which is what
//                               "promoted to owner" usually means here
// Every check reads the database on each call, never the session or a cache, so a
// promotion applies on the very next request and a demotion takes it away just as fast.
// The export still lists only the cards the caller sees on the Simple Dashboard.
export async function canExportProjects(userId: string): Promise<boolean> {
  const reach = await viewerReach(userId);
  if (reach.instanceWide || reach.ownedTeamIds.length > 0) return true;
  const owned = await db
    .select({ projectId: projectMember.projectId })
    .from(projectMember)
    .innerJoin(project, eq(project.id, projectMember.projectId))
    .where(and(eq(projectMember.userId, userId), eq(projectMember.role, 'owner')))
    .limit(1);
  return owned.length > 0;
}

export async function requireExporter(userId: string): Promise<void> {
  if (!(await canExportProjects(userId)))
    throw new HttpError(403, 'Only the admin, HR and owners can export projects');
}

interface Subtask {
  id: number;
  parentId: number;
  sequenceNumber: number;
  title: string;
  stateName: string;
  stateType: string;
  dueDate: string | null;
  assignedByUserId: string | null;
  workerUserIds: string[];
}

async function loadSubtasks(parentIds: number[]): Promise<Subtask[]> {
  if (parentIds.length === 0) return [];
  const rows = await db
    .select({
      id: issue.id,
      parentId: issue.parentId,
      sequenceNumber: issue.sequenceNumber,
      title: issue.title,
      stateName: projectColumn.name,
      stateType: projectColumn.stateType,
      dueDate: issue.dueDate,
      assignedByUserId: issue.assignedByUserId,
    })
    .from(issue)
    .leftJoin(projectColumn, eq(projectColumn.id, issue.columnId))
    .where(and(inArray(issue.parentId, parentIds), isNull(issue.archivedAt)))
    .orderBy(issue.parentId, issue.sequenceNumber);
  // Canceled subtasks are left out, as in the card's subtask count.
  const kept = rows.filter((r) => r.stateType !== 'canceled');
  if (kept.length === 0) return [];
  const workers = await db
    .select({ issueId: issueWorker.issueId, userId: issueWorker.userId })
    .from(issueWorker)
    .where(
      inArray(
        issueWorker.issueId,
        kept.map((r) => r.id),
      ),
    )
    .orderBy(issueWorker.position, issueWorker.createdAt);
  return kept.map((r) => ({
    ...r,
    parentId: r.parentId!,
    stateName: r.stateName ?? '',
    stateType: r.stateType ?? 'unstarted',
    workerUserIds: workers.filter((w) => w.issueId === r.id).map((w) => w.userId),
  }));
}

// Subtask assigners are stored per issue too; the first one stands in when the
// single assigned_by column is empty.
async function subtaskAssigners(ids: number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ issueId: issueAssigner.issueId, userId: issueAssigner.userId })
    .from(issueAssigner)
    .where(inArray(issueAssigner.issueId, ids))
    .orderBy(issueAssigner.position, issueAssigner.createdAt);
  const first = new Map<number, string>();
  for (const r of rows) if (!first.has(r.issueId)) first.set(r.issueId, r.userId);
  return first;
}

async function loadPeople(ids: string[]): Promise<Map<string, { name: string; email: string }>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(inArray(user.id, ids));
  return new Map(rows.map((r) => [r.id, { name: r.name, email: r.email }]));
}

function header(sheet: ExcelJS.Worksheet) {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF33302A' } };
  row.alignment = { vertical: 'middle' };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
}

// A YYYY-MM-DD day as an Excel date cell that shows the same day everywhere.
function excelDay(day: string | null): Date | null {
  return day ? new Date(`${day}T00:00:00Z`) : null;
}

function daysLate(dueDate: string | null, stateType: string, now: string): number | null {
  if (!dueDate || stateType === 'completed' || stateType === 'canceled' || dueDate >= now)
    return null;
  return Math.round((Date.parse(now) - Date.parse(dueDate)) / 86_400_000);
}

function ratio(done: number, total: number): number | null {
  return total > 0 ? done / total : null;
}

function paymentOf(item: SimpleItem, now: string): string {
  if (item.paidAt) return 'Paid';
  return item.dueDate && item.dueDate < now ? 'Overdue' : 'Pending';
}

interface Tally {
  total: number;
  done: number;
  overdue: number;
  nextDue: string | null;
}

function emptyTally(): Tally {
  return { total: 0, done: 0, overdue: 0, nextDue: null };
}

function count(t: Tally, s: Subtask, now: string) {
  t.total++;
  if (s.stateType === 'completed') {
    t.done++;
    return;
  }
  if (daysLate(s.dueDate, s.stateType, now) != null) t.overdue++;
  if (s.dueDate && s.dueDate >= now && (!t.nextDue || s.dueDate < t.nextDue)) t.nextDue = s.dueDate;
}

export async function exportProjects(
  userId: string,
  projectKey: string,
  status: ExportStatus,
): Promise<{ buffer: ArrayBuffer; filename: string }> {
  await requireExporter(userId);
  const board = await listSimpleDashboard(userId, projectKey, 'all');
  const wsById = new Map(board.workspaces.map((w) => [w.id, w]));
  const items = board.items
    .filter((i) => STATES[status].has(i.stateType))
    .sort(
      (a, b) => a.workspaceKey.localeCompare(b.workspaceKey) || a.sequenceNumber - b.sequenceNumber,
    );
  const subtasks = await loadSubtasks(items.map((i) => i.id));
  const fallbackAssigner = await subtaskAssigners(
    subtasks.filter((s) => !s.assignedByUserId).map((s) => s.id),
  );
  for (const s of subtasks) s.assignedByUserId ??= fallbackAssigner.get(s.id) ?? null;

  const personIds = new Set<string>();
  for (const i of items)
    for (const id of [...i.assignerUserIds, ...i.workerUserIds]) personIds.add(id);
  for (const s of subtasks) {
    if (s.assignedByUserId) personIds.add(s.assignedByUserId);
    for (const id of s.workerUserIds) personIds.add(id);
  }
  const people = await loadPeople([...personIds]);
  const nameOf = (id: string) => people.get(id)?.name ?? 'Removed user';
  const names = (ids: string[]) => ids.map(nameOf).join(', ');

  const now = today();
  const appUrl = (process.env.APP_URL ?? '').replace(/\/+$/, '');
  const keyOf = (i: SimpleItem) => `${i.workspaceKey}-${i.sequenceNumber}`;
  const subsByParent = new Map<number, Subtask[]>();
  for (const s of subtasks) {
    const list = subsByParent.get(s.parentId) ?? [];
    list.push(s);
    subsByParent.set(s.parentId, list);
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Zescorp ERP';
  wb.created = new Date();

  // Projects
  const projects = wb.addWorksheet('Projects');
  projects.columns = [
    { header: 'Key', key: 'key', width: 11 },
    { header: 'Project', key: 'title', width: 32 },
    { header: 'Workspace', key: 'workspace', width: 18 },
    { header: 'Team', key: 'team', width: 16 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Priority', key: 'priority', width: 10 },
    { header: 'Start date', key: 'start', width: 12 },
    { header: 'Due date', key: 'due', width: 12 },
    { header: 'Days overdue', key: 'late', width: 13 },
    { header: 'Progress', key: 'progress', width: 10 },
    { header: 'Subtasks done', key: 'subDone', width: 14 },
    { header: 'Subtasks total', key: 'subTotal', width: 14 },
    { header: 'Subtasks %', key: 'subPct', width: 11 },
    { header: 'Assigned by', key: 'assigners', width: 24 },
    { header: 'Working members', key: 'workers', width: 36 },
    { header: 'Payment', key: 'payment', width: 10 },
    { header: 'Paid on', key: 'paidOn', width: 12 },
    { header: 'Last updated', key: 'updated', width: 17 },
    { header: 'Link', key: 'link', width: 14 },
  ];
  header(projects);
  for (const i of items) {
    const ws = wsById.get(i.workspaceId);
    const late = daysLate(i.dueDate, i.stateType, now);
    const row = projects.addRow({
      key: keyOf(i),
      title: i.title,
      workspace: ws?.name ?? i.workspaceKey,
      team: ws?.teamName ?? '',
      status: i.stateName,
      priority: i.priority ? (PRIORITY_LABEL[i.priority] ?? i.priority) : '',
      start: excelDay(i.startDate),
      due: excelDay(i.dueDate),
      late,
      progress: i.progress == null ? null : i.progress / 100,
      subDone: i.subtasksDone,
      subTotal: i.subtasksTotal,
      subPct: ratio(i.subtasksDone, i.subtasksTotal),
      assigners: names(i.assignerUserIds),
      workers: names(i.workerUserIds),
      payment: paymentOf(i, now),
      paidOn: i.paidAt ? excelDay(dayInZone(new Date(i.paidAt))) : null,
      updated: `${dayInZone(new Date(i.updatedAt))} ${timeInZone(new Date(i.updatedAt)) ?? ''}`,
      link: appUrl
        ? {
            text: 'Open',
            hyperlink: `${appUrl}/project/${i.workspaceKey}/issue/${i.sequenceNumber}`,
          }
        : '',
    });
    if (late != null) row.getCell('due').font = { color: { argb: 'FFC00000' } };
  }
  for (const k of ['start', 'due', 'paidOn']) projects.getColumn(k).numFmt = 'dd mmm yyyy';
  for (const k of ['progress', 'subPct']) projects.getColumn(k).numFmt = '0%';

  // Members progress, and the per-person totals for the summary.
  const members = wb.addWorksheet('Members progress');
  members.columns = [
    { header: 'Key', key: 'key', width: 11 },
    { header: 'Project', key: 'title', width: 32 },
    { header: 'Workspace', key: 'workspace', width: 18 },
    { header: 'Member', key: 'name', width: 24 },
    { header: 'Email', key: 'email', width: 30 },
    { header: 'On the project as', key: 'as', width: 22 },
    { header: 'Subtasks', key: 'total', width: 10 },
    { header: 'Done', key: 'done', width: 8 },
    { header: 'Open', key: 'open', width: 8 },
    { header: 'Overdue', key: 'overdue', width: 9 },
    { header: 'Done %', key: 'pct', width: 9 },
    { header: 'Next due', key: 'nextDue', width: 12 },
    { header: 'Project progress', key: 'progress', width: 16 },
  ];
  header(members);
  const perPerson = new Map<string, Tally & { projects: Set<number> }>();
  for (const i of items) {
    const subs = subsByParent.get(i.id) ?? [];
    const ids = [...i.workerUserIds];
    for (const s of subs) for (const id of s.workerUserIds) if (!ids.includes(id)) ids.push(id);
    for (const id of ids) {
      const t = emptyTally();
      for (const s of subs) if (s.workerUserIds.includes(id)) count(t, s, now);
      const sum = perPerson.get(id) ?? { ...emptyTally(), projects: new Set<number>() };
      sum.projects.add(i.id);
      sum.total += t.total;
      sum.done += t.done;
      sum.overdue += t.overdue;
      if (t.nextDue && (!sum.nextDue || t.nextDue < sum.nextDue)) sum.nextDue = t.nextDue;
      perPerson.set(id, sum);
      const row = members.addRow({
        key: keyOf(i),
        title: i.title,
        workspace: wsById.get(i.workspaceId)?.name ?? i.workspaceKey,
        name: nameOf(id),
        email: people.get(id)?.email ?? '',
        as: i.workerUserIds.includes(id) ? 'Working member' : 'Subtasks only',
        total: t.total,
        done: t.done,
        open: t.total - t.done,
        overdue: t.overdue,
        pct: ratio(t.done, t.total),
        nextDue: excelDay(t.nextDue),
        progress: i.progress == null ? null : i.progress / 100,
      });
      if (t.overdue > 0) row.getCell('overdue').font = { color: { argb: 'FFC00000' }, bold: true };
    }
  }
  members.getColumn('nextDue').numFmt = 'dd mmm yyyy';
  for (const k of ['pct', 'progress']) members.getColumn(k).numFmt = '0%';

  // People summary
  const summary = wb.addWorksheet('People summary');
  summary.columns = [
    { header: 'Member', key: 'name', width: 24 },
    { header: 'Email', key: 'email', width: 30 },
    { header: 'Projects', key: 'projects', width: 10 },
    { header: 'Subtasks', key: 'total', width: 10 },
    { header: 'Done', key: 'done', width: 8 },
    { header: 'Open', key: 'open', width: 8 },
    { header: 'Overdue', key: 'overdue', width: 9 },
    { header: 'Done %', key: 'pct', width: 9 },
    { header: 'Next due', key: 'nextDue', width: 12 },
  ];
  header(summary);
  const ranked = [...perPerson.entries()].sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0])));
  for (const [id, s] of ranked) {
    summary.addRow({
      name: nameOf(id),
      email: people.get(id)?.email ?? '',
      projects: s.projects.size,
      total: s.total,
      done: s.done,
      open: s.total - s.done,
      overdue: s.overdue,
      pct: ratio(s.done, s.total),
      nextDue: excelDay(s.nextDue),
    });
  }
  summary.getColumn('pct').numFmt = '0%';
  summary.getColumn('nextDue').numFmt = 'dd mmm yyyy';

  // Subtasks
  const subSheet = wb.addWorksheet('Subtasks');
  subSheet.columns = [
    { header: 'Project key', key: 'projectKey', width: 12 },
    { header: 'Project', key: 'project', width: 28 },
    { header: 'Subtask key', key: 'key', width: 12 },
    { header: 'Subtask', key: 'title', width: 40 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Done', key: 'done', width: 7 },
    { header: 'Due date', key: 'due', width: 12 },
    { header: 'Days overdue', key: 'late', width: 13 },
    { header: 'Assigned by', key: 'assigner', width: 22 },
    { header: 'Working members', key: 'workers', width: 32 },
  ];
  header(subSheet);
  for (const i of items) {
    for (const s of subsByParent.get(i.id) ?? []) {
      const late = daysLate(s.dueDate, s.stateType, now);
      const row = subSheet.addRow({
        projectKey: keyOf(i),
        project: i.title,
        key: `${i.workspaceKey}-${s.sequenceNumber}`,
        title: s.title,
        status: s.stateName,
        done: s.stateType === 'completed' ? 'Yes' : 'No',
        due: excelDay(s.dueDate),
        late,
        assigner: s.assignedByUserId ? nameOf(s.assignedByUserId) : '',
        workers: names(s.workerUserIds) || 'Nobody',
      });
      if (late != null) row.getCell('due').font = { color: { argb: 'FFC00000' } };
    }
  }
  subSheet.getColumn('due').numFmt = 'dd mmm yyyy';

  for (const sheet of [projects, members, summary, subSheet]) {
    sheet.addRow([]);
    sheet.addRow([`Projects: ${STATUS_LABEL[status]}. Exported ${now}.`]).font = { italic: true };
  }

  const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return { buffer, filename: `projects_${status}_${now}.xlsx` };
}
