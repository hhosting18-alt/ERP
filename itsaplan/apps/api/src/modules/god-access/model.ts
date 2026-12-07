import { t } from 'elysia';
import { PermissionMatrixSchema } from '#shared/permissions';

export const accessUserParams = t.Object({ userId: t.String() });
export const accessProjectParams = t.Object({ userId: t.String(), projectId: t.Numeric() });

export const setAccessBody = t.Object({
  access: t.UnionEnum(['none', 'member', 'owner']),
  // A role of the project's team for a member; null puts them on the team's default
  // role; left out keeps the role they are on.
  roleId: t.Optional(t.Nullable(t.Number())),
});

export const setPermissionsBody = t.Object({ permissions: PermissionMatrixSchema });

export const setFeaturesBody = t.Object({
  pricing_engine: t.Optional(t.Boolean()),
  pricing_studio: t.Optional(t.Boolean()),
});

export const copyBody = t.Object({
  fromUserId: t.String({ minLength: 1 }),
  mode: t.UnionEnum(['add', 'replace']),
});

export const allProjectsBody = t.Object({ access: t.UnionEnum(['owner', 'member']) });

export const createPersonBody = t.Object({
  name: t.String({ maxLength: 200 }),
  email: t.String({ minLength: 3, maxLength: 320 }),
  password: t.Optional(t.String({ maxLength: 200 })),
});

export const passwordBody = t.Object({ password: t.Optional(t.String({ maxLength: 200 })) });

const Role = t.Object({
  id: t.Number(),
  name: t.String(),
  isDefault: t.Boolean(),
  personal: t.Boolean(),
  permissions: PermissionMatrixSchema,
});

export const AccessOverviewResponse = t.Object({
  user: t.Object({
    id: t.String(),
    name: t.String(),
    email: t.String(),
    role: t.String(),
    isAgent: t.Boolean(),
  }),
  features: t.Object({ pricing_engine: t.Boolean(), pricing_studio: t.Boolean() }),
  projects: t.Array(
    t.Object({
      projectId: t.Number(),
      projectKey: t.String(),
      projectName: t.String(),
      teamId: t.Number(),
      teamName: t.String(),
      pricingTeam: t.Boolean(),
      teamRole: t.Nullable(t.String()),
      ownerCount: t.Number(),
      membership: t.Nullable(
        t.Object({
          role: t.UnionEnum(['owner', 'member']),
          roleId: t.Nullable(t.Number()),
          roleName: t.Nullable(t.String()),
          source: t.String(),
          permissions: PermissionMatrixSchema,
        }),
      ),
      roles: t.Array(Role),
    }),
  ),
});

export const BulkResponse = t.Object({ changed: t.Number(), skipped: t.Array(t.String()) });
export const CreatedPersonResponse = t.Object({
  userId: t.String(),
  password: t.Nullable(t.String()),
});
export const PasswordResponse = t.Object({ password: t.Nullable(t.String()) });

export const setTimesheetViewingBody = t.Object({
  subjectUserIds: t.Array(t.String({ minLength: 1 }), { maxItems: 1000 }),
});

export const TimesheetViewingResponse = t.Object({
  userId: t.String(),
  seesEveryone: t.Boolean(),
  subjectUserIds: t.Array(t.String()),
});

export const PricingAccessPersonResponse = t.Object({
  userId: t.String(),
  name: t.String(),
  email: t.String(),
  image: t.Nullable(t.String()),
  role: t.String(),
  active: t.Boolean(),
  engine: t.Boolean(),
  studio: t.Boolean(),
});

export const PricingAccessListResponse = t.Object({
  teams: t.Array(t.String()),
  people: t.Array(PricingAccessPersonResponse),
});

export const setPricingAccessBody = t.Object({
  engine: t.Optional(t.Boolean()),
  studio: t.Optional(t.Boolean()),
});
