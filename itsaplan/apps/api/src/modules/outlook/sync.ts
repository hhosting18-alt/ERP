import {
  db,
  issue,
  issueFieldValue,
  outlookEventLink,
  project,
  projectMember,
  projectSetting,
  userOutlookAccount,
} from '@repo/db';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { setIssueFieldValue, updateIssue } from '#modules/issues/service';
import { TEMPLATE_SETTING_KEY } from '#modules/templates/install';
import { GraphClient, GraphError, graphFetch, type FetchLike, type GraphEvent } from './graph';
import {
  accessTokenFor,
  getInstanceOutlookConfig,
  isOutlookUsable,
  markSyncResult,
  type InstanceOutlookConfig,
} from './service';

// One sync pass over every connected user, run by the worker every few ticks and on
// demand from the account page.
//
// The rule: an active issue with a due date appears as an all-day event in the
// calendar of its assignee, if that assignee has connected Outlook. Both directions
// are polled, so a change lands within one poll interval either way.
//
//   Issue → Outlook. Issues qualifying for the user with no link get an event; linked
//   issues whose updated_at moved since the last push get patched; links whose issue
//   no longer qualifies (archived, date cleared, reassigned, deleted) have their
//   event removed.
//
//   Outlook → issue. The calendarView delta feed lists what changed in the user's
//   calendar. Only events we created (found in outlook_event_link) are considered:
//   a move changes the issue's start and due date, a renamed subject renames the
//   issue, a deleted event clears the issue's dates so it is not recreated. Events
//   the user created themselves in Outlook are never imported — there is no project
//   for them to land in.
//
//   Template meetings. A project installed from a template that declares a calendar
//   (a "Meeting" type and its date field) puts every such item, dated, into the
//   calendar of every project member who connected Outlook — not only the assignee.
//   They are timed events at the field's value; a move in Outlook writes the field.
//
//   Loop guard. Our own writes echo back through the delta feed. An event whose
//   change key equals the one we stored from our last write is skipped, and after an
//   inbound write the link records the issue's new updated_at so the outbound half
//   does not push it straight back.

// How far the inbound window reaches. A cursor older than the renew age is dropped
// so the window keeps moving forward.
const WINDOW_PAST_DAYS = 30;
const WINDOW_FUTURE_DAYS = 365;
const WINDOW_RENEW_DAYS = 14;

// One pass at a time: the worker and a manual "Sync now" may overlap.
let running: Promise<SyncSummary> | null = null;

export interface SyncSummary {
  users: number;
  created: number;
  updated: number;
  removed: number;
  pulled: number;
  errors: number;
}

export function runOutlookSync(fetchImpl: FetchLike = graphFetch()): Promise<SyncSummary> {
  if (running) return running;
  running = syncAll(fetchImpl).finally(() => {
    running = null;
  });
  return running;
}

async function syncAll(fetchImpl: FetchLike): Promise<SyncSummary> {
  const summary: SyncSummary = {
    users: 0,
    created: 0,
    updated: 0,
    removed: 0,
    pulled: 0,
    errors: 0,
  };
  const config = await getInstanceOutlookConfig();
  if (!isOutlookUsable(config)) return summary;
  const accounts = await db
    .select({ userId: userOutlookAccount.userId })
    .from(userOutlookAccount)
    .where(isNotNull(userOutlookAccount.connectedAt));
  for (const { userId } of accounts) {
    summary.users++;
    try {
      const part = await syncUser(userId, config, fetchImpl);
      summary.created += part.created;
      summary.updated += part.updated;
      summary.removed += part.removed;
      summary.pulled += part.pulled;
      await markSyncResult(userId, { ok: true });
    } catch (err) {
      summary.errors++;
      const message =
        err instanceof GraphError && err.needsReconnect
          ? 'Microsoft no longer accepts the connection. Disconnect and connect Outlook again.'
          : err instanceof Error
            ? err.message
            : String(err);
      console.error(`[outlook] sync failed for user ${userId}: ${message}`);
      await markSyncResult(userId, { ok: false, error: message });
    }
  }
  return summary;
}

// Also exported for the manual per-user sync route.
export async function syncOneUser(
  userId: string,
  fetchImpl: FetchLike = graphFetch(),
): Promise<Omit<SyncSummary, 'users' | 'errors'>> {
  const config = await getInstanceOutlookConfig();
  if (!isOutlookUsable(config)) throw new Error('Outlook is not configured on this instance');
  try {
    const part = await syncUser(userId, config, fetchImpl);
    await markSyncResult(userId, { ok: true });
    return part;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await markSyncResult(userId, { ok: false, error: message });
    throw err;
  }
}

interface QualifyingIssue {
  id: number;
  title: string;
  startDate: string | null;
  dueDate: string;
  updatedAt: Date;
  sequenceNumber: number;
  projectKey: string;
}

// A template meeting: the same identity, with the field's datetime instead of the
// day range. `fieldId` is what an inbound move writes to.
interface MeetingIssue {
  id: number;
  title: string;
  sequenceNumber: number;
  projectKey: string;
  projectId: number;
  fieldId: number;
  start: Date;
  end: Date | null;
  durationMinutes: number;
}

interface InstalledCalendarSetting {
  calendar?: { typeId: number; fieldId: number; durationMinutes: number };
}

// The meetings of every template project the user is a member of, dated.
async function meetingIssuesFor(userId: string): Promise<MeetingIssue[]> {
  const rows = await db
    .select({
      id: issue.id,
      title: issue.title,
      sequenceNumber: issue.sequenceNumber,
      projectKey: project.key,
      projectId: project.id,
      typeId: issue.typeId,
      setting: projectSetting.value,
      start: issueFieldValue.valueDatetime,
      end: issueFieldValue.valueDatetimeEnd,
    })
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .innerJoin(
      projectMember,
      and(eq(projectMember.projectId, project.id), eq(projectMember.userId, userId)),
    )
    .innerJoin(
      projectSetting,
      and(eq(projectSetting.projectId, project.id), eq(projectSetting.key, TEMPLATE_SETTING_KEY)),
    )
    .innerJoin(
      issueFieldValue,
      and(
        eq(issueFieldValue.issueId, issue.id),
        eq(issueFieldValue.fieldId, sql`(${projectSetting.value}->'calendar'->>'fieldId')::int`),
      ),
    )
    .where(
      and(
        isNull(issue.archivedAt),
        isNotNull(issueFieldValue.valueDatetime),
        eq(issue.typeId, sql`(${projectSetting.value}->'calendar'->>'typeId')::int`),
      ),
    );
  const out: MeetingIssue[] = [];
  for (const r of rows) {
    const calendar = (r.setting as InstalledCalendarSetting | null)?.calendar;
    if (!calendar || !r.start) continue;
    out.push({
      id: r.id,
      title: r.title,
      sequenceNumber: r.sequenceNumber,
      projectKey: r.projectKey,
      projectId: r.projectId,
      fieldId: calendar.fieldId,
      start: r.start,
      end: r.end,
      durationMinutes: calendar.durationMinutes,
    });
  }
  return out;
}

// Graph wants a local-looking timestamp plus a zone; the value is sent as UTC.
function graphUtc(d: Date): string {
  return d.toISOString().slice(0, 19);
}

export function meetingEventInput(m: MeetingIssue) {
  const appUrl = (process.env.APP_URL ?? '').replace(/\/+$/, '');
  const end = m.end ?? new Date(m.start.getTime() + m.durationMinutes * 60_000);
  return {
    subject: `${m.projectKey}-${m.sequenceNumber} ${m.title}`,
    body: {
      contentType: 'text' as const,
      content: `${m.projectKey}-${m.sequenceNumber} in Silly Board\n${appUrl}/project/${m.projectKey}/issue/${m.sequenceNumber}`,
    },
    isAllDay: false,
    start: { dateTime: graphUtc(m.start), timeZone: 'UTC' },
    end: { dateTime: graphUtc(end), timeZone: 'UTC' },
  };
}

function meetingFingerprint(input: ReturnType<typeof meetingEventInput>): string {
  return `${input.subject}|${input.start.dateTime}|${input.end.dateTime}`;
}

async function syncUser(
  userId: string,
  config: InstanceOutlookConfig,
  fetchImpl: FetchLike,
): Promise<Omit<SyncSummary, 'users' | 'errors'>> {
  const token = await accessTokenFor(userId, config, fetchImpl);
  const graph = new GraphClient(token, fetchImpl);
  const out = { created: 0, updated: 0, removed: 0, pulled: 0 };

  // Inbound first, so a move made in Outlook wins over a stale push of the same
  // issue in this pass.
  out.pulled = await pullFromOutlook(userId, graph);

  const qualifying = (await db
    .select({
      id: issue.id,
      title: issue.title,
      startDate: issue.startDate,
      dueDate: issue.dueDate,
      updatedAt: issue.updatedAt,
      sequenceNumber: issue.sequenceNumber,
      projectKey: project.key,
    })
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .where(
      and(eq(issue.assigneeUserId, userId), isNull(issue.archivedAt), isNotNull(issue.dueDate)),
    )) as QualifyingIssue[];

  const meetings = await meetingIssuesFor(userId);
  const meetingIds = new Set(meetings.map((m) => m.id));

  const links = await db.select().from(outlookEventLink).where(eq(outlookEventLink.userId, userId));
  const linkByIssue = new Map(links.map((l) => [l.issueId, l]));
  const qualifyingIds = new Set(qualifying.map((q) => q.id));

  // Links whose issue no longer qualifies for this user's calendar.
  for (const link of links) {
    if (qualifyingIds.has(link.issueId) || meetingIds.has(link.issueId)) continue;
    await graph.deleteEvent(link.eventId);
    await db.delete(outlookEventLink).where(eq(outlookEventLink.id, link.id));
    out.removed++;
  }

  // Template meetings: pushed when their subject or times differ from what the
  // calendar last received.
  for (const m of meetings) {
    const link = linkByIssue.get(m.id);
    const input = meetingEventInput(m);
    const fingerprint = meetingFingerprint(input);
    if (!link) {
      const created = await graph.createEvent(input);
      await db
        .insert(outlookEventLink)
        .values({
          issueId: m.id,
          userId,
          eventId: created.id,
          etag: created['@odata.etag'] ?? null,
          fingerprint,
          lastOutboundAt: sql`now()`,
        })
        .onConflictDoNothing();
      out.created++;
      continue;
    }
    if (link.fingerprint === fingerprint) continue;
    const updated = await graph.updateEvent(link.eventId, input);
    await db
      .update(outlookEventLink)
      .set({ etag: updated['@odata.etag'] ?? link.etag, fingerprint, lastOutboundAt: sql`now()` })
      .where(eq(outlookEventLink.id, link.id));
    out.updated++;
  }

  for (const q of qualifying) {
    // A meeting that is also assigned with a due date is one calendar entry, the
    // meeting one.
    if (meetingIds.has(q.id)) continue;
    const link = linkByIssue.get(q.id);
    const input = eventInput(q);
    if (!link) {
      const created = await graph.createEvent(input);
      await db
        .insert(outlookEventLink)
        .values({
          issueId: q.id,
          userId,
          eventId: created.id,
          etag: created['@odata.etag'] ?? null,
          // The exact stored value, not the ms-truncated Date, so the comparison on
          // the next pass is equal rather than a hair behind.
          issueUpdatedAt: sql`(select updated_at from issue where id = ${q.id})`,
          lastOutboundAt: sql`now()`,
        })
        .onConflictDoNothing();
      out.created++;
      continue;
    }
    if (link.issueUpdatedAt && link.issueUpdatedAt.getTime() >= q.updatedAt.getTime()) continue;
    const updated = await graph.updateEvent(link.eventId, input);
    await db
      .update(outlookEventLink)
      .set({
        etag: updated['@odata.etag'] ?? link.etag,
        issueUpdatedAt: sql`(select updated_at from issue where id = ${q.id})`,
        lastOutboundAt: sql`now()`,
      })
      .where(eq(outlookEventLink.id, link.id));
    out.updated++;
  }
  return out;
}

// The calendar entry an issue becomes: an all-day event from its start date (or its
// due date when it has none) through its due date. Graph all-day events end on the
// exclusive next midnight.
export function eventInput(q: QualifyingIssue) {
  const startDate = q.startDate && q.startDate <= q.dueDate ? q.startDate : q.dueDate;
  const appUrl = (process.env.APP_URL ?? '').replace(/\/+$/, '');
  return {
    subject: `${q.projectKey}-${q.sequenceNumber} ${q.title}`,
    body: {
      contentType: 'text' as const,
      content: `${q.projectKey}-${q.sequenceNumber} in Silly Board\n${appUrl}/project/${q.projectKey}/issue/${q.sequenceNumber}`,
    },
    isAllDay: true,
    start: { dateTime: `${startDate}T00:00:00`, timeZone: 'UTC' },
    end: { dateTime: `${addDays(q.dueDate, 1)}T00:00:00`, timeZone: 'UTC' },
  };
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// The calendar date of a Graph event boundary. All-day events carry midnight of the
// day; timed events were requested in UTC, so the date part is the UTC day.
function dateOf(value: { dateTime: string } | undefined): string | null {
  const s = value?.dateTime?.slice(0, 10);
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

// Strips the "KEY-12 " prefix our own subjects carry, so a user who kept it while
// renaming does not end up with the identifier duplicated in the title.
export function titleFromSubject(
  subject: string,
  projectKey: string,
  sequenceNumber: number,
): string {
  const prefix = `${projectKey}-${sequenceNumber}`;
  const trimmed = subject.trim();
  if (trimmed.startsWith(prefix))
    return trimmed
      .slice(prefix.length)
      .replace(/^[\s:–-]+/, '')
      .trim();
  return trimmed;
}

interface LinkedMeeting {
  issueId: number;
  projectId: number;
  projectKey: string;
  sequenceNumber: number;
  title: string;
  fieldId: number;
  fieldType: string;
  start: Date | null;
  end: Date | null;
  durationMinutes: number;
}

// The template calendar of a linked issue's project, if the issue is one of its
// meetings. Null for an ordinary due-date entry.
async function meetingByIssue(issueId: number): Promise<LinkedMeeting | null> {
  const rows = await db
    .select({
      issueId: issue.id,
      projectId: project.id,
      projectKey: project.key,
      sequenceNumber: issue.sequenceNumber,
      title: issue.title,
      typeId: issue.typeId,
      setting: projectSetting.value,
    })
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .innerJoin(
      projectSetting,
      and(eq(projectSetting.projectId, project.id), eq(projectSetting.key, TEMPLATE_SETTING_KEY)),
    )
    .where(eq(issue.id, issueId));
  const row = rows[0];
  const calendar = (row?.setting as InstalledCalendarSetting | null)?.calendar;
  if (!row || !calendar || row.typeId !== calendar.typeId) return null;
  const values = await db
    .select({
      start: issueFieldValue.valueDatetime,
      end: issueFieldValue.valueDatetimeEnd,
    })
    .from(issueFieldValue)
    .where(
      and(eq(issueFieldValue.issueId, issueId), eq(issueFieldValue.fieldId, calendar.fieldId)),
    );
  const fieldRows = await db.execute<{ field_type: string }>(
    sql`select field_type from custom_field where id = ${calendar.fieldId}`,
  );
  return {
    issueId: row.issueId,
    projectId: row.projectId,
    projectKey: row.projectKey,
    sequenceNumber: row.sequenceNumber,
    title: row.title,
    fieldId: calendar.fieldId,
    fieldType: fieldRows[0]?.field_type ?? 'datetime',
    start: values[0]?.start ?? null,
    end: values[0]?.end ?? null,
    durationMinutes: calendar.durationMinutes,
  };
}

// A Graph boundary requested in UTC, as an instant. All-day boundaries are midnight.
function instantOf(value: { dateTime: string } | undefined): Date | null {
  if (!value?.dateTime) return null;
  const d = new Date(`${value.dateTime.slice(0, 19)}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Applies an Outlook change to a template meeting: a move writes the date field, a
// renamed subject renames the issue. Returns 1 when something was written.
async function pullMeeting(
  meeting: LinkedMeeting,
  ev: GraphEvent,
  linkId: number,
  etag: string | null,
  userId: string,
): Promise<number> {
  let wrote = false;
  const start = instantOf(ev.start);
  const end = instantOf(ev.end);
  if (start && (!meeting.start || start.getTime() !== meeting.start.getTime())) {
    const value = start.toISOString();
    if (meeting.fieldType === 'datetime_range') {
      await setIssueFieldValue(
        meeting.projectId,
        meeting.issueId,
        meeting.fieldId,
        { value, valueEnd: end ? end.toISOString() : null },
        userId,
      );
    } else {
      await setIssueFieldValue(
        meeting.projectId,
        meeting.issueId,
        meeting.fieldId,
        { value },
        userId,
      );
    }
    meeting.start = start;
    meeting.end = meeting.fieldType === 'datetime_range' ? end : null;
    wrote = true;
  } else if (
    meeting.fieldType === 'datetime_range' &&
    end &&
    (!meeting.end || end.getTime() !== meeting.end.getTime())
  ) {
    await setIssueFieldValue(
      meeting.projectId,
      meeting.issueId,
      meeting.fieldId,
      { value: meeting.start?.toISOString() ?? null, valueEnd: end.toISOString() },
      userId,
    );
    meeting.end = end;
    wrote = true;
  }
  if (ev.subject !== undefined) {
    const title = titleFromSubject(ev.subject, meeting.projectKey, meeting.sequenceNumber);
    if (title.length > 0 && title !== meeting.title) {
      await updateIssue(meeting.issueId, { title }, userId);
      meeting.title = title;
      wrote = true;
    }
  }
  if (!wrote) {
    await db.update(outlookEventLink).set({ etag }).where(eq(outlookEventLink.id, linkId));
    return 0;
  }
  // Record what the calendar now holds so the outbound half does not push it back.
  const fingerprint = meetingFingerprint(
    meetingEventInput({
      id: meeting.issueId,
      title: meeting.title,
      sequenceNumber: meeting.sequenceNumber,
      projectKey: meeting.projectKey,
      projectId: meeting.projectId,
      fieldId: meeting.fieldId,
      start: meeting.start ?? new Date(),
      end: meeting.end,
      durationMinutes: meeting.durationMinutes,
    }),
  );
  await db
    .update(outlookEventLink)
    .set({ etag, fingerprint, lastInboundAt: sql`now()` })
    .where(eq(outlookEventLink.id, linkId));
  return 1;
}

async function pullFromOutlook(userId: string, graph: GraphClient): Promise<number> {
  const rows = await db
    .select({
      deltaLink: userOutlookAccount.deltaLink,
      deltaWindowStart: userOutlookAccount.deltaWindowStart,
    })
    .from(userOutlookAccount)
    .where(eq(userOutlookAccount.userId, userId));
  const account = rows[0];
  if (!account) return 0;

  const now = new Date();
  const stale =
    !account.deltaWindowStart ||
    now.getTime() - account.deltaWindowStart.getTime() > WINDOW_RENEW_DAYS * 86_400_000;
  const windowStart = new Date(now.getTime() - WINDOW_PAST_DAYS * 86_400_000);
  const windowEnd = new Date(now.getTime() + WINDOW_FUTURE_DAYS * 86_400_000);
  const useDelta = stale ? null : account.deltaLink;

  let feed: { events: GraphEvent[]; deltaLink: string };
  try {
    feed = await graph.eventsDelta(useDelta, { start: windowStart, end: windowEnd });
  } catch (err) {
    // A cursor Graph no longer recognises (410 Gone) means: start over with a fresh
    // window. Anything else is a real failure.
    if (useDelta && err instanceof GraphError && err.status === 410) {
      feed = await graph.eventsDelta(null, { start: windowStart, end: windowEnd });
    } else {
      throw err;
    }
  }

  let pulled = 0;
  // The first pass over a fresh window lists every event in it, including ones we
  // just wrote; the etag guard below keeps those from being treated as changes.
  for (const ev of feed.events) {
    const linkRows = await db
      .select()
      .from(outlookEventLink)
      .where(and(eq(outlookEventLink.userId, userId), eq(outlookEventLink.eventId, ev.id)));
    const link = linkRows[0];
    if (!link) continue;

    // A meeting link: the entry follows the template's date field, not the due date.
    const meeting = link.fingerprint != null ? await meetingByIssue(link.issueId) : null;

    if (ev['@removed']) {
      // The user deleted the entry in Outlook: honour it by clearing the date(s), which
      // also takes the issue out of the qualifying set so it is not recreated.
      if (meeting) {
        await setIssueFieldValue(
          meeting.projectId,
          meeting.issueId,
          meeting.fieldId,
          { value: null },
          userId,
        );
      } else {
        await updateIssue(link.issueId, { startDate: null, dueDate: null }, userId);
      }
      await db.delete(outlookEventLink).where(eq(outlookEventLink.id, link.id));
      pulled++;
      continue;
    }

    const etag = ev['@odata.etag'] ?? null;
    if (etag && link.etag && etag === link.etag) continue; // our own write echoing back

    if (meeting) {
      pulled += await pullMeeting(meeting, ev, link.id, etag, userId);
      continue;
    }

    const current = (
      await db
        .select({
          title: issue.title,
          startDate: issue.startDate,
          dueDate: issue.dueDate,
          sequenceNumber: issue.sequenceNumber,
          projectKey: project.key,
        })
        .from(issue)
        .innerJoin(project, eq(project.id, issue.projectId))
        .where(eq(issue.id, link.issueId))
    )[0];
    if (!current) continue;

    const patch: { title?: string; startDate?: string | null; dueDate?: string | null } = {};
    const start = dateOf(ev.start);
    const endRaw = dateOf(ev.end);
    if (start && endRaw) {
      // All-day ends are exclusive; a timed event that ends the same day it starts
      // is a one-day entry.
      const due = ev.isAllDay ? addDays(endRaw, -1) : endRaw;
      const dueDate = due < start ? start : due;
      const startDate = start === dueDate ? null : start;
      if (dueDate !== current.dueDate) patch.dueDate = dueDate;
      if (startDate !== current.startDate) patch.startDate = startDate;
    }
    if (ev.subject !== undefined) {
      const title = titleFromSubject(ev.subject, current.projectKey, current.sequenceNumber);
      if (title.length > 0 && title !== current.title) patch.title = title;
    }

    if (Object.keys(patch).length > 0) {
      await updateIssue(link.issueId, patch, userId);
      // Record the new updated_at so the outbound half does not push this change
      // straight back to the calendar it came from.
      await db
        .update(outlookEventLink)
        .set({
          etag,
          lastInboundAt: sql`now()`,
          issueUpdatedAt: sql`(select updated_at from issue where id = ${link.issueId})`,
        })
        .where(eq(outlookEventLink.id, link.id));
      pulled++;
    } else {
      await db.update(outlookEventLink).set({ etag }).where(eq(outlookEventLink.id, link.id));
    }
  }

  await db
    .update(userOutlookAccount)
    .set({ deltaLink: feed.deltaLink, deltaWindowStart: stale ? now : account.deltaWindowStart })
    .where(eq(userOutlookAccount.userId, userId));
  return pulled;
}
