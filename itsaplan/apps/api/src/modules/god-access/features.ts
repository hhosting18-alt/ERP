import { db, userFeatureGrant, USER_FEATURES, type UserFeature } from '@repo/db';
import { and, eq, sql } from 'drizzle-orm';

// Per-person feature switches (Zescorp, admin-access.patch), read by the features they
// unlock. Set in god mode (god-access/service.ts).

export async function userFeatures(userId: string): Promise<Record<UserFeature, boolean>> {
  const rows = await db
    .select({ feature: userFeatureGrant.feature })
    .from(userFeatureGrant)
    .where(eq(userFeatureGrant.userId, userId));
  const on = new Set(rows.map((r) => r.feature));
  return Object.fromEntries(USER_FEATURES.map((f) => [f, on.has(f)])) as Record<
    UserFeature,
    boolean
  >;
}

export async function hasFeature(userId: string, feature: UserFeature): Promise<boolean> {
  const rows = await db
    .select({ one: sql`1` })
    .from(userFeatureGrant)
    .where(and(eq(userFeatureGrant.userId, userId), eq(userFeatureGrant.feature, feature)));
  return rows.length > 0;
}
