import { db } from '@repo/db';
import {
  project,
  projectSocialMedia,
  socialMediaOauthGrant,
  socialMediaUser,
} from '@repo/db/schema';
import { eq, lt, sql } from 'drizzle-orm';
import { socialMediaConfig, type SocialMediaConfig } from './config';
import { applyOrganization, PostizError, type OrganizationState } from './postiz-client';
import { desiredMembers } from './service';

// Pushes each due project's desired state to Postiz. A row is due when a change was
// recorded after its last successful push (the triggers in 0133 record them), when it
// has never been pushed, or when its project was deleted and it is not archived yet.
// Claiming moves next_attempt_at forward by the lease, so api replicas and an inline
// launch sync never push the same project at once; a crashed push is retried after it.

const LEASE_SECONDS = 60;
const BATCH = 20;
const MAX_BACKOFF_MS = 30 * 60_000;

interface DueRow {
  id: number;
  projectId: number | null;
  organizationId: string;
  enabled: boolean;
  status: string;
  attempts: number;
}

export interface SyncSummary {
  synced: number;
  failed: number;
}

function backoffMs(attempts: number): number {
  const window = Math.min(MAX_BACKOFF_MS, 30_000 * 2 ** Math.max(0, attempts - 1));
  return Math.floor(window / 2 + (Math.random() * window) / 2);
}

async function claim(where: ReturnType<typeof sql>): Promise<DueRow[]> {
  return (await db.execute(sql`
    UPDATE project_social_media s
       SET next_attempt_at = now() + make_interval(secs => ${LEASE_SECONDS}),
           status = CASE WHEN s.status = 'PENDING' THEN 'PROVISIONING' ELSE s.status END
     WHERE s.id IN (
       SELECT q.id FROM project_social_media q
        WHERE q.status <> 'ARCHIVED' AND q.next_attempt_at <= now() AND ${where}
        ORDER BY q.next_attempt_at, q.id
        FOR UPDATE SKIP LOCKED
        LIMIT ${BATCH})
    RETURNING s.id, s.project_id AS "projectId", s.postiz_organization_id AS "organizationId",
              s.enabled, s.status, s.attempts
  `)) as unknown as DueRow[];
}

async function desiredState(row: DueRow): Promise<OrganizationState> {
  if (row.projectId == null)
    return { name: 'Archived project', active: false, archived: true, members: [] };
  const [p] = await db
    .select({ name: project.name })
    .from(project)
    .where(eq(project.id, row.projectId));
  if (!p) return { name: 'Archived project', active: false, archived: true, members: [] };
  if (!row.enabled) return { name: p.name, active: false, archived: false, members: [] };
  return {
    name: p.name,
    active: true,
    archived: false,
    members: await desiredMembers(row.projectId),
  };
}

async function pushOne(config: SocialMediaConfig, row: DueRow): Promise<boolean> {
  // Taken before the state is read: a change recorded while the push runs is newer
  // than synced_at and makes the row due again.
  const startedAt = new Date();
  const state = await desiredState(row);
  try {
    const result = await applyOrganization(config, row.organizationId, state);
    for (const m of result.members) {
      await db
        .insert(socialMediaUser)
        .values({ erpUserId: m.subject, postizUserId: m.userId })
        .onConflictDoUpdate({
          target: socialMediaUser.erpUserId,
          set: { postizUserId: m.userId, updatedAt: sql`now()` },
        })
        .catch((error) =>
          console.error(`[social-media] user mapping failed subject=${m.subject}:`, error),
        );
    }
    const status = state.archived ? 'ARCHIVED' : state.active ? 'ACTIVE' : 'DISABLED';
    await db
      .update(projectSocialMedia)
      .set({
        status,
        syncedAt: startedAt,
        syncedMemberIds: state.active ? result.members.map((m) => m.subject) : [],
        attempts: 0,
        nextAttemptAt: sql`now()`,
        lastError: null,
        updatedAt: sql`now()`,
      })
      .where(eq(projectSocialMedia.id, row.id));
    console.log(
      `[social-media] op=sync projectId=${row.projectId ?? 'deleted'} postizOrganizationId=${row.organizationId} status=${status} members=${state.members.length}`,
    );
    return true;
  } catch (error) {
    const attempts = row.attempts + 1;
    const pe = error instanceof PostizError ? error : null;
    const message = pe ? pe.message : 'Synchronization failed';
    const category = pe?.category ?? 'internal';
    // A row that never reached Postiz shows FAILED; one that did keeps its status, and
    // the error and the retry show that the latest change has not arrived.
    const neverApplied =
      row.status === 'PENDING' || row.status === 'PROVISIONING' || row.status === 'FAILED';
    await db
      .update(projectSocialMedia)
      .set({
        status: neverApplied ? 'FAILED' : row.status,
        attempts,
        nextAttemptAt: new Date(Date.now() + backoffMs(attempts)),
        lastError: message,
        updatedAt: sql`now()`,
      })
      .where(eq(projectSocialMedia.id, row.id));
    console.error(
      `[social-media] op=sync projectId=${row.projectId ?? 'deleted'} postizOrganizationId=${row.organizationId} status=failed category=${category} attempts=${attempts} error=${message}`,
    );
    if (!pe) console.error('[social-media] unexpected sync error:', error);
    return false;
  }
}

const DUE = sql`(q.synced_at IS NULL OR q.sync_requested_at > q.synced_at OR q.project_id IS NULL)`;

// One pass, called by the worker. reconcileAll re-pushes every row once, which
// repairs anything changed in Postiz by hand.
export async function runSocialMediaSync(reconcileAll = false): Promise<SyncSummary> {
  const config = socialMediaConfig();
  if (!config) return { synced: 0, failed: 0 };
  if (reconcileAll) {
    await db
      .update(projectSocialMedia)
      .set({ syncRequestedAt: sql`now()` })
      .where(sql`${projectSocialMedia.status} <> 'ARCHIVED'`);
  }
  await db
    .delete(socialMediaOauthGrant)
    .where(lt(socialMediaOauthGrant.expiresAt, sql`now() - interval '1 hour'`));
  const summary: SyncSummary = { synced: 0, failed: 0 };
  for (let round = 0; round < 10; round++) {
    const rows = await claim(DUE);
    if (rows.length === 0) break;
    for (const row of rows) {
      if (await pushOne(config, row)) summary.synced++;
      else summary.failed++;
    }
  }
  return summary;
}

// Pushes one project right away, for a launch that finds the user's access still on
// its way. A row another process holds, or one waiting out a backoff, is left alone.
export async function syncProjectNow(projectId: number): Promise<void> {
  const config = socialMediaConfig();
  if (!config) return;
  const [row] = await claim(sql`q.project_id = ${projectId} AND ${DUE}`);
  if (row) await pushOne(config, row);
}
