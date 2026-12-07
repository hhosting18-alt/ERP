import { aiAgent, db, timesheetViewGrant, user } from '@repo/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import { grantedSubjects, timesheetReach } from '#modules/timesheet/service';

// Timesheet viewing (Zescorp, payments-timesheet-viewers.patch): the instance admin
// picks, for one person, whose timesheets they can read on top of what their role
// already gives them. Read-only access; nobody can change another person's hours.

export interface TimesheetViewing {
  userId: string;
  // True when the person already reads everyone's (the admin, HR, an owner).
  seesEveryone: boolean;
  subjectUserIds: string[];
}

async function requireHuman(userId: string) {
  const [row] = await db
    .select({ id: user.id, agentId: aiAgent.id })
    .from(user)
    .leftJoin(aiAgent, eq(aiAgent.userId, user.id))
    .where(eq(user.id, userId));
  if (!row) throw new HttpError(404, 'User not found');
  if (row.agentId != null) throw new HttpError(400, 'An AI agent has no timesheet access');
}

export async function getTimesheetViewing(userId: string): Promise<TimesheetViewing> {
  await requireHuman(userId);
  const [reach, subjectUserIds] = await Promise.all([
    timesheetReach(userId),
    grantedSubjects(userId),
  ]);
  return { userId, seesEveryone: reach.all, subjectUserIds };
}

// Replaces the person's whole list. Unknown ids, AI agents and the person themself
// are refused, so a typo never grants nothing silently.
export async function setTimesheetViewing(
  userId: string,
  subjectUserIds: string[],
  grantedBy: string,
): Promise<TimesheetViewing> {
  await requireHuman(userId);
  const wanted = [...new Set(subjectUserIds)];
  if (wanted.includes(userId))
    throw new HttpError(400, 'Everyone already sees their own timesheet');
  if (wanted.length) {
    const found = await db
      .select({ id: user.id })
      .from(user)
      .leftJoin(aiAgent, eq(aiAgent.userId, user.id))
      .where(and(inArray(user.id, wanted), isNull(aiAgent.id)));
    if (found.length !== wanted.length) throw new HttpError(400, 'Unknown person in the list');
  }
  await db.transaction(async (tx) => {
    await tx.delete(timesheetViewGrant).where(eq(timesheetViewGrant.viewerUserId, userId));
    if (wanted.length)
      await tx
        .insert(timesheetViewGrant)
        .values(
          wanted.map((subjectUserId) => ({ viewerUserId: userId, subjectUserId, grantedBy })),
        );
  });
  return getTimesheetViewing(userId);
}
