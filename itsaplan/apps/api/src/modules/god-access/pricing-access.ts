import { aiAgent, db, user, userFeatureGrant } from '@repo/db';
import { asc, eq, isNull } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import { pricingTeams } from '#modules/pricing-engine/service';
import { setFeatures } from './service';

// The god-mode Pricing engine page (Zescorp, pricing-access.patch): everyone on the
// instance with their two switches, so the admin picks who opens the engine and who
// edits its Studio setup in one place. The same switches sit on each person's page
// (Users, a person, Features).

export interface PricingAccessPerson {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  // god | hr | user. The admin always has both; HR always opens the engine.
  role: string;
  active: boolean;
  engine: boolean;
  studio: boolean;
}

export interface PricingAccessList {
  // The teams whose workspaces carry the engine (PRICING_ENGINE_TEAMS).
  teams: string[];
  people: PricingAccessPerson[];
}

export async function listPricingAccess(): Promise<PricingAccessList> {
  const [people, grants] = await Promise.all([
    db
      .select({
        userId: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        role: user.role,
        active: user.active,
      })
      .from(user)
      .leftJoin(aiAgent, eq(aiAgent.userId, user.id))
      .where(isNull(aiAgent.id))
      .orderBy(asc(user.name)),
    db
      .select({ userId: userFeatureGrant.userId, feature: userFeatureGrant.feature })
      .from(userFeatureGrant),
  ]);
  const has = new Set(grants.map((g) => `${g.userId}:${g.feature}`));
  return {
    teams: pricingTeams(),
    people: people.map((p) => ({
      userId: p.userId,
      name: p.name,
      email: p.email,
      image: p.image,
      role: p.role ?? 'user',
      active: p.active !== false,
      engine: has.has(`${p.userId}:pricing_engine`) || has.has(`${p.userId}:pricing_studio`),
      studio: has.has(`${p.userId}:pricing_studio`),
    })),
  };
}

export async function setPricingAccess(
  userId: string,
  change: { engine?: boolean; studio?: boolean },
  grantedBy: string,
): Promise<PricingAccessPerson> {
  await setFeatures(
    userId,
    { pricing_engine: change.engine, pricing_studio: change.studio },
    grantedBy,
  );
  const person = (await listPricingAccess()).people.find((p) => p.userId === userId);
  if (!person) throw new HttpError(404, 'User not found');
  return person;
}
