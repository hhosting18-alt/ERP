import { t } from 'elysia';

// Attendance (Zescorp). Days are YYYY-MM-DD in India time (ATTENDANCE_TIMEZONE).

const Day = t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });

const DayStatus = t.UnionEnum([
  'present',
  'absent',
  'leave',
  'holiday',
  'weekend',
  'today',
  'upcoming',
  'before_join',
]);

export const LeaveTypeSchema = t.UnionEnum(['casual', 'sick', 'earned', 'unpaid', 'other']);

export const rangeQuery = t.Object({
  from: t.Optional(Day),
  to: t.Optional(Day),
});

export const overviewQuery = t.Object({
  from: t.Optional(Day),
  to: t.Optional(Day),
  teamId: t.Optional(t.Numeric()),
  search: t.Optional(t.String({ maxLength: 100 })),
});

const Summary = t.Object({
  workingDays: t.Number(),
  present: t.Number(),
  absent: t.Number(),
  leave: t.Number(),
  holidays: t.Number(),
  attendancePct: t.Nullable(t.Number()),
});

const RecordDto = t.Object({
  day: t.String(),
  checkedInAt: t.String(),
  checkedOutAt: t.Nullable(t.String()),
  checkInTime: t.Nullable(t.String()),
  checkOutTime: t.Nullable(t.String()),
  source: t.UnionEnum(['self', 'manager']),
  note: t.Nullable(t.String()),
});

export const LeaveDto = t.Object({
  id: t.Number(),
  userId: t.String(),
  userName: t.Nullable(t.String()),
  userEmail: t.Nullable(t.String()),
  startDate: t.String(),
  endDate: t.String(),
  leaveType: LeaveTypeSchema,
  reason: t.String(),
  status: t.UnionEnum(['approved', 'cancelled']),
  days: t.Number({ description: 'Working days the leave covers (not Sundays or holidays).' }),
  createdAt: t.String(),
});

const Holiday = t.Object({ day: t.String(), name: t.String() });

// Leave balance (leave-balance.patch): 2 paid days a month, carried over within the
// calendar year, lapsing on 1 January. See balance.ts.
export const LeaveBalanceDto = t.Object({
  year: t.Number(),
  asOf: t.String(),
  perMonth: t.Number(),
  accrualStartMonth: t.Nullable(t.Number()),
  earned: t.Number({ description: 'Paid leave days earned so far this year.' }),
  earnedYear: t.Number({ description: 'Paid leave days the whole year earns.' }),
  taken: t.Number({ description: 'Paid leave days taken this year, up to asOf.' }),
  booked: t.Number({ description: 'Paid leave days booked after asOf this year.' }),
  adjustment: t.Number({ description: 'Correction by an owner, HR or the admin.' }),
  adjustmentNote: t.Nullable(t.String()),
  available: t.Number({ description: 'Days that can still be taken now (this month or later).' }),
  leftForYear: t.Number({ description: 'Days of the year not taken or booked; lapse on 31 December.' }),
  availableByMonth: t.Array(t.Nullable(t.Number())),
});

export const MyAttendanceResponse = t.Object({
  timezone: t.String(),
  today: t.String(),
  todayOff: t.Nullable(t.UnionEnum(['sunday', 'holiday'])),
  todayRecord: t.Nullable(RecordDto),
  todayLeave: t.Boolean(),
  from: t.String(),
  to: t.String(),
  days: t.Array(
    t.Object({
      day: t.String(),
      status: DayStatus,
      checkInTime: t.Nullable(t.String()),
      checkOutTime: t.Nullable(t.String()),
    }),
  ),
  summary: Summary,
  leaves: t.Array(LeaveDto),
  holidays: t.Array(Holiday),
  balance: LeaveBalanceDto,
  canManage: t.Boolean(),
  canEdit: t.Boolean(),
  canManageHolidays: t.Boolean(),
});

export const OverviewResponse = t.Object({
  from: t.String(),
  to: t.String(),
  today: t.String(),
  timezone: t.String(),
  dates: t.Array(t.String()),
  members: t.Array(
    t.Object({
      userId: t.String(),
      name: t.String(),
      email: t.String(),
      image: t.Nullable(t.String()),
      joinDay: t.String(),
      teams: t.Array(t.String()),
      canEdit: t.Boolean(),
      summary: Summary,
      balance: LeaveBalanceDto,
      days: t.Array(DayStatus),
    }),
  ),
  leaves: t.Array(LeaveDto),
  holidays: t.Array(Holiday),
  teams: t.Array(t.Object({ id: t.Number(), name: t.String() })),
  allPeople: t.Boolean(),
  canEdit: t.Boolean(),
  canManageHolidays: t.Boolean(),
  totals: t.Object({ people: t.Number(), presentToday: t.Number(), onLeaveToday: t.Number() }),
});

export const PersonDetailResponse = t.Object({
  userId: t.String(),
  from: t.String(),
  to: t.String(),
  today: t.String(),
  canEdit: t.Boolean(),
  summary: Summary,
  balance: LeaveBalanceDto,
  days: t.Array(
    t.Object({
      day: t.String(),
      status: DayStatus,
      checkInTime: t.Nullable(t.String()),
      checkOutTime: t.Nullable(t.String()),
      source: t.Nullable(t.UnionEnum(['self', 'manager'])),
      note: t.Nullable(t.String()),
      leaveType: t.Nullable(LeaveTypeSchema),
      holiday: t.Nullable(t.String()),
    }),
  ),
});

export const RecordResponse = t.Nullable(RecordDto);

export const checkInBody = t.Object({ note: t.Optional(t.String({ maxLength: 300 })) });

export const applyLeaveBody = t.Object({
  startDate: Day,
  endDate: Day,
  leaveType: t.Optional(LeaveTypeSchema),
  reason: t.Optional(t.String({ maxLength: 1000 })),
});

const Time = t.String({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' });

export const setDayBody = t.Object({
  userId: t.String(),
  day: Day,
  // Plain strings with a pattern, not UnionEnum: Elysia fills a missing optional
  // UnionEnum with its first value, which would turn {present: false} into present.
  status: t.Optional(t.String({ pattern: '^(present|absent|leave|auto)$' })),
  // The body before hr-role-attendance.patch: true = present, false = auto.
  present: t.Optional(t.Boolean()),
  checkIn: t.Optional(Time),
  checkOut: t.Optional(t.Nullable(t.String({ pattern: '^(([01]\\d|2[0-3]):[0-5]\\d)?$' }))),
  leaveType: t.Optional(t.String({ pattern: '^(casual|sick|earned|unpaid|other)$' })),
  note: t.Optional(t.String({ maxLength: 300 })),
});

export const SetDayResponse = t.Object({
  userId: t.String(),
  day: t.String(),
  record: t.Nullable(RecordDto),
});

export const leaveParams = t.Object({ leaveId: t.Numeric() });
export const personParams = t.Object({ userId: t.String() });
export const holidayParams = t.Object({ day: Day });
export const addHolidayBody = t.Object({ day: Day, name: t.String({ minLength: 1, maxLength: 100 }) });
export const HolidayResponse = Holiday;
export const HolidayListResponse = t.Array(Holiday);
export const exportQuery = t.Object({
  from: t.Optional(Day),
  to: t.Optional(Day),
  teamId: t.Optional(t.Numeric()),
});

export const leaveBalanceParams = t.Object({ userId: t.String() });
// Either the correction itself or the days the person should have available now.
export const setLeaveBalanceBody = t.Object({
  year: t.Optional(t.Integer({ minimum: 2000, maximum: 2100 })),
  adjustment: t.Optional(t.Integer({ minimum: -366, maximum: 366 })),
  available: t.Optional(t.Integer({ minimum: -366, maximum: 732 })),
  note: t.Optional(t.String({ maxLength: 300 })),
});
