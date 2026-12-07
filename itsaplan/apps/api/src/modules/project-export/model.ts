import { t } from 'elysia';
import { EXPORT_STATUSES } from './service';

export const exportParams = t.Object({ projectKey: t.String({ minLength: 1 }) });

export const exportQuery = t.Object({
  // running: In progress. open: Pitch, To-Do and In progress. all: every state but canceled.
  status: t.Optional(t.UnionEnum([...EXPORT_STATUSES])),
});

export const AccessResponse = t.Object({ allowed: t.Boolean() });
