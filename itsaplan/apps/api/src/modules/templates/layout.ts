import {
  db,
  customField,
  customFieldOption,
  issueType,
  project,
  projectDashboard,
  projectSetting,
  projectView,
  team,
} from '@repo/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import { asSidebarLayout, type SidebarLayout } from '#shared/sidebar-layout';
import { oneManAgencyDashboard } from './definitions/one-man-agency-dashboard';
import {
  FEATURE_COLUMNS,
  TEMPLATE_SETTING_KEY,
  idOf,
  optionKey,
  resolveDisplay,
  resolveFilters,
  resolveNavigation,
  resolveWidget,
  type NameMaps,
  type TemplateInstallation,
} from './install';

// Team sidebar layouts (Zescorp, team-sidebar-attendance.patch).
//
//   agency    the One-Man Agency navigation: Quick Action (New Task, New Project,
//             New Reference, New Meeting, New Client) and Navigation (Projects &
//             Tasks, Resources & Notes, Meetings, Clients, Finance Tracker).
//   standard  the stock sidebar: Work items, Initiatives, Cycles, Docs, Notes.
//
// The choice belongs to the team and applies to every project in it. The agency
// navigation points at issue types and views, so choosing it for a project that was
// not installed from the agency template first adds what is missing — by name,
// reusing anything with the same name — and never removes or changes existing rows.
// Choosing standard only hides the agency navigation; nothing is deleted, so
// switching back is instant.


export async function getTeamSidebarLayout(teamId: number): Promise<SidebarLayout> {
  const [row] = await db
    .select({ layout: team.sidebarLayout })
    .from(team)
    .where(eq(team.id, teamId));
  return asSidebarLayout(row?.layout);
}

export async function getProjectSidebarLayout(projectId: number): Promise<SidebarLayout> {
  const [row] = await db
    .select({ layout: team.sidebarLayout })
    .from(project)
    .innerJoin(team, eq(team.id, project.teamId))
    .where(eq(project.id, projectId));
  return asSidebarLayout(row?.layout);
}

const lower = (s: string) => s.trim().toLowerCase();

// Adds the agency template's issue types, custom fields, views and dashboard to an
// existing project where they are missing, then records the agency navigation for
// it. A project that already has the navigation (installed from the template, or
// set up before) is left alone. Returns whether anything was set up.
export async function applyAgencyLayout(projectId: number, userId: string): Promise<boolean> {
  const existing = await db
    .select({ value: projectSetting.value })
    .from(projectSetting)
    .where(and(eq(projectSetting.projectId, projectId), eq(projectSetting.key, TEMPLATE_SETTING_KEY)));
  const stored = existing[0]?.value as TemplateInstallation | undefined;
  if (stored?.navigation?.length) return false;

  const def = oneManAgencyDashboard;
  const maps: NameMaps = {
    column: new Map(),
    type: new Map(),
    label: new Map(),
    field: new Map(),
    option: new Map(),
    view: new Map(),
  };

  await db.transaction(async (tx) => {
    // Lock the project row so two switches at once cannot both add the same rows.
    await tx.execute(sql`SELECT 1 FROM "project" WHERE "id" = ${projectId} FOR UPDATE`);

    // Issue types: reuse by name, add the missing ones after the existing ones.
    const types = await tx
      .select({ id: issueType.id, name: issueType.name, position: issueType.position })
      .from(issueType)
      .where(eq(issueType.projectId, projectId));
    let typePosition = types.reduce((m, t) => Math.max(m, t.position), -1) + 1;
    for (const t of types) if (!maps.type.has(t.name)) maps.type.set(t.name, t.id);
    for (const t of def.issueTypes) {
      const found = types.find((x) => lower(x.name) === lower(t.name));
      if (found) {
        maps.type.set(t.name, found.id);
        continue;
      }
      const [created] = await tx
        .insert(issueType)
        .values({
          projectId,
          name: t.name,
          icon: t.icon ?? '',
          color: t.color ?? '#6b7280',
          isDefault: false,
          position: typePosition++,
        })
        .returning({ id: issueType.id });
      maps.type.set(t.name, created.id);
    }

    // Custom fields: the same name in the same scope (project-wide or one type) is
    // the same field. Options are added when missing and mapped for the filters.
    const fields = await tx
      .select({
        id: customField.id,
        name: customField.name,
        issueTypeId: customField.issueTypeId,
        position: customField.position,
      })
      .from(customField)
      .where(eq(customField.projectId, projectId));
    const positions = new Map<number | null, number>();
    for (const f of fields)
      positions.set(f.issueTypeId, Math.max(positions.get(f.issueTypeId) ?? 0, f.position + 1));
    for (const f of def.customFields ?? []) {
      const typeId = f.issueType ? idOf(maps.type, 'issue type', f.issueType) : null;
      let fieldId = fields.find((x) => lower(x.name) === lower(f.name) && x.issueTypeId === typeId)?.id;
      if (fieldId == null) {
        const position = positions.get(typeId) ?? 0;
        positions.set(typeId, position + 1);
        const [created] = await tx
          .insert(customField)
          .values({
            projectId,
            issueTypeId: typeId,
            name: f.name,
            fieldType: f.fieldType,
            memberScope: f.fieldType === 'member' ? (f.memberScope ?? 'all') : null,
            showInBody: f.showInBody ?? false,
            position,
          })
          .returning({ id: customField.id });
        fieldId = created.id;
      }
      maps.field.set(f.name, fieldId);
      if (f.options?.length) {
        const options = await tx
          .select({ id: customFieldOption.id, value: customFieldOption.value, position: customFieldOption.position })
          .from(customFieldOption)
          .where(eq(customFieldOption.fieldId, fieldId));
        let optionPosition = options.reduce((m, o) => Math.max(m, o.position), -1) + 1;
        for (const value of f.options) {
          let id = options.find((o) => o.value === value)?.id;
          if (id == null) {
            const [created] = await tx
              .insert(customFieldOption)
              .values({ fieldId, value, position: optionPosition++ })
              .returning({ id: customFieldOption.id });
            id = created.id;
          }
          maps.option.set(optionKey(f.name, value), id);
        }
      }
    }

    // Views: reuse by name, otherwise add after the existing ones.
    const views = await tx
      .select({ id: projectView.id, name: projectView.name, position: projectView.position })
      .from(projectView)
      .where(eq(projectView.projectId, projectId));
    let viewPosition = views.reduce((m, v) => Math.max(m, v.position), -1) + 1;
    for (const v of def.views ?? []) {
      const found = views.find((x) => lower(x.name) === lower(v.name));
      if (found) {
        maps.view.set(v.name, found.id);
        continue;
      }
      const [created] = await tx
        .insert(projectView)
        .values({
          projectId,
          name: v.name,
          icon: v.icon ?? null,
          filters: resolveFilters(v.filters, maps),
          display: resolveDisplay(v.display, maps),
          position: viewPosition++,
        })
        .returning({ id: projectView.id });
      maps.view.set(v.name, created.id);
    }

    // The agency dashboard, when the project has none of that name.
    const dashboards = await tx
      .select({ name: projectDashboard.name, position: projectDashboard.position })
      .from(projectDashboard)
      .where(eq(projectDashboard.projectId, projectId));
    let dashboardPosition = dashboards.reduce((m, d) => Math.max(m, d.position), -1) + 1;
    for (const d of def.dashboards ?? []) {
      if (dashboards.some((x) => lower(x.name) === lower(d.name))) continue;
      await tx.insert(projectDashboard).values({
        projectId,
        name: d.name,
        icon: d.icon ?? null,
        layout: d.layout.map((w, i) => resolveWidget(w, i, maps)),
        position: dashboardPosition++,
      });
    }

    // Turn on the sections the agency layout needs; never turn any off.
    const features: Record<string, boolean> = {};
    for (const [feature, on] of Object.entries(def.project.features ?? {})) {
      const column = FEATURE_COLUMNS[feature as keyof typeof FEATURE_COLUMNS];
      if (column && on === true) features[column] = true;
    }
    if (Object.keys(features).length) await tx.update(project).set(features).where(eq(project.id, projectId));

    const installation: TemplateInstallation = {
      templateId: def.id,
      version: def.version,
      installedAt: new Date().toISOString(),
      installedBy: userId,
      ...(stored ?? {}),
      navigation: resolveNavigation(def.navigation ?? [], maps),
      ...(def.calendar && !stored?.calendar
        ? {
            calendar: {
              typeId: idOf(maps.type, 'issue type', def.calendar.issueType),
              fieldId: idOf(maps.field, 'custom field', def.calendar.dateField),
              durationMinutes: def.calendar.durationMinutes ?? 60,
            },
          }
        : {}),
    };
    await tx
      .insert(projectSetting)
      .values({ projectId, key: TEMPLATE_SETTING_KEY, value: installation })
      .onConflictDoUpdate({
        target: [projectSetting.projectId, projectSetting.key],
        set: { value: installation },
      });
  });
  return true;
}

// Sets a team's sidebar. Choosing agency sets up every project of the team that does
// not have the agency navigation yet. Returns the projects that were set up.
export async function setTeamSidebarLayout(
  teamId: number,
  layout: SidebarLayout,
  userId: string,
): Promise<{ sidebarLayout: SidebarLayout; projectsSetUp: string[] }> {
  const [found] = await db.select({ id: team.id }).from(team).where(eq(team.id, teamId));
  if (!found) throw new HttpError(404, 'Team not found');
  await db.update(team).set({ sidebarLayout: layout }).where(eq(team.id, teamId));
  const projectsSetUp: string[] = [];
  if (layout === 'agency') {
    const rows = await db
      .select({ id: project.id, key: project.key })
      .from(project)
      .where(eq(project.teamId, teamId));
    for (const p of rows) if (await applyAgencyLayout(p.id, userId)) projectsSetUp.push(p.key);
  }
  return { sidebarLayout: layout, projectsSetUp };
}

// A template with its own navigation installed as a team's first project: the team
// takes the agency sidebar, since installing it there is that choice. With other
// projects already in the team, the team's setting stands.
export async function adoptTemplateLayout(projectId: number): Promise<void> {
  const [row] = await db
    .select({ teamId: project.teamId })
    .from(project)
    .where(eq(project.id, projectId));
  if (!row) return;
  const siblings = await db
    .select({ id: project.id })
    .from(project)
    .where(eq(project.teamId, row.teamId));
  if (siblings.length === 1)
    await db.update(team).set({ sidebarLayout: 'agency' }).where(eq(team.id, row.teamId));
}

// A project just created in a team: set up the agency navigation when the team uses it.
export async function applyTeamLayoutToNewProject(projectId: number, userId: string): Promise<void> {
  if ((await getProjectSidebarLayout(projectId)) === 'agency') await applyAgencyLayout(projectId, userId);
}

export async function teamSidebarLayouts(teamIds: number[]): Promise<Map<number, SidebarLayout>> {
  if (teamIds.length === 0) return new Map();
  const rows = await db
    .select({ id: team.id, layout: team.sidebarLayout })
    .from(team)
    .where(inArray(team.id, teamIds));
  return new Map(rows.map((r) => [r.id, asSidebarLayout(r.layout)]));
}

export { SIDEBAR_LAYOUTS, asSidebarLayout, type SidebarLayout } from '#shared/sidebar-layout';
