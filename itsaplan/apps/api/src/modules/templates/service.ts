import { getProjectSetting } from '#shared/project-settings';
import { TEMPLATES, getTemplateDefinition, type TemplateDefinition } from './registry';
import { TEMPLATE_SETTING_KEY, type TemplateInstallation } from './install';
import { getProjectSidebarLayout } from './layout';

function labelCount(d: TemplateDefinition): number {
  return (d.labels?.length ?? 0) + (d.labelGroups ?? []).reduce((n, g) => n + g.labels.length, 0);
}

export function templateSummary(d: TemplateDefinition) {
  return {
    id: d.id,
    version: d.version,
    name: d.name,
    description: d.description,
    category: d.category,
    suggestedKey: d.project.key,
    suggestedName: d.project.name,
    counts: {
      states: d.states.length,
      issueTypes: d.issueTypes.length,
      labels: labelCount(d),
      customFields: d.customFields?.length ?? 0,
      views: d.views?.length ?? 0,
      dashboards: d.dashboards?.length ?? 0,
      actions: d.actions?.length ?? 0,
    },
  };
}

export function listTemplates() {
  return Object.values(TEMPLATES).map(templateSummary);
}

export function getTemplate(id: string) {
  const d = getTemplateDefinition(id);
  if (!d) return null;
  return {
    ...templateSummary(d),
    states: d.states.map((s) => ({
      name: s.name,
      stateType: s.stateType,
      color: s.color ?? '#6b7280',
    })),
    issueTypes: d.issueTypes.map((t, i) => ({
      name: t.name,
      color: t.color ?? '#6b7280',
      isDefault: d.issueTypes.some((x) => x.isDefault) ? !!t.isDefault : i === 0,
    })),
    labelGroups: (d.labelGroups ?? []).map((g) => ({
      name: g.name,
      color: g.color ?? '#6b7280',
      labels: g.labels.map((l) => ({ name: l.name, color: l.color ?? '#6b7280' })),
    })),
    labels: (d.labels ?? []).map((l) => ({ name: l.name, color: l.color ?? '#6b7280' })),
    customFields: (d.customFields ?? []).map((f) => ({
      name: f.name,
      fieldType: f.fieldType,
      issueType: f.issueType ?? null,
      options: f.options ?? [],
    })),
    views: (d.views ?? []).map((v) => ({
      name: v.name,
      icon: v.icon ?? null,
      layout: v.display.layout,
    })),
    dashboards: (d.dashboards ?? []).map((x) => ({ name: x.name, widgets: x.layout.length })),
    actions: (d.actions ?? []).map((a) => ({ name: a.name, icon: a.icon ?? '' })),
  };
}

// Which template a project was installed from, with the registry's current version
// beside it so a settings page can say whether a newer one exists.
// The agency navigation is left out when the project's team uses the standard
// sidebar (team.sidebar_layout), so the web app shows the stock sidebar and the
// project root opens the board. Nothing is removed; switching back restores it.
export async function getProjectTemplateInstallation(projectId: number) {
  const stored = await getProjectSetting<TemplateInstallation>(projectId, TEMPLATE_SETTING_KEY);
  if (!stored) return { installation: null };
  const { navigation, ...rest } = stored;
  const layout = await getProjectSidebarLayout(projectId);
  return {
    installation: {
      ...rest,
      ...(navigation && layout === 'agency' ? { navigation } : {}),
      latestVersion: getTemplateDefinition(stored.templateId)?.version ?? null,
    },
  };
}
