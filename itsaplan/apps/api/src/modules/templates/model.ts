import { t } from 'elysia';
import { PROJECT_DESCRIPTION_LIMIT } from '#modules/projects/model';

export const templateParams = t.Object({ templateId: t.String() });

// What the gallery shows per template: its identity plus how much of each section it
// creates, so a card says what an install produces before it is opened.
export const TemplateSummaryResponse = t.Object({
  id: t.String(),
  version: t.Number(),
  name: t.String(),
  description: t.String(),
  category: t.String(),
  suggestedKey: t.String(),
  suggestedName: t.String(),
  counts: t.Object({
    states: t.Number(),
    issueTypes: t.Number(),
    labels: t.Number(),
    customFields: t.Number(),
    views: t.Number(),
    dashboards: t.Number(),
    actions: t.Number(),
  }),
});

export const TemplateListResponse = t.Array(TemplateSummaryResponse);

// The preview: every section by name, in the order it is created. Enough for the
// "what it contains" screen; it carries no ids because none exist yet.
export const TemplateDetailResponse = t.Composite([
  TemplateSummaryResponse,
  t.Object({
    states: t.Array(t.Object({ name: t.String(), stateType: t.String(), color: t.String() })),
    issueTypes: t.Array(t.Object({ name: t.String(), color: t.String(), isDefault: t.Boolean() })),
    labelGroups: t.Array(
      t.Object({
        name: t.String(),
        color: t.String(),
        labels: t.Array(t.Object({ name: t.String(), color: t.String() })),
      }),
    ),
    labels: t.Array(t.Object({ name: t.String(), color: t.String() })),
    customFields: t.Array(
      t.Object({
        name: t.String(),
        fieldType: t.String(),
        issueType: t.Nullable(t.String()),
        options: t.Array(t.String()),
      }),
    ),
    views: t.Array(
      t.Object({ name: t.String(), icon: t.Nullable(t.String()), layout: t.String() }),
    ),
    dashboards: t.Array(t.Object({ name: t.String(), widgets: t.Number() })),
    actions: t.Array(t.Object({ name: t.String(), icon: t.String() })),
  }),
]);

// The same project fields a create takes; the template supplies everything else.
export const installTemplateBody = t.Object({
  key: t.String({ minLength: 1 }),
  name: t.String({ minLength: 1 }),
  description: t.Optional(t.String({ maxLength: PROJECT_DESCRIPTION_LIMIT })),
});

// Wrapped so a project created without a template answers a body, not an empty
// response: Elysia sends null as no content.
export const TemplateInstallationResponse = t.Object({
  installation: t.Nullable(
    t.Object({
      templateId: t.String(),
      version: t.Number(),
      installedAt: t.String(),
      installedBy: t.String(),
      // The registry's current version of that template, or null when the template
      // is no longer in the registry.
      latestVersion: t.Nullable(t.Number()),
      // The sidebar navigation the template installed, or absent for a template
      // that keeps the standard sidebar.
      calendar: t.Optional(
        t.Object({ typeId: t.Number(), fieldId: t.Number(), durationMinutes: t.Number() }),
      ),
      navigation: t.Optional(
        t.Array(
          t.Object({
            name: t.String(),
            items: t.Array(
              t.Object({
                label: t.String(),
                icon: t.Nullable(t.String()),
                viewId: t.Optional(t.Number()),
                typeId: t.Optional(t.Number()),
              }),
            ),
          }),
        ),
      ),
    }),
  ),
});
