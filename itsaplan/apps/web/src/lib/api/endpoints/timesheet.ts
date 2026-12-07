import { API_URL, apiFailure, request } from '@/lib/api/core/client';

// Timesheets (Zescorp, timesheet.patch). Served by apps/api/src/modules/timesheet.

export interface TimesheetWeekRange {
  from: string;
  to: string;
  days: string[];
}

export interface TimesheetRow {
  issueId: number;
  // The top-level card (the project) the item sits under; itself for a top-level card.
  groupId: number;
  groupIdentifier: string;
  groupTitle: string;
  identifier: string;
  title: string;
  workspaceKey: string;
  workspaceName: string;
  stateName: string;
  stateType: string;
  stateColor: string;
  isWorker: boolean;
  hours: Record<string, number>;
  total: number;
}

export interface TimesheetWeek {
  userId: string;
  week: TimesheetWeekRange;
  today: string;
  editableFrom: string;
  editable: boolean;
  holidays: { day: string; name: string }[];
  rows: TimesheetRow[];
  dayTotals: Record<string, number>;
  weekTotal: number;
  canReview: boolean;
  // Owners, HR and the admin (timesheet-export.patch); worked out on every load.
  canExport: boolean;
}

export interface TimesheetTeamWeek {
  week: TimesheetWeekRange;
  people: {
    userId: string;
    name: string;
    email: string;
    image: string | null;
    teams: string[];
    dayTotals: Record<string, number>;
    weekTotal: number;
  }[];
}

export interface TimesheetEntryInput {
  issueId: number;
  day: string;
  hours: number;
}

const q = (day?: string) => (day ? `?day=${day}` : '');

export const getMyTimesheet = (day?: string) => request<TimesheetWeek>(`/timesheet/me${q(day)}`);

export const saveMyTimesheet = (entries: TimesheetEntryInput[]) =>
  request<TimesheetWeek>('/timesheet/me', { method: 'PUT', body: JSON.stringify({ entries }) });

export const getTeamTimesheet = (day?: string) =>
  request<TimesheetTeamWeek>(`/timesheet/team${q(day)}`);

export const getPersonTimesheet = (userId: string, day?: string) =>
  request<TimesheetWeek>(`/timesheet/people/${encodeURIComponent(userId)}${q(day)}`);

// The Excel workbook (owners, HR and the admin; the API answers 403 to anyone else).
// It comes back as bytes, not JSON, so it skips request() and is saved through a
// temporary link.
export async function downloadTimesheetExport(from: string, to: string): Promise<void> {
  const res = await fetch(
    `${API_URL}/timesheet/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    { credentials: 'include', cache: 'no-store' },
  );
  if (!res.ok) throw await apiFailure(res);
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename\*=UTF-8''([^;]+)/.exec(disposition);
  const filename = match ? decodeURIComponent(match[1]) : `timesheet_${from}_to_${to}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
