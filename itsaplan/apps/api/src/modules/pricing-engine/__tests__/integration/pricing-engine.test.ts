import { describe, it, expect, beforeEach } from 'bun:test';
import { db, issue, team, user, userFeatureGrant } from '@repo/db';
import { and, eq, isNotNull } from 'drizzle-orm';
import { authedApi, type Api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';
import { addProjectMember } from '#tests/helpers/members';
import { createRole, teamIdOf } from '#tests/helpers/roles';

// Pricing engine (Zescorp): only for the Agency team; owners, HR and the admin always,
// other members only through a role with pricing_engine.

const engine = (api: Api, projectKey: string) => api['pricing-engine'].projects({ projectKey });

async function rename(api: Api, projectKey: string, name: string) {
  await db
    .update(team)
    .set({ name })
    .where(eq(team.id, await teamIdOf(api, projectKey)));
}

// god (first account), the owner of AGN in team "Agency" with a "Project" type, a
// member on the default role, and the owner of TEC in team "Technologies".
async function company() {
  const god = await signUpTestUser();
  const owner = await signUpTestUser();
  const asOwner = authedApi(owner.cookie);
  await asOwner.projects.post({ key: 'AGN', name: 'Agency' });
  await rename(asOwner, 'AGN', 'Agency');
  await asOwner.projects({ projectKey: 'AGN' })['issue-types'].post({ name: 'Project' });
  const asMember = await addProjectMember(asOwner, 'AGN');
  const tech = await signUpTestUser();
  const asTech = authedApi(tech.cookie);
  await asTech.projects.post({ key: 'TEC', name: 'Technologies' });
  await rename(asTech, 'TEC', 'Technologies');
  return { god, owner, asOwner, asMember, asGod: authedApi(god.cookie), asTech };
}

describe('pricing engine', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('lets in owners, the admin and HR, and members only through the role switch', async () => {
    const c = await company();
    const allowed = async (api: Api, key = 'AGN') =>
      (await engine(api, key).access.get()).data!.allowed;
    expect(await allowed(c.asOwner)).toBe(true);
    expect(await allowed(c.asGod)).toBe(true); // admin, not even a member
    expect(await allowed(c.asMember)).toBe(false);
    expect(await allowed(c.asTech)).toBe(false); // AGN is not theirs
    expect(await allowed(c.asTech, 'TEC')).toBe(false); // owner, but not a pricing team
    expect(await allowed(c.asOwner, 'NOPE')).toBe(false);

    const hrUser = await signUpTestUser();
    await db.update(user).set({ role: 'hr' }).where(eq(user.id, hrUser.userId));
    expect(await allowed(authedApi(hrUser.cookie))).toBe(true);

    const role = await createRole(c.asOwner, 'AGN', {
      name: 'Member + Pricing',
      permissions: {
        work_items: { read: true, create: true, edit: true, delete: false },
        pricing_engine: { read: true },
      },
    });
    const asPricer = await addProjectMember(c.asOwner, 'AGN', role.data!.id);
    expect(await allowed(asPricer)).toBe(true);
  });

  it('treats an empty PRICING_ENGINE_TEAMS (compose passes unset as empty) as Agency', async () => {
    const c = await company();
    const before = process.env.PRICING_ENGINE_TEAMS;
    process.env.PRICING_ENGINE_TEAMS = '';
    try {
      expect((await engine(c.asOwner, 'AGN').access.get()).data!.allowed).toBe(true);
      process.env.PRICING_ENGINE_TEAMS = 'Technologies';
      expect((await engine(c.asOwner, 'AGN').access.get()).data!.allowed).toBe(false);
      expect((await engine(c.asTech, 'TEC').access.get()).data!.allowed).toBe(true);
    } finally {
      if (before === undefined) delete process.env.PRICING_ENGINE_TEAMS;
      else process.env.PRICING_ENGINE_TEAMS = before;
    }
  });

  it('refuses every route to someone without access', async () => {
    const c = await company();
    const e = engine(c.asMember, 'AGN');
    expect((await e.session.get({ query: {} })).status).toBe(403);
    expect((await e.setup.put({ data: { P: [] }, version: null })).status).toBe(403);
    expect((await e.quote.put({ issueId: null, data: {}, version: null })).status).toBe(403);
    expect((await e.create.post({ title: 'X', quote: {}, tasks: [{ title: 'a' }] })).status).toBe(
      403,
    );
    expect((await e.ai.post({ prompt: 'hi' })).status).toBe(403);
  });

  it('keeps the studio setup to the admin and the people given the switch', async () => {
    const c = await company();
    const asOwner = await engine(c.asOwner, 'AGN').session.get({ query: {} });
    expect(asOwner.data!.canEditSetup).toBe(false);
    expect(
      (await engine(c.asOwner, 'AGN').setup.put({ data: { hrs: 1 }, version: null })).status,
    ).toBe(403);
    expect((await engine(c.asGod, 'AGN').session.get({ query: {} })).data!.canEditSetup).toBe(
      true,
    );
    // The admin switches it on for the owner in god mode.
    const on = await c.asGod.god.access
      .users({ userId: c.owner.userId })
      .features.put({ pricing_studio: true });
    expect(on.status).toBe(200);
    expect(on.data!.features.pricing_studio).toBe(true);
    expect((await engine(c.asOwner, 'AGN').session.get({ query: {} })).data!.canEditSetup).toBe(
      true,
    );
    expect(
      (await engine(c.asOwner, 'AGN').setup.put({ data: { hrs: 1 }, version: null })).status,
    ).toBe(200);
  });

  it('shares the setup and refuses a save made from an older version', async () => {
    const c = await company();
    await db.insert(userFeatureGrant).values({ userId: c.owner.userId, feature: 'pricing_studio' });
    const first = await engine(c.asOwner, 'AGN').session.get({ query: {} });
    expect(first.status).toBe(200);
    expect(first.data!.html).toContain('ERP bridge');
    expect(first.data!.setup).toBeNull();
    expect(first.data!.targets.map((t) => t.key)).toEqual(['AGN']);

    const v1 = await engine(c.asOwner, 'AGN').setup.put({ data: { hrs: 110 }, version: null });
    expect(v1.data!.version).toBe(1);
    // The admin sees the same setup.
    const seen = await engine(c.asGod, 'AGN').session.get({ query: {} });
    expect(seen.data!.setup).toEqual({ data: { hrs: 110 }, version: 1 });

    expect(
      (await engine(c.asGod, 'AGN').setup.put({ data: { hrs: 1 }, version: null })).status,
    ).toBe(409);
    expect(
      (await engine(c.asGod, 'AGN').setup.put({ data: { hrs: 120 }, version: 1 })).data!.version,
    ).toBe(2);
    const stale = await engine(c.asOwner, 'AGN').setup.put({ data: { hrs: 99 }, version: 1 });
    expect(stale.status).toBe(409);
    expect((stale.error!.value as { code?: string }).code).toBe('version_conflict');
  });

  it('keeps one draft per person, turns it into a project with subtasks, and adds new lines only', async () => {
    const c = await company();
    const e = engine(c.asOwner, 'AGN');
    await e.quote.put({ issueId: null, data: { c: { name: 'Paakashala' } }, version: null });
    await engine(c.asGod, 'AGN').quote.put({
      issueId: null,
      data: { c: { name: 'Other' } },
      version: null,
    });
    expect((await e.session.get({ query: {} })).data!.quote!.data).toEqual({
      c: { name: 'Paakashala' },
    });

    const made = await e.create.post({
      title: 'Brand launch',
      description: 'Client: Paakashala',
      quote: { c: { name: 'Paakashala', proj: 'Brand launch' } },
      tasks: [{ title: 'Logo', description: 'Design' }, { title: 'Website' }, { title: 'logo ' }],
    });
    expect(made.status).toBe(201);
    expect(made.data).toMatchObject({ workspaceKey: 'AGN', created: 2, skipped: 1, failed: [] });

    const [card] = await db.select().from(issue).where(eq(issue.id, made.data!.issueId));
    expect(card.title).toBe('Brand launch');
    expect(card.parentId).toBeNull();
    const subs = await db
      .select()
      .from(issue)
      .where(and(eq(issue.parentId, card.id), isNotNull(issue.id)));
    expect(subs.map((s) => s.title).sort()).toEqual(['Logo', 'Website']);

    // The draft moved onto the card; the next draft starts empty. The admin's draft stays.
    expect((await e.session.get({ query: {} })).data!.quote).toBeNull();
    expect((await engine(c.asGod, 'AGN').session.get({ query: {} })).data!.quote).not.toBeNull();
    const onCard = await e.session.get({ query: { issueId: card.id } });
    expect(onCard.data!.quote!.data).toEqual({ c: { name: 'Paakashala', proj: 'Brand launch' } });
    expect(onCard.data!.card!.identifier).toBe(`AGN-${card.sequenceNumber}`);
    expect(onCard.data!.canAddTasks).toBe(true);

    const again = await e.create.post({
      issueId: card.id,
      tasks: [{ title: 'Website' }, { title: 'Social kit' }],
    });
    expect(again.data).toMatchObject({ created: 1, skipped: 1 });

    // A subtask has no quote of its own.
    const sub = subs[0];
    expect((await e.session.get({ query: { issueId: sub.id } })).status).toBe(400);
  });

  it('needs the work item permission to create, and a workspace of the same team', async () => {
    const c = await company();
    const role = await createRole(c.asOwner, 'AGN', {
      name: 'Pricing only',
      permissions: { work_items: { read: true }, pricing_engine: { read: true } },
    });
    const asViewer = await addProjectMember(c.asOwner, 'AGN', role.data!.id);
    const s = await engine(asViewer, 'AGN').session.get({ query: {} });
    expect(s.status).toBe(200);
    expect(s.data!.targets).toEqual([]);
    const refused = await engine(asViewer, 'AGN').create.post({
      title: 'X',
      quote: {},
      tasks: [{ title: 'a' }],
    });
    expect(refused.status).toBe(403);

    // The admin is no member of AGN, so may price but not create there.
    const god = await engine(c.asGod, 'AGN').create.post({
      title: 'X',
      quote: {},
      tasks: [{ title: 'a' }],
    });
    expect(god.status).toBe(403);

    const other = await engine(c.asOwner, 'AGN').create.post({
      targetProjectKey: 'TEC',
      title: 'X',
      quote: {},
      tasks: [{ title: 'a' }],
    });
    expect(other.status).toBe(403); // TEC is not a pricing workspace for them
  });

  it('answers 503 for the AI buttons when no key is set', async () => {
    const c = await company();
    delete process.env.PRICING_ENGINE_ANTHROPIC_API_KEY;
    const res = await engine(c.asOwner, 'AGN').ai.post({ prompt: 'hi' });
    expect(res.status).toBe(503);
    expect((res.error!.value as { code?: string }).code).toBe('ai_not_configured');
  });
});
