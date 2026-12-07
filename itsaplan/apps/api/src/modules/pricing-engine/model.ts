import { t } from 'elysia';

export const pricingParams = t.Object({ projectKey: t.String({ minLength: 1 }) });

export const sessionQuery = t.Object({
  issueId: t.Optional(t.Numeric({ minimum: 1 })),
});

const Document = t.Record(t.String(), t.Unknown());
const Stored = t.Object({ data: t.Unknown(), version: t.Number() });

export const AccessResponse = t.Object({ allowed: t.Boolean() });

export const SessionResponse = t.Object({
  html: t.String(),
  workspace: t.Object({ key: t.String(), name: t.String(), teamName: t.String() }),
  card: t.Nullable(t.Object({ id: t.Number(), identifier: t.String(), title: t.String() })),
  setup: t.Nullable(Stored),
  quote: t.Nullable(Stored),
  targets: t.Array(t.Object({ key: t.String(), name: t.String() })),
  canAddTasks: t.Boolean(),
  canEditSetup: t.Boolean(),
  ai: t.Boolean(),
});

export const saveSetupBody = t.Object({
  data: Document,
  version: t.Nullable(t.Number({ minimum: 1 })),
});

export const saveQuoteBody = t.Object({
  issueId: t.Nullable(t.Number({ minimum: 1 })),
  data: Document,
  version: t.Nullable(t.Number({ minimum: 1 })),
});

export const SavedResponse = t.Object({ version: t.Number() });

export const createBody = t.Object({
  issueId: t.Optional(t.Number({ minimum: 1 })),
  targetProjectKey: t.Optional(t.String({ minLength: 1 })),
  title: t.Optional(t.String({ maxLength: 500 })),
  description: t.Optional(t.String({ maxLength: 50_000 })),
  quote: t.Optional(Document),
  tasks: t.Array(
    t.Object({
      title: t.String({ minLength: 1, maxLength: 500 }),
      description: t.Optional(t.String({ maxLength: 20_000 })),
    }),
    { maxItems: 300 },
  ),
});

export const CreatedResponse = t.Object({
  issueId: t.Number(),
  workspaceKey: t.String(),
  sequenceNumber: t.Number(),
  created: t.Number(),
  skipped: t.Number(),
  failed: t.Array(t.String()),
});

export const aiBody = t.Object({ prompt: t.String({ minLength: 1, maxLength: 60_000 }) });
export const AiResponse = t.Object({ json: t.Unknown() });
