import ExcelJS from 'exceljs';
import {
  ATTENDANCE_TIMEZONE,
  daysBetween,
  leaveWorkingDays,
  loadRegister,
  personDays,
  requireManager,
  summarize,
  timeInZone,
  visiblePeople,
  weekday,
  type DayStatus,
} from './service';
import { LEAVE_DAYS_PER_MONTH, balanceDayFor, leaveBalances } from './balance';

// The attendance workbook (Zescorp). Sheets, in order:
//   Summary     one row per person: working days, present, absent, leave, holidays, %,
//               and the leave balance (leave-balance.patch)
//   Register    one row per person, one column per day, a letter per cell
//   Leaves      every leave in the range
//   Holidays    the company holidays in the range (Sundays are always off)
//   Leave balance  each person's paid leave: earned, taken, booked, corrected, left
//   <person>    one sheet per person: each day with its status and times
// Built for the same people and range the overview shows.

const CODE: Record<DayStatus, string> = {
  present: 'P',
  absent: 'A',
  leave: 'L',
  holiday: 'H',
  weekend: 'S',
  today: '·',
  upcoming: '',
  before_join: '–',
};

const LABEL: Record<DayStatus, string> = {
  present: 'Present',
  absent: 'Absent',
  leave: 'On leave',
  holiday: 'Holiday',
  weekend: 'Sunday',
  today: 'Not marked yet',
  upcoming: '',
  before_join: 'Before joining',
};

const FILL: Partial<Record<DayStatus, string>> = {
  present: 'FFC6EFCE',
  absent: 'FFFFC7CE',
  leave: 'FFDDEBF7',
  holiday: 'FFEDEDED',
  weekend: 'FFEDEDED',
};

const LEAVE_LABEL: Record<string, string> = {
  casual: 'Casual',
  sick: 'Sick',
  earned: 'Earned',
  unpaid: 'Unpaid',
  other: 'Other',
};

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function header(sheet: ExcelJS.Worksheet) {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF33302A' } };
  row.alignment = { vertical: 'middle' };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

// Excel sheet names: at most 31 characters, none of []:*?/\, unique.
function sheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Person').slice(0, 28);
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base.slice(0, 26)} ${n}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

function hours(inAt: Date | undefined, outAt: Date | null | undefined): number | null {
  if (!inAt || !outAt) return null;
  return Math.round(((outAt.getTime() - inAt.getTime()) / 3_600_000) * 100) / 100;
}

export async function exportAttendance(
  managerId: string,
  opts: { from: string; to: string; teamId?: number },
): Promise<{ buffer: ArrayBuffer; filename: string }> {
  const access = await requireManager(managerId);
  const people = await visiblePeople(access, opts.teamId);
  const ids = people.map((p) => p.userId);
  const reg = await loadRegister(ids, opts.from, opts.to);
  const days = daysBetween(opts.from, opts.to);
  const statusesBy = new Map(people.map((p) => [p.userId, personDays(reg, p.userId, p.joinDay, days)]));
  // Balances as of today, or as of the end of a range that is already over.
  const balanceDay = balanceDayFor(opts.to);
  const balances = await leaveBalances(people, balanceDay);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Zescorp ERP';
  wb.created = new Date();

  // Summary
  const summary = wb.addWorksheet('Summary');
  summary.columns = [
    { header: 'Member', key: 'name', width: 26 },
    { header: 'Email', key: 'email', width: 30 },
    { header: 'Teams', key: 'teams', width: 26 },
    { header: 'Working days', key: 'working', width: 14 },
    { header: 'Present', key: 'present', width: 10 },
    { header: 'Absent', key: 'absent', width: 10 },
    { header: 'Leave days', key: 'leave', width: 12 },
    { header: 'Sundays & holidays', key: 'holidays', width: 19 },
    { header: 'Attendance %', key: 'pct', width: 14 },
    { header: `Leave days left (${balanceDay})`, key: 'leaveLeft', width: 24 },
  ];
  header(summary);
  for (const p of people) {
    const s = summarize(statusesBy.get(p.userId)!, days, reg.ctx);
    summary.addRow({
      name: p.name,
      email: p.email,
      teams: p.teams.join(', '),
      working: s.workingDays,
      present: s.present,
      absent: s.absent,
      leave: s.leave,
      holidays: s.holidays,
      pct: s.attendancePct == null ? '' : s.attendancePct / 100,
      leaveLeft: balances.get(p.userId)!.available,
    });
  }
  summary.getColumn('pct').numFmt = '0.0%';
  summary.autoFilter = { from: 'A1', to: 'J1' };
  summary.addRow([]);
  summary.addRow([`Period: ${opts.from} to ${opts.to}`]);
  summary.addRow([`Days are counted in ${ATTENDANCE_TIMEZONE} time. Sundays are always off.`]);
  summary.addRow(['Attendance % = present ÷ (present + absent); leave and holidays are not counted against it.']);
  summary.addRow([
    `Leave days left = paid leave that can still be taken: ${LEAVE_DAYS_PER_MONTH} days earned each month, ` +
      'unused days carry over until 31 December. See the Leave balance sheet.',
  ]);

  // Register
  const register = wb.addWorksheet('Register');
  register.addRow(['Member', ...days.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`)]);
  register.addRow(['', ...days.map((d) => WEEKDAY[weekday(d)])]);
  header(register);
  register.getRow(2).font = { italic: true };
  register.views = [{ state: 'frozen', xSplit: 1, ySplit: 2 }];
  register.getColumn(1).width = 26;
  for (let c = 2; c <= days.length + 1; c++) register.getColumn(c).width = 6;
  for (const p of people) {
    const statuses = statusesBy.get(p.userId)!;
    const row = register.addRow([p.name, ...statuses.map((s) => CODE[s])]);
    statuses.forEach((s, i) => {
      const cell = row.getCell(i + 2);
      cell.alignment = { horizontal: 'center' };
      const fill = FILL[s];
      if (fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    });
  }
  register.addRow([]);
  register.addRow(['Key: P present · A absent · L leave · H holiday · S Sunday · – before joining · blank = ahead']);

  // Leaves
  const leaves = wb.addWorksheet('Leaves');
  leaves.columns = [
    { header: 'Member', key: 'name', width: 26 },
    { header: 'Email', key: 'email', width: 30 },
    { header: 'From', key: 'from', width: 12 },
    { header: 'To', key: 'to', width: 12 },
    { header: 'Working days', key: 'days', width: 14 },
    { header: 'Type', key: 'type', width: 10 },
    { header: 'Reason', key: 'reason', width: 40 },
    { header: 'Status', key: 'status', width: 11 },
    { header: 'Applied on', key: 'applied', width: 12 },
  ];
  header(leaves);
  const byId = new Map(people.map((p) => [p.userId, p]));
  for (const l of reg.leaves) {
    const p = byId.get(l.userId);
    leaves.addRow({
      name: p?.name ?? '',
      email: p?.email ?? '',
      from: l.startDate,
      to: l.endDate,
      days: leaveWorkingDays(l.startDate, l.endDate, reg.ctx.holidays),
      type: LEAVE_LABEL[l.leaveType] ?? l.leaveType,
      reason: l.reason,
      status: l.status === 'cancelled' ? 'Cancelled' : 'Taken',
      applied: l.createdAt.toISOString().slice(0, 10),
    });
  }
  leaves.autoFilter = { from: 'A1', to: 'I1' };

  // Holidays
  const hol = wb.addWorksheet('Holidays');
  hol.columns = [
    { header: 'Date', key: 'day', width: 12 },
    { header: 'Day', key: 'weekday', width: 8 },
    { header: 'Holiday', key: 'name', width: 34 },
  ];
  header(hol);
  for (const h of reg.holidays) hol.addRow({ day: h.day, weekday: WEEKDAY[weekday(h.day)], name: h.name });

  // Leave balance
  const bal = wb.addWorksheet('Leave balance');
  bal.columns = [
    { header: 'Member', key: 'name', width: 26 },
    { header: 'Email', key: 'email', width: 30 },
    { header: 'Year', key: 'year', width: 7 },
    { header: 'As of', key: 'asOf', width: 12 },
    { header: 'Earned so far', key: 'earned', width: 14 },
    { header: 'Correction', key: 'adjustment', width: 12 },
    { header: 'Taken', key: 'taken', width: 9 },
    { header: 'Booked ahead', key: 'booked', width: 14 },
    { header: 'Available now', key: 'available', width: 15 },
    { header: 'Left for the year', key: 'leftForYear', width: 17 },
    { header: 'Correction note', key: 'note', width: 34 },
  ];
  header(bal);
  for (const p of people) {
    const b = balances.get(p.userId)!;
    const row = bal.addRow({
      name: p.name,
      email: p.email,
      year: b.year,
      asOf: b.asOf,
      earned: b.earned,
      adjustment: b.adjustment,
      taken: b.taken,
      booked: b.booked,
      available: b.available,
      leftForYear: b.leftForYear,
      note: b.adjustmentNote ?? '',
    });
    row.getCell('available').font = { bold: true };
    if (b.available < 0)
      row.getCell('available').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
  }
  bal.autoFilter = { from: 'A1', to: 'K1' };
  bal.addRow([]);
  bal.addRow([
    `${LEAVE_DAYS_PER_MONTH} paid leave days are earned at the start of each month (from the month the ` +
      'account was created). Unused days carry over to the next month and lapse on 31 December.',
  ]);
  bal.addRow([
    'Available now = what can still be taken this month or later, never borrowing from a month not yet ' +
      'started. Left for the year = everything the year earns, less what is taken or booked. Unpaid ' +
      'leave does not use the balance.',
  ]);

  // One sheet per person
  const used = new Set(['summary', 'register', 'leaves', 'holidays', 'leave balance']);
  for (const p of people) {
    const sheet = wb.addWorksheet(sheetName(p.name, used));
    sheet.columns = [
      { header: 'Date', key: 'day', width: 12 },
      { header: 'Day', key: 'weekday', width: 7 },
      { header: 'Status', key: 'status', width: 16 },
      { header: 'Check-in', key: 'in', width: 10 },
      { header: 'Check-out', key: 'out', width: 10 },
      { header: 'Hours', key: 'hours', width: 8 },
      { header: 'Note', key: 'note', width: 40 },
    ];
    header(sheet);
    const statuses = statusesBy.get(p.userId)!;
    days.forEach((d, i) => {
      const r = reg.recordMap.get(`${p.userId}|${d}`);
      const leave = reg.leaves.find(
        (l) => l.userId === p.userId && l.status === 'approved' && l.startDate <= d && l.endDate >= d,
      );
      const s = statuses[i];
      const note =
        s === 'leave' && leave
          ? `${LEAVE_LABEL[leave.leaveType] ?? leave.leaveType} leave${leave.reason ? `: ${leave.reason}` : ''}`
          : s === 'holiday'
            ? (reg.holidays.find((h) => h.day === d)?.name ?? '')
            : r?.source === 'manager'
              ? `Marked by a manager${r.note ? `: ${r.note}` : ''}`
              : (r?.note ?? '');
      const row = sheet.addRow({
        day: d,
        weekday: WEEKDAY[weekday(d)],
        status: LABEL[s],
        in: r?.source === 'self' ? timeInZone(r.checkedInAt) : '',
        out: r?.source === 'self' ? (timeInZone(r.checkedOutAt) ?? '') : '',
        hours: r?.source === 'self' ? (hours(r.checkedInAt, r.checkedOutAt) ?? '') : '',
        note,
      });
      const fill = FILL[s];
      if (fill) row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    });
    const s = summarize(statuses, days, reg.ctx);
    sheet.addRow([]);
    sheet.addRow([
      'Totals',
      '',
      `Present ${s.present} · Absent ${s.absent} · Leave ${s.leave} · Off ${s.holidays}` +
        (s.attendancePct == null ? '' : ` · ${s.attendancePct}%`),
    ]).font = { bold: true };
    const b = balances.get(p.userId)!;
    sheet.addRow([
      'Leave balance',
      '',
      `Available now ${b.available} · Taken ${b.taken} · Booked ${b.booked} · Earned ${b.earned}` +
        (b.adjustment ? ` · Correction ${b.adjustment > 0 ? '+' : ''}${b.adjustment}` : '') +
        ` (${b.year}, as of ${b.asOf})`,
    ]).font = { bold: true };
  }

  const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return { buffer, filename: `attendance_${opts.from}_to_${opts.to}.xlsx` };
}
