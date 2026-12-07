import { t } from 'elysia';

const Day = t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const Hours = t.Record(t.String(), t.Number());
const Week = t.Object({ from: t.String(), to: t.String(), days: t.Array(t.String()) });

export const weekQuery = t.Object({ day: t.Optional(Day) });
export const teamQuery = t.Object({ day: t.Optional(Day), teamId: t.Optional(t.Numeric()) });
export const personParams = t.Object({ userId: t.String() });
export const exportQuery = t.Object({ from: t.Optional(Day), to: t.Optional(Day) });

export const saveBody = t.Object({
  entries: t.Array(
    t.Object({ issueId: t.Number(), day: Day, hours: t.Number({ minimum: 0, maximum: 24 }) }),
    { maxItems: 500 },
  ),
});

export const WeekResponse = t.Object({
  userId: t.String(),
  week: Week,
  today: t.String(),
  editableFrom: t.String(),
  editable: t.Boolean(),
  holidays: t.Array(t.Object({ day: t.String(), name: t.String() })),
  rows: t.Array(
    t.Object({
      issueId: t.Number(),
      groupId: t.Number(),
      groupIdentifier: t.String(),
      groupTitle: t.String(),
      identifier: t.String(),
      title: t.String(),
      workspaceKey: t.String(),
      workspaceName: t.String(),
      stateName: t.String(),
      stateType: t.String(),
      stateColor: t.String(),
      isWorker: t.Boolean(),
      hours: Hours,
      total: t.Number(),
    }),
  ),
  dayTotals: Hours,
  weekTotal: t.Number(),
  canReview: t.Boolean(),
  canExport: t.Boolean(),
});

export const TeamWeekResponse = t.Object({
  week: Week,
  people: t.Array(
    t.Object({
      userId: t.String(),
      name: t.String(),
      email: t.String(),
      image: t.Nullable(t.String()),
      teams: t.Array(t.String()),
      dayTotals: Hours,
      weekTotal: t.Number(),
    }),
  ),
});
