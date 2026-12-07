import { API_URL, apiFailure, request } from '@/lib/api/core/client';

// Attendance (Zescorp): one register per person. Served by
// apps/api/src/modules/attendance. Days are YYYY-MM-DD in India time.

export type DayStatus =
  | 'present'
  | 'absent'
  | 'leave'
  | 'holiday'
  | 'weekend'
  | 'today'
  | 'upcoming'
  | 'before_join';

export type LeaveType = 'casual' | 'sick' | 'earned' | 'unpaid' | 'other';
export const LEAVE_TYPES: LeaveType[] = ['casual', 'sick', 'earned', 'unpaid', 'other'];

export interface AttendanceSummary {
  workingDays: number;
  present: number;
  absent: number;
  leave: number;
  holidays: number;
  attendancePct: number | null;
}

export interface AttendanceRecord {
  day: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  source: 'self' | 'manager';
  note: string | null;
}

export interface Leave {
  id: number;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  startDate: string;
  endDate: string;
  leaveType: LeaveType;
  reason: string;
  status: 'approved' | 'cancelled';
  days: number;
  createdAt: string;
}

export interface Holiday {
  day: string;
  name: string;
}

// Paid leave balance (leave-balance.patch): 2 days earned each month, carried over
// within the calendar year, lapsing on 1 January. Unpaid leave does not use it.
export interface LeaveBalance {
  year: number;
  asOf: string;
  perMonth: number;
  accrualStartMonth: number | null;
  earned: number;
  earnedYear: number;
  taken: number;
  booked: number;
  adjustment: number;
  adjustmentNote: string | null;
  // What can still be taken now (this month or later). Negative when overdrawn.
  available: number;
  leftForYear: number;
  // available for a leave starting in each month (0 = January); null when past.
  availableByMonth: (number | null)[];
}

export const PAID_LEAVE_TYPES: LeaveType[] = ['casual', 'sick', 'earned', 'other'];

export interface AttendanceDay {
  day: string;
  status: DayStatus;
  checkInTime: string | null;
  checkOutTime: string | null;
}

export interface MyAttendance {
  timezone: string;
  today: string;
  todayOff: 'sunday' | 'holiday' | null;
  todayRecord: AttendanceRecord | null;
  todayLeave: boolean;
  from: string;
  to: string;
  days: AttendanceDay[];
  summary: AttendanceSummary;
  leaves: Leave[];
  holidays: Holiday[];
  balance: LeaveBalance;
  canManage: boolean;
  canEdit: boolean;
  canManageHolidays: boolean;
}

export interface OverviewMember {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  joinDay: string;
  teams: string[];
  // Whether the caller may change this person's days (owner, HR or admin over them).
  canEdit: boolean;
  summary: AttendanceSummary;
  balance: LeaveBalance;
  days: DayStatus[];
}

export interface AttendanceOverview {
  from: string;
  to: string;
  today: string;
  timezone: string;
  dates: string[];
  members: OverviewMember[];
  leaves: Leave[];
  holidays: Holiday[];
  teams: { id: number; name: string }[];
  allPeople: boolean;
  canEdit: boolean;
  canManageHolidays: boolean;
  totals: { people: number; presentToday: number; onLeaveToday: number };
}

export interface PersonDay extends AttendanceDay {
  source: 'self' | 'manager' | null;
  note: string | null;
  leaveType: LeaveType | null;
  holiday: string | null;
}

export interface PersonDetail {
  userId: string;
  from: string;
  to: string;
  today: string;
  canEdit: boolean;
  summary: AttendanceSummary;
  balance: LeaveBalance;
  days: PersonDay[];
}

// What a correction sets a day to; 'auto' removes the correction.
export type DayEdit = 'present' | 'absent' | 'leave' | 'auto';

export interface SetDayInput {
  userId: string;
  day: string;
  status: DayEdit;
  checkIn?: string; // HH:MM, India time
  checkOut?: string | null; // HH:MM, India time; null clears it
  leaveType?: LeaveType;
  note?: string;
}

export interface OverviewFilters {
  from: string;
  to: string;
  teamId?: number | null;
  search?: string;
}

function query(params: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const getMyAttendance = (from: string, to: string) =>
  request<MyAttendance>(`/attendance/me${query({ from, to })}`);

export const checkIn = (note?: string) =>
  request<AttendanceRecord>('/attendance/me/check-in', {
    method: 'POST',
    body: JSON.stringify(note ? { note } : {}),
  });

export const checkOut = () =>
  request<AttendanceRecord>('/attendance/me/check-out', { method: 'POST' });

export const applyLeave = (input: {
  startDate: string;
  endDate: string;
  leaveType: LeaveType;
  reason?: string;
}) => request<Leave>('/attendance/leaves', { method: 'POST', body: JSON.stringify(input) });

export const cancelLeave = (leaveId: number) =>
  request<Leave>(`/attendance/leaves/${leaveId}/cancel`, { method: 'POST' });

export const getOverview = (f: OverviewFilters) =>
  request<AttendanceOverview>(
    `/attendance/overview${query({ from: f.from, to: f.to, teamId: f.teamId, search: f.search })}`,
  );

export const getPersonDetail = (userId: string, from: string, to: string) =>
  request<PersonDetail>(`/attendance/people/${encodeURIComponent(userId)}${query({ from, to })}`);

export const setDay = (input: SetDayInput) =>
  request<{ userId: string; day: string; record: AttendanceRecord | null }>('/attendance/records', {
    method: 'PUT',
    body: JSON.stringify(input),
  });

// An owner, HR or the admin corrects a balance: either the days the person should
// have available now, or the correction itself.
export const setLeaveBalance = (
  userId: string,
  input: { year?: number; available?: number; adjustment?: number; note?: string },
) =>
  request<LeaveBalance>(`/attendance/leave-balances/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });

export const listHolidays = (from: string, to: string) =>
  request<Holiday[]>(`/attendance/holidays${query({ from, to })}`);

export const addHoliday = (day: string, name: string) =>
  request<Holiday>('/attendance/holidays', { method: 'POST', body: JSON.stringify({ day, name }) });

export const removeHoliday = (day: string) =>
  request<void>(`/attendance/holidays/${day}`, { method: 'DELETE' });

// The workbook comes back as bytes, not JSON, so it skips request() and is saved
// through a temporary link.
export async function downloadAttendanceExport(f: Omit<OverviewFilters, 'search'>): Promise<void> {
  const res = await fetch(
    `${API_URL}/attendance/export${query({ from: f.from, to: f.to, teamId: f.teamId })}`,
    { credentials: 'include', cache: 'no-store' },
  );
  if (!res.ok) throw await apiFailure(res);
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename\*=UTF-8''([^;]+)/.exec(disposition);
  const filename = match ? decodeURIComponent(match[1]) : `attendance_${f.from}_to_${f.to}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
