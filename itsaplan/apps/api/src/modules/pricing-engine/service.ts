import {
  db,
  issue,
  issueType,
  pricingEngineQuote,
  pricingEngineSetup,
  project,
  projectColumn,
  teamMember,
} from '@repo/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import { getInstanceRole, assertFeatureEnabled } from '#shared/access';
import { getProjectByKey, projectFeatures, type ProjectRow } from '#modules/projects/service';
import { getMemberContext } from '#modules/members/service';
import { STATE_TYPE_ORDER } from '#modules/columns/service';
import { createIssue } from '#modules/issues/service';
import { hasFeature, userFeatures } from '#modules/god-access/features';

// The Pricing engine (Zescorp, pricing-engine.patch).
//
// It belongs to the teams named in PRICING_ENGINE_TEAMS (default "Agency"), and is
// reached through one of their workspaces. Who may open it, in a workspace:
//   admin (god) and HR (instance role)   always
//   an owner of the workspace's team     always
//   an owner of the workspace            always
//   any other member of the workspace    when their role grants pricing_engine, or
//                                        the admin switched the Pricing engine (or
//                                        its Studio setup) on for them in god mode
//                                        (pricing-access.patch)
// Everyone else gets 403 from every route here, and no button in the web app.
// The studio setup is one per team, so access to any workspace of the team opens it.

const INSTANCE_WIDE_ROLES = new Set(['god', 'hr']);
const MAX_DOCUMENT_CHARS = 8_000_000;
const DEFAULT_TEAMS = 'Agency';

export function pricingTeams(): string[] {
  // Compose passes an unset variable as an empty string, which also means the default.
  return (process.env.PRICING_ENGINE_TEAMS?.trim() || DEFAULT_TEAMS)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isPricingTeam(teamName: string): boolean {
  return pricingTeams().includes(teamName.trim().toLowerCase());
}

async function ownsTeam(userId: string, teamId: number): Promise<boolean> {
  const rows = await db
    .select({ role: teamMember.role })
    .from(teamMember)
    .where(and(eq(teamMember.teamId, teamId), eq(teamMember.userId, userId)));
  return rows[0]?.role === 'owner';
}

export async function canUsePricing(userId: string, ws: ProjectRow): Promise<boolean> {
  if (!isPricingTeam(ws.teamName)) return false;
  if (INSTANCE_WIDE_ROLES.has(await getInstanceRole(userId))) return true;
  if (await ownsTeam(userId, ws.teamId)) return true;
  const ctx = await getMemberContext(ws.id, userId);
  if (!ctx) return false;
  if (ctx.role === 'owner' || ctx.permissions.pricing_engine.read) return true;
  const features = await userFeatures(userId);
  return features.pricing_engine || features.pricing_studio;
}

// The Studio setup (team, salaries, rate cards, terms) is narrower than the engine
// (admin-access.patch): the instance admin, and the people the admin switched it on
// for in god mode (Users, a person, Features). Owners and HR do not get it by rank.
export async function canEditSetup(userId: string): Promise<boolean> {
  if ((await getInstanceRole(userId)) === 'god') return true;
  return hasFeature(userId, 'pricing_studio');
}

// Creating work items needs the regular work item permission in that workspace on
// top of Pricing engine access: the engine never widens what someone may create.
async function canCreateWorkItems(userId: string, ws: ProjectRow): Promise<boolean> {
  const ctx = await getMemberContext(ws.id, userId);
  return !!ctx && (ctx.role === 'owner' || ctx.permissions.work_items.create);
}

export async function requirePricingWorkspace(userId: string, projectKey: string) {
  const ws = await getProjectByKey(projectKey);
  if (!ws) throw new HttpError(404, `Project '${projectKey}' not found`);
  if (!(await canUsePricing(userId, ws)))
    throw new HttpError(403, 'You do not have access to the Pricing engine');
  return ws;
}

// The card a quote belongs to: a top-level work item of the workspace.
async function requireCard(ws: ProjectRow, issueId: number) {
  const [row] = await db
    .select({
      id: issue.id,
      title: issue.title,
      sequenceNumber: issue.sequenceNumber,
      parentId: issue.parentId,
      columnId: issue.columnId,
    })
    .from(issue)
    .where(and(eq(issue.id, issueId), eq(issue.projectId, ws.id)));
  if (!row) throw new HttpError(404, 'Issue not found');
  if (row.parentId !== null) throw new HttpError(400, 'A subtask has no quote of its own');
  return row;
}

async function projectTypeId(projectId: number): Promise<number | null> {
  const [row] = await db
    .select({ id: issueType.id })
    .from(issueType)
    .where(and(eq(issueType.projectId, projectId), sql`lower(${issueType.name}) = 'project'`));
  return row?.id ?? null;
}

async function columnsOf(projectId: number) {
  return db
    .select({ id: projectColumn.id, stateType: projectColumn.stateType })
    .from(projectColumn)
    .where(eq(projectColumn.projectId, projectId))
    .orderBy(STATE_TYPE_ORDER, projectColumn.position);
}

// Where a new project may be created from a draft: the team's workspaces where the
// caller has Pricing engine access, may create work items, and that have the
// "Project" type and subtasks.
async function createTargets(userId: string, teamId: number) {
  const rows = await db
    .select({ key: project.key })
    .from(project)
    .where(eq(project.teamId, teamId))
    .orderBy(project.key);
  const out: { key: string; name: string }[] = [];
  for (const { key } of rows) {
    const ws = await getProjectByKey(key);
    if (!ws || !projectFeatures(ws).subtasks) continue;
    if (!(await canUsePricing(userId, ws)) || !(await canCreateWorkItems(userId, ws))) continue;
    if ((await projectTypeId(ws.id)) == null) continue;
    out.push({ key: ws.key, name: ws.name });
  }
  return out;
}

export function aiConfigured(): boolean {
  return !!process.env.PRICING_ENGINE_ANTHROPIC_API_KEY?.trim();
}

let engineHtml: string | null = null;
async function loadEngineHtml(): Promise<string> {
  engineHtml ??= await Bun.file(`${import.meta.dir}/engine.html`).text();
  return engineHtml;
}

// Everything the engine needs to open: the page itself, the team's setup and the
// quote (the card's, or the caller's draft when no card is given).
export async function openSession(userId: string, ws: ProjectRow, issueId?: number) {
  const card = issueId != null ? await requireCard(ws, issueId) : null;
  const [setupRows, quoteRows, html] = await Promise.all([
    db
      .select({ data: pricingEngineSetup.data, version: pricingEngineSetup.version })
      .from(pricingEngineSetup)
      .where(eq(pricingEngineSetup.teamId, ws.teamId)),
    db
      .select({ data: pricingEngineQuote.data, version: pricingEngineQuote.version })
      .from(pricingEngineQuote)
      .where(
        card
          ? eq(pricingEngineQuote.issueId, card.id)
          : and(
              eq(pricingEngineQuote.teamId, ws.teamId),
              eq(pricingEngineQuote.draftUserId, userId),
            ),
      ),
    loadEngineHtml(),
  ]);
  const canAddTasks =
    card != null && projectFeatures(ws).subtasks && (await canCreateWorkItems(userId, ws));
  const setupEditable = await canEditSetup(userId);
  return {
    html,
    workspace: { key: ws.key, name: ws.name, teamName: ws.teamName },
    card: card
      ? { id: card.id, identifier: `${ws.key}-${card.sequenceNumber}`, title: card.title }
      : null,
    setup: setupRows[0] ?? null,
    quote: quoteRows[0] ?? null,
    targets: card ? [] : await createTargets(userId, ws.teamId),
    canAddTasks,
    canEditSetup: setupEditable,
    ai: aiConfigured(),
  };
}

function assertDocument(data: unknown) {
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new HttpError(400, 'The document must be an object');
  if (JSON.stringify(data).length > MAX_DOCUMENT_CHARS)
    throw new HttpError(413, 'The document is too large (cover image too big?)');
}

function conflict(what: string): HttpError {
  return new HttpError(
    409,
    `Someone else saved the ${what} meanwhile. Close and reopen the Pricing engine to see their changes.`,
    'version_conflict',
  );
}

// A save names the version it was made from (null for a document that did not exist
// yet). A save from an older version is refused, so nobody's work is overwritten
// unseen.
export async function saveSetup(
  userId: string,
  ws: ProjectRow,
  data: Record<string, unknown>,
  version: number | null,
) {
  assertDocument(data);
  if (!(await canEditSetup(userId)))
    throw new HttpError(403, 'Only the people the admin allowed can change the studio setup');
  const now = new Date();
  if (version == null) {
    const rows = await db
      .insert(pricingEngineSetup)
      .values({ teamId: ws.teamId, data, version: 1, updatedBy: userId, updatedAt: now })
      .onConflictDoNothing()
      .returning({ version: pricingEngineSetup.version });
    if (!rows[0]) throw conflict('studio setup');
    return rows[0];
  }
  const rows = await db
    .update(pricingEngineSetup)
    .set({ data, version: version + 1, updatedBy: userId, updatedAt: now })
    .where(and(eq(pricingEngineSetup.teamId, ws.teamId), eq(pricingEngineSetup.version, version)))
    .returning({ version: pricingEngineSetup.version });
  if (!rows[0]) throw conflict('studio setup');
  return rows[0];
}

export async function saveQuote(
  userId: string,
  ws: ProjectRow,
  issueId: number | null,
  data: Record<string, unknown>,
  version: number | null,
) {
  assertDocument(data);
  const card = issueId != null ? await requireCard(ws, issueId) : null;
  const now = new Date();
  const owner = card
    ? eq(pricingEngineQuote.issueId, card.id)
    : and(eq(pricingEngineQuote.teamId, ws.teamId), eq(pricingEngineQuote.draftUserId, userId));
  if (version == null) {
    const rows = await db
      .insert(pricingEngineQuote)
      .values({
        teamId: ws.teamId,
        issueId: card?.id ?? null,
        draftUserId: card ? null : userId,
        data,
        version: 1,
        updatedBy: userId,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ version: pricingEngineQuote.version });
    if (!rows[0]) throw conflict('quote');
    return rows[0];
  }
  const rows = await db
    .update(pricingEngineQuote)
    .set({ data, version: version + 1, updatedBy: userId, updatedAt: now })
    .where(and(owner, eq(pricingEngineQuote.version, version)))
    .returning({ version: pricingEngineQuote.version });
  if (!rows[0]) throw conflict('quote');
  return rows[0];
}

export interface TaskInput {
  title: string;
  description?: string;
}

async function addSubtasks(
  userId: string,
  ws: ProjectRow,
  parentId: number,
  fallbackColumnId: number,
  tasks: TaskInput[],
) {
  const columns = await columnsOf(ws.id);
  const columnId =
    columns.find((c) => c.stateType === 'unstarted')?.id ??
    columns.find((c) => c.stateType === 'backlog')?.id ??
    fallbackColumnId;
  const existing = await db
    .select({ title: issue.title })
    .from(issue)
    .where(and(eq(issue.parentId, parentId), isNull(issue.archivedAt)));
  const seen = new Set(existing.map((r) => r.title.trim().toLowerCase()));
  let created = 0;
  let skipped = 0;
  const failed: string[] = [];
  for (const task of tasks) {
    const title = task.title.trim();
    const norm = title.toLowerCase();
    // Running it again on the same card adds only what is new.
    if (seen.has(norm)) {
      skipped++;
      continue;
    }
    seen.add(norm);
    try {
      await createIssue(
        ws,
        { columnId, parentId, title, description: task.description?.trim() ?? '' },
        userId,
      );
      created++;
    } catch (err) {
      failed.push(`${title}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }
  return { created, skipped, failed };
}

export interface CreateInput {
  issueId?: number;
  targetProjectKey?: string;
  title?: string;
  description?: string;
  quote?: Record<string, unknown>;
  tasks: TaskInput[];
}

// From a card's quote: adds its lines to the card as subtasks. From a draft: creates
// a new Project card in the target workspace, moves the draft onto it as the card's
// quote, and adds the subtasks. The quote is stored before any subtask, so a failed
// subtask never loses it.
export async function createFromQuote(userId: string, ws: ProjectRow, input: CreateInput) {
  if (input.issueId != null) {
    const card = await requireCard(ws, input.issueId);
    assertFeatureEnabled(ws, 'subtasks');
    if (!(await canCreateWorkItems(userId, ws)))
      throw new HttpError(403, 'You cannot create work items in this workspace');
    const result = await addSubtasks(userId, ws, card.id, card.columnId, input.tasks);
    return {
      issueId: card.id,
      workspaceKey: ws.key,
      sequenceNumber: card.sequenceNumber,
      ...result,
    };
  }

  const title = input.title?.trim();
  if (!title) throw new HttpError(400, 'Give the project a name');
  if (!input.quote) throw new HttpError(400, 'The quote is missing');
  assertDocument(input.quote);
  const target = input.targetProjectKey
    ? await requirePricingWorkspace(userId, input.targetProjectKey)
    : ws;
  if (target.teamId !== ws.teamId)
    throw new HttpError(400, 'The project must be created in a workspace of the same team');
  assertFeatureEnabled(target, 'subtasks');
  if (!(await canCreateWorkItems(userId, target)))
    throw new HttpError(403, 'You cannot create work items in this workspace');
  const typeId = await projectTypeId(target.id);
  if (typeId == null)
    throw new HttpError(400, `Workspace ${target.key} has no "Project" work item type`);
  const columns = await columnsOf(target.id);
  const column =
    columns.find((c) => c.stateType === 'pitch') ??
    columns.find((c) => c.stateType === 'backlog') ??
    columns.find((c) => c.stateType === 'unstarted') ??
    columns[0];
  if (!column) throw new HttpError(400, `Workspace ${target.key} has no states`);

  const card = await createIssue(
    target,
    { typeId, columnId: column.id, title, description: input.description?.trim() ?? '' },
    userId,
  );
  await db.transaction(async (tx) => {
    await tx.insert(pricingEngineQuote).values({
      teamId: target.teamId,
      issueId: card.id,
      draftUserId: null,
      data: input.quote!,
      updatedBy: userId,
    });
    await tx
      .delete(pricingEngineQuote)
      .where(
        and(eq(pricingEngineQuote.teamId, ws.teamId), eq(pricingEngineQuote.draftUserId, userId)),
      );
  });
  const result = await addSubtasks(userId, target, card.id, column.id, input.tasks);
  return {
    issueId: card.id,
    workspaceKey: target.key,
    sequenceNumber: card.sequenceNumber,
    ...result,
  };
}

// The engine's "Break it down and price it" and "Draft the words" buttons. The key
// stays on the server; the engine asks for a JSON object and gets it back parsed.
export async function askClaude(prompt: string): Promise<unknown> {
  const key = process.env.PRICING_ENGINE_ANTHROPIC_API_KEY?.trim();
  if (!key) throw new HttpError(503, 'AI is not set up on this server', 'ai_not_configured');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.PRICING_ENGINE_AI_MODEL?.trim() || 'claude-sonnet-4-6',
      max_tokens: 4000,
      messages: [
        {
          role: 'user',
          content: `${prompt}\nReturn only the JSON object, with no markdown fences or commentary.`,
        },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  }).catch(() => null);
  if (!res) throw new HttpError(502, 'Could not reach Claude', 'ai_unreachable');
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.warn(`[pricing-engine] op=ai status=${res.status} ${detail.slice(0, 300)}`);
    throw new HttpError(502, `Claude answered ${res.status}`, 'ai_failed');
  }
  const body = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = (body.content ?? [])
    .map((c) => c.text ?? '')
    .join('')
    .replace(/```json|```/g, '')
    .trim();
  const a = text.indexOf('{');
  const z = text.lastIndexOf('}');
  try {
    return JSON.parse(a >= 0 && z > a ? text.slice(a, z + 1) : text);
  } catch {
    throw new HttpError(502, 'Claude did not return JSON', 'ai_bad_json');
  }
}
