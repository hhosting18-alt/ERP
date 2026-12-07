// Adds the projects whiteboard of 8 October 2026 to the Simple Dashboard
// (Zescorp, whiteboard-projects.patch), from inside the api container:
//
//   bun run apps/api/scripts/import-whiteboard.ts --actor you@zescorp.com            (dry run)
//   bun run apps/api/scripts/import-whiteboard.ts --actor you@zescorp.com --apply    (writes)
//
// Options: --workspace AGN   the workspace new cards go into (default AGN, Agency)
//
// Each whiteboard project is a card: a top-level work item of the "Project" type.
// Each bullet is a subtask of it. Nothing is changed or deleted, only added:
//   * a card that already exists in ANY workspace (matched by name, e.g. "ASL" finds
//     "ASL - Inclusion for College and corporate engagement" in MM) is kept, and
//     only its missing subtasks are added;
//   * a subtask that already exists on the card (matched by name) is left alone;
//     one ticked on the board but still open in the ERP is reported, not moved.
// Run it twice and the second run adds nothing. Items are created through the same
// createIssue the web app uses, so keys, activity and live refresh behave normally.
import { db, issue, issueType, project, projectColumn, projectMember, user } from '@repo/db';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { createIssue } from '#modules/issues/service';
import { getProjectByKey } from '#modules/projects/service';

type Stage = 'active' | 'pitch';
interface Sub {
  title: string;
  match?: string[]; // other names it may already exist under
  done?: boolean; // ticked on the board
  due?: string; // YYYY-MM-DD
}
interface Card {
  title: string;
  match?: string[];
  stage: Stage;
  subtasks: Sub[];
}

// The whiteboard, as written. Ticks are `done`. Nested bullets are flattened into
// "Parent: child" so the card's subtask count and list show them.
const BOARD: Card[] = [
  {
    title: 'ASL',
    stage: 'active',
    subtasks: [
      { title: 'Social media strategy', match: ['Social media strat'], done: true },
      { title: 'Posting schedule', done: true },
      { title: 'Shoot plan / sponsorship videos', match: ['Sponsorship videos'] },
      { title: 'Website (need to plan - AV/Isha)', match: ['Website'] },
    ],
  },
  {
    title: 'AMAHA',
    stage: 'active',
    subtasks: [
      { title: '20 players profile', done: true },
      { title: '12 players rough script' },
      { title: 'Shoot plan' },
      { title: 'Shoot plan: ground booking', match: ['Ground booking'] },
      { title: 'Shoot plan: shoot day', match: ['Shoot day'] },
      { title: 'Shoot plan: recce of the ground', match: ['Recce of the ground', 'Recce'] },
      { title: 'Shoot plan: first 6 people shoot plan', match: ['First 6 people shoot plan'] },
      { title: 'Poster & graphic for EP', match: ['Poster and graphic for EP'] },
    ],
  },
  {
    title: 'Cosmix',
    stage: 'active',
    subtasks: [
      { title: 'PR box final', match: ['PR box'], done: true },
      { title: 'Ice lolly & cart design', match: ['Ice lolly and cart design'] },
      { title: 'Media assets' },
    ],
  },
  {
    title: 'EIQ',
    stage: 'active',
    subtasks: [
      { title: 'Website pitch deck', done: true },
      { title: 'Motion video retainer' },
      { title: 'Motion video: case study / product', match: ['Case study / product', 'Case study'] },
      { title: 'Motion video: overall pitch video', match: ['Overall pitch video'] },
      { title: 'Brand book: design', match: ['Brand book design'] },
      { title: 'Brand book: content', match: ['Brand book content'] },
    ],
  },
  {
    title: 'Assist Tech',
    match: ['Assit Tech'],
    stage: 'active',
    subtasks: [
      { title: 'Production (AV & Yash)', match: ['Production'] },
      { title: 'Additional services', done: true },
      { title: 'Additional services: website (call to be set)', match: ['Website'] },
      { title: 'Additional services: Canva template (call to be set)', match: ['Canva template'] },
      { title: 'Additional services: content (call to be set)', match: ['Content'] },
    ],
  },
  {
    title: 'Dscribe',
    match: ['Describe'],
    stage: 'active',
    subtasks: [
      { title: 'Video production' },
      { title: 'VO (Fri 9 Oct)', match: ['VO', 'Voice over', 'Voiceover'], due: '2026-10-09' },
    ],
  },
  {
    title: 'The Other Side',
    stage: 'active',
    subtasks: [
      { title: 'Posters (2)', done: true },
      { title: 'Poster (1) - Isha', done: true },
      { title: 'Card with text' },
    ],
  },
  {
    title: 'House of Apakah',
    match: ['House of Apakah'],
    stage: 'active',
    subtasks: [
      { title: 'Content for Oct, Nov', match: ['Content for October November'] },
      { title: 'Menu design' },
      { title: 'Shoot (29 Sept)', match: ['Shoot'], done: true },
    ],
  },
  {
    title: 'Form Gym',
    stage: 'active',
    subtasks: [{ title: '8 reels (Aditya & Madhav) - Wed', match: ['8 reels'] }],
  },
  {
    title: 'Do It Silly',
    match: ['DoItSilly', 'Do It Silly Projects'],
    stage: 'active',
    subtasks: [
      { title: 'Website' },
      { title: 'Community' },
      { title: 'Showreel' },
      { title: 'Pitch deck' },
      { title: 'Costing sheet' },
      { title: 'Socials' },
    ],
  },
  {
    title: 'Zescorp',
    stage: 'active',
    subtasks: [
      { title: 'Website' },
      { title: 'LinkedIn' },
      { title: 'Personal branding' },
      { title: 'Personal branding: landing page', match: ['Landing page'] },
      { title: 'Personal branding: UI (Isha)', match: ['UI'] },
      { title: 'Personal branding: testing', match: ['Testing'] },
      { title: 'Personal branding: product video', match: ['Product video'] },
      { title: 'Insight agent' },
      { title: 'Client discovery form' },
    ],
  },
  // The PITCH column of the board: cards in the Pitch state.
  { title: 'Paakashaala', match: ['Pakshala', 'Paakshala', 'Pakashala'], stage: 'pitch', subtasks: [] },
  { title: 'Harpa', stage: 'pitch', subtasks: [] },
  { title: 'Gumpa', stage: 'pitch', subtasks: [] },
  { title: 'Neo Sapien', match: ['Neosapien'], stage: 'pitch', subtasks: [] },
  { title: 'Link Pen', match: ['Linkpen'], stage: 'pitch', subtasks: [] },
  {
    title: 'Janata x Paakashaala',
    match: ['Janata x Pakshala', 'Janata'],
    stage: 'pitch',
    subtasks: [{ title: 'AV to co-ordinate', match: ['Coordinate'] }],
  },
  { title: 'JWM', stage: 'pitch', subtasks: [] },
  { title: 'Grace Hoppers', match: ['Grace Hopper'], stage: 'pitch', subtasks: [] },
  {
    title: 'This Ability',
    match: ['ThisAbility'],
    stage: 'pitch',
    subtasks: [{ title: 'Nike / Adidas / Puma', match: ['Nike'] }],
  },
];

// ── Name matching ────────────────────────────────────────────────────────────

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const compact = (s: string) => words(s).replace(/ /g, '');

function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}
const similar = (a: string, b: string) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);

// exact: same letters. loose: a card title that starts with the name ("ASL - ..."),
// or nearly the same spelling.
function cardMatch(existing: string, names: string[]): 'exact' | 'loose' | null {
  const ec = compact(existing);
  const ew = words(existing);
  if (names.some((n) => compact(n) === ec)) return 'exact';
  if (names.some((n) => compact(n).length >= 3 && ew.startsWith(`${words(n)} `))) return 'loose';
  if (names.some((n) => compact(n).length >= 5 && similar(compact(n), ec) >= 0.85)) return 'loose';
  return null;
}

function subMatch(existing: string, names: string[], exactOnly: boolean): boolean {
  const ec = compact(existing);
  return names.some((n) => {
    const nc = compact(n);
    if (nc === ec) return true;
    if (exactOnly) return false;
    if (nc.length >= 4 && ec.includes(nc)) return true;
    if (ec.length >= 6 && nc.includes(ec) && ec.length >= nc.length * 0.5) return true;
    return nc.length >= 6 && similar(nc, ec) >= 0.8;
  });
}

// ── Arguments ────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const apply = flag('apply');
const actorEmail = option('actor');
const targetKey = (option('workspace') ?? 'AGN').toUpperCase();

if (!actorEmail) {
  console.error('usage: import-whiteboard.ts --actor <email> [--workspace AGN] [--apply]');
  process.exit(1);
}
const actor = await db.query.user.findFirst({ where: eq(user.email, actorEmail) });
if (!actor) {
  console.error(`No user with email ${actorEmail}`);
  process.exit(1);
}
const target = await getProjectByKey(targetKey);
if (!target) {
  console.error(`No workspace with key ${targetKey}`);
  process.exit(1);
}

// ── What exists ──────────────────────────────────────────────────────────────

const typeRows = await db
  .select({ id: issueType.id, projectId: issueType.projectId })
  .from(issueType)
  .where(sql`lower(${issueType.name}) = 'project'`);
const projectTypeOf = new Map(typeRows.map((r) => [r.projectId, r.id]));
if (!projectTypeOf.has(target.id)) {
  console.error(`Workspace ${targetKey} has no "Project" work item type, so its cards would not show.`);
  process.exit(1);
}

const cards = typeRows.length
  ? await db
      .select({
        id: issue.id,
        projectId: issue.projectId,
        key: project.key,
        seq: issue.sequenceNumber,
        title: issue.title,
      })
      .from(issue)
      .innerJoin(project, eq(project.id, issue.projectId))
      .where(
        and(
          inArray(issue.typeId, typeRows.map((r) => r.id)),
          isNull(issue.parentId),
          isNull(issue.archivedAt),
        ),
      )
  : [];

const columns = await db
  .select({
    id: projectColumn.id,
    projectId: projectColumn.projectId,
    stateType: projectColumn.stateType,
  })
  .from(projectColumn)
  .orderBy(asc(projectColumn.position));
const columnsOf = (projectId: number) => columns.filter((c) => c.projectId === projectId);
const columnFor = (projectId: number, want: 'pitch' | 'active' | 'open' | 'done'): number | undefined => {
  const cols = columnsOf(projectId);
  const by = (t: string) => cols.find((c) => c.stateType === t)?.id;
  if (want === 'pitch') return by('pitch') ?? by('backlog') ?? by('unstarted');
  if (want === 'active') return by('started') ?? by('unstarted');
  if (want === 'done') return by('completed');
  return by('unstarted') ?? cols.find((c) => !['pitch', 'completed', 'canceled'].includes(c.stateType))?.id;
};

const memberships = await db
  .select({ projectId: projectMember.projectId })
  .from(projectMember)
  .where(eq(projectMember.userId, actor.id));
const actorIn = new Set(memberships.map((m) => m.projectId));

async function children(parentId: number) {
  return db
    .select({ id: issue.id, title: issue.title, stateType: projectColumn.stateType })
    .from(issue)
    .leftJoin(projectColumn, eq(projectColumn.id, issue.columnId))
    .where(and(eq(issue.parentId, parentId), isNull(issue.archivedAt)));
}

// ── Plan and apply ───────────────────────────────────────────────────────────

const projectRows = new Map<number, Awaited<ReturnType<typeof getProjectByKey>>>();
async function projectRow(id: number, key: string) {
  if (!projectRows.has(id)) projectRows.set(id, await getProjectByKey(key));
  return projectRows.get(id)!;
}

let added = 0;
let failed = 0;
const notes: string[] = [];
console.log(`${apply ? 'APPLYING' : 'DRY RUN (nothing is written; add --apply to write)'}`);
console.log(`New cards go into ${targetKey}; actor ${actorEmail}.\n`);

for (const spec of BOARD) {
  const names = [spec.title, ...(spec.match ?? [])];
  const found = cards
    .map((c) => ({ c, how: cardMatch(c.title, names) }))
    .filter((x) => x.how != null);
  const exact = found.filter((x) => x.how === 'exact');
  const pick = exact.length === 1 ? exact[0].c : found.length === 1 ? found[0].c : null;

  if (found.length > 1 && !pick) {
    console.log(`? ${spec.title}: several cards could be it, skipped -`);
    for (const x of found) console.log(`     ${x.c.key}-${x.c.seq} "${x.c.title}"`);
    notes.push(`"${spec.title}" matched several cards; add its subtasks by hand.`);
    continue;
  }

  let parent: { id: number; projectId: number; key: string } | null = pick
    ? { id: pick.id, projectId: pick.projectId, key: pick.key }
    : null;

  if (pick) {
    console.log(`= ${spec.title}: exists as ${pick.key}-${pick.seq} "${pick.title}"`);
  } else {
    const columnId = columnFor(target.id, spec.stage);
    console.log(`+ ${spec.title}: new card in ${targetKey} (${spec.stage === 'pitch' ? 'Pitch' : 'In progress'})`);
    if (apply) {
      try {
        if (columnId == null) throw new Error('no column for that state');
        const row = await createIssue(
          target,
          {
            title: spec.title,
            typeId: projectTypeOf.get(target.id)!,
            columnId,
            assignedByUserId: actorIn.has(target.id) ? actor.id : null,
            description: 'Added from the projects whiteboard of 8 October 2026.',
          },
          actor.id,
        );
        parent = { id: row.id, projectId: target.id, key: targetKey };
        added++;
      } catch (err) {
        failed++;
        console.log(`    ! could not create: ${err instanceof Error ? err.message : err}`);
        continue;
      }
    }
  }

  // Subtasks: exact names first, then near ones, each existing subtask used once.
  const existing = parent ? await children(parent.id) : [];
  const claimed = new Set<number>();
  const matchOf = new Map<Sub, (typeof existing)[number]>();
  for (const exactOnly of [true, false]) {
    for (const sub of spec.subtasks) {
      if (matchOf.has(sub)) continue;
      const hit = existing.find(
        (e) => !claimed.has(e.id) && subMatch(e.title, [sub.title, ...(sub.match ?? [])], exactOnly),
      );
      if (hit) {
        matchOf.set(sub, hit);
        claimed.add(hit.id);
      }
    }
  }

  for (const sub of spec.subtasks) {
    const hit = matchOf.get(sub);
    if (hit) {
      const note = sub.done && hit.stateType !== 'completed' ? '  (ticked on the board, still open here)' : '';
      console.log(`    = ${sub.title}  <- "${hit.title}"${note}`);
      if (note) notes.push(`${spec.title}: "${hit.title}" is ticked on the board but open in the ERP.`);
      continue;
    }
    console.log(`    + ${sub.title}${sub.done ? '  [done]' : ''}${sub.due ? `  due ${sub.due}` : ''}`);
    if (!apply || !parent) continue;
    try {
      const proj = await projectRow(parent.projectId, parent.key);
      if (!proj) throw new Error(`workspace ${parent.key} not found`);
      const columnId = columnFor(parent.projectId, sub.done ? 'done' : 'open');
      if (columnId == null) throw new Error('no column for that state');
      await createIssue(
        proj,
        {
          title: sub.title,
          columnId,
          parentId: parent.id,
          dueDate: sub.due ?? null,
          assignedByUserId: actorIn.has(parent.projectId) ? actor.id : null,
        },
        actor.id,
      );
      added++;
    } catch (err) {
      failed++;
      console.log(`      ! could not create: ${err instanceof Error ? err.message : err}`);
    }
  }
}

console.log('');
for (const n of notes) console.log(`note: ${n}`);
console.log(
  apply
    ? `Done: ${added} added${failed ? `, ${failed} failed (see ! above)` : ''}.`
    : 'Dry run finished. Check the plan above, then run again with --apply.',
);
process.exit(failed ? 1 : 0);
