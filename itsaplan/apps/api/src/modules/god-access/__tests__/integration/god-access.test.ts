import { describe, it, expect, beforeEach } from 'bun:test';
import { db, projectMember, teamMember, teamRole } from '@repo/db';
import { and, eq } from 'drizzle-orm';
import { authedApi, api } from '#tests/helpers/app';
import { signUpTestUser } from '#tests/helpers/auth';
import { resetDb } from '#tests/helpers/db';
import { auth } from '@repo/auth';

// Admin access (Zescorp, admin-access.patch): god mode's direct control over who can
// reach what.

async function setup() {
  const god = await signUpTestUser({ name: 'Admin' });
  const owner = await signUpTestUser({ name: 'Owner' });
  const anand = await signUpTestUser({ name: 'Anand' });
  const asGod = authedApi(god.cookie);
  const asOwner = authedApi(owner.cookie);
  await asOwner.projects.post({ key: 'AGN', name: 'Agency' });
  await asOwner.projects.post({ key: 'TEC', name: 'Tech' });
  const projects = await db.query.project.findMany();
  const id = (key: string) => projects.find((p) => p.key === key)!.id;
  return { god, owner, anand, asGod, asOwner, agn: id('AGN'), tec: id('TEC') };
}

const access = (asGod: ReturnType<typeof authedApi>, userId: string) =>
  asGod.god.access.users({ userId });

describe('god access', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('is for the admin only', async () => {
    const s = await setup();
    expect((await access(s.asOwner, s.anand.userId).get()).status).toBe(403);
    expect((await access(api as never, s.anand.userId).get()).status).toBe(401);
    expect((await access(s.asGod, s.anand.userId).get()).status).toBe(200);
  });

  it('puts someone in a project without an invite, on a role, and takes them out again', async () => {
    const s = await setup();
    const a = access(s.asGod, s.anand.userId);
    const res = await a.projects({ projectId: s.agn }).put({ access: 'member' });
    expect(res.status).toBe(200);
    const row = res.data!.projects.find((p) => p.projectId === s.agn)!;
    expect(row.membership?.role).toBe('member');
    expect(row.membership?.roleName).toBe('Member');
    expect(row.teamRole).toBe('member');
    // They can open it now.
    expect((await authedApi(s.anand.cookie).projects({ projectKey: 'AGN' }).get()).status).toBe(200);

    const hr = row.roles.find((r) => r.name === 'HR')!;
    const moved = await a.projects({ projectId: s.agn }).put({ access: 'member', roleId: hr.id });
    expect(moved.data!.projects.find((p) => p.projectId === s.agn)!.membership?.roleId).toBe(hr.id);

    const out = await a.projects({ projectId: s.agn }).put({ access: 'none' });
    expect(out.data!.projects.find((p) => p.projectId === s.agn)!.membership).toBeNull();
    // Their plain team seat went with the last project of the team.
    const seats = await db
      .select()
      .from(teamMember)
      .where(eq(teamMember.userId, s.anand.userId));
    expect(seats.every((m) => m.role === 'owner')).toBe(true);
  });

  it('never leaves a project without an owner', async () => {
    const s = await setup();
    const res = await access(s.asGod, s.owner.userId).projects({ projectId: s.agn }).put({ access: 'none' });
    expect(res.status).toBe(409);
    const demote = await access(s.asGod, s.owner.userId)
      .projects({ projectId: s.agn })
      .put({ access: 'member' });
    expect(demote.status).toBe(409);
  });

  it('gives one person their own permissions and cleans the role up after', async () => {
    const s = await setup();
    const a = access(s.asGod, s.anand.userId);
    await a.projects({ projectId: s.agn }).put({ access: 'member' });
    const cur = (await a.get()).data!.projects.find((p) => p.projectId === s.agn)!;
    const perms = structuredClone(cur.membership!.permissions);
    perms.pricing_engine.read = true;
    const res = await a.projects({ projectId: s.agn }).permissions.put({ permissions: perms });
    expect(res.status).toBe(200);
    const row = res.data!.projects.find((p) => p.projectId === s.agn)!;
    expect(row.membership!.roleName).toBe(`Personal · ${s.anand.email}`);
    expect(row.membership!.permissions.pricing_engine.read).toBe(true);

    const def = row.roles.find((r) => r.isDefault)!;
    await a.projects({ projectId: s.agn }).put({ access: 'member', roleId: def.id });
    const left = await db
      .select()
      .from(teamRole)
      .where(eq(teamRole.name, `Personal · ${s.anand.email}`));
    expect(left.length).toBe(0);

    // An owner already has everything.
    expect(
      (
        await access(s.asGod, s.owner.userId)
          .projects({ projectId: s.agn })
          .permissions.put({ permissions: perms })
      ).status,
    ).toBe(400);
  });

  it('copies access from one person to another and adds someone to every project', async () => {
    const s = await setup();
    const isha = await signUpTestUser({ name: 'Isha' });
    await access(s.asGod, s.anand.userId).projects({ projectId: s.agn }).put({ access: 'owner' });
    await access(s.asGod, s.anand.userId).features.put({ pricing_studio: true });
    const copied = await access(s.asGod, isha.userId).copy.post({ fromUserId: s.anand.userId, mode: 'add' });
    expect(copied.data).toEqual({ changed: 1, skipped: [] });
    const view = (await access(s.asGod, isha.userId).get()).data!;
    expect(view.projects.find((p) => p.projectId === s.agn)!.membership?.role).toBe('owner');
    expect(view.features.pricing_studio).toBe(true);

    const all = await access(s.asGod, s.god.userId)['all-projects'].post({ access: 'owner' });
    expect(all.data!.changed).toBe(2);
    const mine = await db.select().from(projectMember).where(eq(projectMember.userId, s.god.userId));
    expect(mine.filter((m) => m.role === 'owner').length).toBe(2);
  });

  it('creates an account that signs in with the given password, and resets passwords', async () => {
    const s = await setup();
    const res = await s.asGod.god.access.people.post({ name: 'Isha', email: 'Isha@Zescorp.com' });
    expect(res.status).toBe(201);
    const pw = res.data!.password!;
    expect(pw.length).toBeGreaterThanOrEqual(12);
    const signIn = await auth.api.signInEmail({
      body: { email: 'isha@zescorp.com', password: pw },
      asResponse: true,
    });
    expect(signIn.status).toBe(200);
    // Their own team, like a sign-up.
    const own = await db
      .select()
      .from(teamMember)
      .where(and(eq(teamMember.userId, res.data!.userId), eq(teamMember.role, 'owner')));
    expect(own.length).toBe(1);
    expect((await s.asGod.god.access.people.post({ name: 'x', email: 'isha@zescorp.com' })).status).toBe(409);

    const reset = await access(s.asGod, res.data!.userId).password.post({ password: 'new-pass-123' });
    expect(reset.data!.password).toBeNull();
    const again = await auth.api.signInEmail({
      body: { email: 'isha@zescorp.com', password: 'new-pass-123' },
      asResponse: true,
    });
    expect(again.status).toBe(200);
  });
});
