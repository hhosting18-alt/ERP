import {
  db,
  project,
  projectMember,
  teamRole,
  team,
  teamMember,
  projectColumn,
  issueType,
  labelGroup,
  label,
  customField,
  customFieldOption,
  projectView,
  projectDashboard,
  projectAction,
  projectSetting,
} from '@repo/db';
import { and, eq } from 'drizzle-orm';
import { HttpError } from '#shared/lib';
import { defaultMemberPermissions, hrRolePermissions, HR_ROLE_NAME } from '#shared/permissions';
import { getProjectById, setAutoArchiveSettings, type ProjectRow } from '#modules/projects/service';
import { getProjectDefaults } from '#modules/settings/service';
import type {
  CustomFieldRef,
  TemplateAction,
  TemplateDefinition,
  TemplateFilterSet,
  TemplateNavGroup,
  TemplateProperty,
  TemplateViewDisplay,
  TemplateWidget,
} from './registry';

// The project_setting key that records which template a project was installed from.
export const TEMPLATE_SETTING_KEY = 'template';

// The sidebar navigation a template installed, with its names resolved to the ids
// of the created rows. Stored beside the installation record and read by the web
// app's sidebar.
export interface InstalledNavItem {
  label: string;
  icon: string | null;
  viewId?: number;
  typeId?: number;
}

export interface InstalledNavGroup {
  name: string;
  items: InstalledNavItem[];
}

// The template's meetings, resolved to the type and field ids. Read by the Outlook
// sync, which puts these items in every member's connected calendar.
export interface InstalledCalendar {
  typeId: number;
  fieldId: number;
  durationMinutes: number;
}

export interface TemplateInstallation {
  templateId: string;
  version: number;
  installedAt: string;
  installedBy: string;
  navigation?: InstalledNavGroup[];
  calendar?: InstalledCalendar;
}

export interface InstallTemplateInput {
  key: string;
  name: string;
  description?: string;
  // The team the new project belongs to. Omitted: the installer uses the owner's
  // own team, creating one named after the project when the owner has none. Every
  // project must have a team from v1.0.0 on, and a template may be installed into
  // any of them.
  teamId?: number;
}

// Name → id of the rows created so far. Filled in dependency order, then read by
// the sections that reference other sections (views, dashboards, actions).
export interface NameMaps {
  column: Map<string, number>;
  type: Map<string, number>;
  label: Map<string, number>;
  field: Map<string, number>;
  // option ids keyed "<field name>\u0000<option value>"
  option: Map<string, number>;
  view: Map<string, number>;
}

export function optionKey(field: string, value: string): string {
  return `${field}\u0000${value}`;
}

function isFieldRef(v: unknown): v is CustomFieldRef {
  return typeof v === 'object' && v !== null && 'customField' in v;
}

// A definition names something it did not define. The registry is code, so this is a
// defect in a definition, not a request error: fail loudly with the name.
function unresolved(kind: string, name: string): never {
  throw new Error(`template definition references an unknown ${kind}: "${name}"`);
}

export function idOf(map: Map<string, number>, kind: string, name: string): number {
  const id = map.get(name);
  return id ?? unresolved(kind, name);
}

function fieldKey(maps: NameMaps, ref: CustomFieldRef): string {
  return `cf:${idOf(maps.field, 'custom field', ref.customField)}`;
}

// The FilterSet shape the web app stores (utils/filters.ts), with the names of a
// template condition replaced by ids. Values whose field carries no project-scoped
// id pass through.
export function resolveFilters(filters: TemplateFilterSet | undefined, maps: NameMaps): unknown {
  if (!filters) return {};
  let n = 0;
  const conditions = filters.conditions.map((cond) => {
    const values = cond.values ?? [];
    let field: string;
    let resolved: unknown[] = values;
    if (isFieldRef(cond.field)) {
      const name = cond.field.customField;
      field = fieldKey(maps, cond.field);
      resolved = values.map((v) =>
        typeof v === 'string' && maps.option.has(optionKey(name, v))
          ? maps.option.get(optionKey(name, v))
          : v,
      );
    } else {
      field = cond.field;
      const byName =
        field === 'status'
          ? { map: maps.column, kind: 'state' }
          : field === 'type'
            ? { map: maps.type, kind: 'issue type' }
            : field === 'labels'
              ? { map: maps.label, kind: 'label' }
              : null;
      if (byName) {
        resolved = values.map((v) =>
          typeof v === 'string' ? idOf(byName.map, byName.kind, v) : v,
        );
      }
    }
    n += 1;
    return { id: `tpl-${n}`, field, op: cond.op, values: resolved };
  });
  return { conditions };
}

function resolveProperties(props: TemplateProperty[] | undefined, maps: NameMaps) {
  return props?.map((p) => (isFieldRef(p) ? fieldKey(maps, p) : p));
}

// The SavedViewDisplay blob (utils/viewSettings.ts). Keys a template does not set are
// left out; the web app fills them from the layout's defaults on read.
export function resolveDisplay(display: TemplateViewDisplay, maps: NameMaps): Record<string, unknown> {
  const out: Record<string, unknown> = { layout: display.layout };
  if (display.group) out.group = display.group;
  if (display.subgroup) out.subgroup = display.subgroup;
  if (display.sort) out.sort = display.sort;
  if (display.properties) out.properties = resolveProperties(display.properties, maps);
  if (display.calendarDateField) {
    out.calendarDateField = isFieldRef(display.calendarDateField)
      ? fieldKey(maps, display.calendarDateField)
      : display.calendarDateField;
  }
  if (display.timelineScale) out.timelineScale = display.timelineScale;
  return out;
}

// One WidgetInstance of the dashboard layout (utils/dashboardWidgets.ts).
export function resolveWidget(w: TemplateWidget, index: number, maps: NameMaps): Record<string, unknown> {
  const config: Record<string, unknown> = {};
  if (w.filters) config.filters = resolveFilters(w.filters, maps);
  if (w.by) config.by = w.by;
  if (w.sort) config.sort = w.sort;
  if (w.limit != null) config.limit = w.limit;
  if (w.weeks != null) config.weeks = w.weeks;
  if (w.granularity) config.granularity = w.granularity;
  if (w.view) config.viewId = idOf(maps.view, 'view', w.view);
  return {
    id: `tpl-${index + 1}`,
    type: w.type,
    x: w.x,
    y: w.y,
    w: w.w,
    h: w.h,
    ...(w.title ? { title: w.title } : {}),
    config,
  };
}

// The partial issue patch an action applies (ActionEffect in the web app).
function resolveEffect(effect: TemplateAction['effect'], maps: NameMaps): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (effect.state) out.columnId = idOf(maps.column, 'state', effect.state);
  if (effect.type) out.typeId = idOf(maps.type, 'issue type', effect.type);
  if (effect.labels) out.labelIds = effect.labels.map((l) => idOf(maps.label, 'label', l));
  if (effect.priority) out.priority = effect.priority;
  return out;
}

export function resolveNavigation(groups: TemplateNavGroup[], maps: NameMaps): InstalledNavGroup[] {
  return groups.map((g) => ({
    name: g.name,
    items: g.items.map((item) => {
      const out: InstalledNavItem = { label: item.label, icon: item.icon ?? null };
      if (item.view) out.viewId = idOf(maps.view, 'view', item.view);
      if (item.newIssueType) out.typeId = idOf(maps.type, 'issue type', item.newIssueType);
      return out;
    }),
  }));
}

export const FEATURE_COLUMNS = {
  dashboards: 'dashboardsEnabled',
  initiatives: 'initiativesEnabled',
  cycles: 'cyclesEnabled',
  documents: 'documentsEnabled',
  notes: 'notesEnabled',
  subtasks: 'subtasksEnabled',
  checklists: 'checklistsEnabled',
  issueStats: 'issueStatsEnabled',
} as const;

// Creates a project from a template definition. Everything the definition names is
// created in one transaction in dependency order, so a failure leaves nothing behind
// and a view or an action never points at a row that does not exist. The caller
// becomes the project's owner and the project gets the same default Member role a
// created one does. Follows the shape of modules/projects/copy.ts, which copies the
// same sections from an existing project.
// The team a template installs into. An explicit teamId wins, so a caller may put a
// project in any team it likes. Without one the owner's own team is used — and when
// the owner belongs to none, a team named after the project is created and the owner
// made its owner. This keeps installing a template a single call however many
// templates and teams the instance grows to.
async function resolveTeamId(input: InstallTemplateInput, ownerId: string): Promise<number> {
  if (input.teamId !== undefined) {
    const found = await db.query.team.findFirst({ where: eq(team.id, input.teamId) });
    if (!found) throw new HttpError(404, `No team with id ${input.teamId}`);
    const membership = await db.query.teamMember.findFirst({
      where: and(eq(teamMember.teamId, input.teamId), eq(teamMember.userId, ownerId)),
    });
    if (!membership) throw new HttpError(403, 'The owner does not belong to that team');
    return input.teamId;
  }
  const own = await db.query.teamMember.findFirst({
    where: and(eq(teamMember.userId, ownerId), eq(teamMember.role, 'owner')),
  });
  if (own) return own.teamId;
  const [created] = await db.insert(team).values({ name: input.name }).returning();
  await db.insert(teamMember).values({ teamId: created.id, userId: ownerId, role: 'owner' });
  return created.id;
}

export async function installTemplate(
  definition: TemplateDefinition,
  input: InstallTemplateInput,
  ownerId: string,
): Promise<ProjectRow> {
  if (definition.states.length === 0) throw new HttpError(400, 'Template defines no states');
  if (definition.issueTypes.length === 0) {
    throw new HttpError(400, 'Template defines no issue types');
  }
  const defaults = await getProjectDefaults();
  const teamId = await resolveTeamId(input, ownerId);

  const maps: NameMaps = {
    column: new Map(),
    type: new Map(),
    label: new Map(),
    field: new Map(),
    option: new Map(),
    view: new Map(),
  };

  const projectId = await db.transaction(async (tx) => {
    const features: Record<string, boolean> = {};
    for (const [feature, on] of Object.entries(definition.project.features ?? {})) {
      const column = FEATURE_COLUMNS[feature as keyof typeof FEATURE_COLUMNS];
      if (column && typeof on === 'boolean') features[column] = on;
    }

    const [row] = await tx
      .insert(project)
      .values({
        teamId,
        key: input.key,
        name: input.name,
        description: input.description ?? definition.project.description ?? '',
        mcpEnabled: defaults.mcpEnabled,
        ...features,
      })
      .returning();
    await tx.insert(projectMember).values({ projectId: row.id, userId: ownerId, role: 'owner' });
    // A team carries exactly one default role from v1.0.0 on, shared by every one of
    // its projects. Only mint one when the team has none yet — installing a second
    // template into the same team reuses the role already there.
    const existingDefault = await tx.query.teamRole.findFirst({
      where: and(eq(teamRole.teamId, teamId), eq(teamRole.isDefault, true)),
    });
    if (!existingDefault) {
      await tx.insert(teamRole).values({
        teamId,
        name: 'Member',
        isDefault: true,
        permissions: defaultMemberPermissions(),
      });
    }
    // Zescorp: the team's HR role (hr-role-attendance.patch); kept when it exists.
    await tx
      .insert(teamRole)
      .values({ teamId, name: HR_ROLE_NAME, isDefault: false, permissions: hrRolePermissions() })
      .onConflictDoNothing();

    for (const [position, state] of definition.states.entries()) {
      const [created] = await tx
        .insert(projectColumn)
        .values({
          projectId: row.id,
          name: state.name,
          stateType: state.stateType,
          color: state.color ?? '#6b7280',
          position,
          wipLimit: state.wipLimit ?? null,
        })
        .returning({ id: projectColumn.id });
      maps.column.set(state.name, created.id);
    }

    const hasDefault = definition.issueTypes.some((t) => t.isDefault);
    for (const [position, type] of definition.issueTypes.entries()) {
      const [created] = await tx
        .insert(issueType)
        .values({
          projectId: row.id,
          name: type.name,
          icon: type.icon ?? '',
          color: type.color ?? '#6b7280',
          isDefault: hasDefault ? !!type.isDefault : position === 0,
          position,
        })
        .returning({ id: issueType.id });
      maps.type.set(type.name, created.id);
    }

    for (const group of definition.labelGroups ?? []) {
      const [createdGroup] = await tx
        .insert(labelGroup)
        .values({ projectId: row.id, name: group.name, color: group.color ?? '#6b7280' })
        .returning({ id: labelGroup.id });
      for (const l of group.labels) {
        const [created] = await tx
          .insert(label)
          .values({
            projectId: row.id,
            groupId: createdGroup.id,
            name: l.name,
            color: l.color ?? '#6b7280',
          })
          .returning({ id: label.id });
        maps.label.set(l.name, created.id);
      }
    }
    for (const l of definition.labels ?? []) {
      const [created] = await tx
        .insert(label)
        .values({ projectId: row.id, name: l.name, color: l.color ?? '#6b7280' })
        .returning({ id: label.id });
      maps.label.set(l.name, created.id);
    }

    // Position counts per scope the way createCustomField does: project-wide fields
    // and each type's own fields are ordered separately.
    const fieldPositions = new Map<number | null, number>();
    for (const f of definition.customFields ?? []) {
      const issueTypeId = f.issueType ? idOf(maps.type, 'issue type', f.issueType) : null;
      const position = fieldPositions.get(issueTypeId) ?? 0;
      fieldPositions.set(issueTypeId, position + 1);
      const [created] = await tx
        .insert(customField)
        .values({
          projectId: row.id,
          issueTypeId,
          name: f.name,
          fieldType: f.fieldType,
          memberScope: f.fieldType === 'member' ? (f.memberScope ?? 'all') : null,
          showInBody: f.showInBody ?? false,
          position,
        })
        .returning({ id: customField.id });
      maps.field.set(f.name, created.id);
      for (const [index, value] of (f.options ?? []).entries()) {
        const [option] = await tx
          .insert(customFieldOption)
          .values({ fieldId: created.id, value, position: index })
          .returning({ id: customFieldOption.id });
        maps.option.set(optionKey(f.name, value), option.id);
      }
    }

    for (const [position, v] of (definition.views ?? []).entries()) {
      const [created] = await tx
        .insert(projectView)
        .values({
          projectId: row.id,
          name: v.name,
          icon: v.icon ?? null,
          filters: resolveFilters(v.filters, maps),
          display: resolveDisplay(v.display, maps),
          position,
        })
        .returning({ id: projectView.id });
      maps.view.set(v.name, created.id);
    }

    for (const [position, d] of (definition.dashboards ?? []).entries()) {
      await tx.insert(projectDashboard).values({
        projectId: row.id,
        name: d.name,
        icon: d.icon ?? null,
        layout: d.layout.map((w, i) => resolveWidget(w, i, maps)),
        position,
      });
    }

    for (const [position, a] of (definition.actions ?? []).entries()) {
      await tx.insert(projectAction).values({
        projectId: row.id,
        name: a.name,
        icon: a.icon ?? '',
        condition: resolveFilters(a.condition, maps),
        effect: resolveEffect(a.effect, maps),
        position,
      });
    }

    const installation: TemplateInstallation = {
      templateId: definition.id,
      version: definition.version,
      installedAt: new Date().toISOString(),
      installedBy: ownerId,
      ...(definition.navigation
        ? { navigation: resolveNavigation(definition.navigation, maps) }
        : {}),
      ...(definition.calendar
        ? {
            calendar: {
              typeId: idOf(maps.type, 'issue type', definition.calendar.issueType),
              fieldId: idOf(maps.field, 'custom field', definition.calendar.dateField),
              durationMinutes: definition.calendar.durationMinutes ?? 60,
            },
          }
        : {}),
    };
    await tx
      .insert(projectSetting)
      .values({ projectId: row.id, key: TEMPLATE_SETTING_KEY, value: installation });

    return row.id;
  });

  // The same auto-archive thresholds a created project starts with; the setter owns
  // the key and its defaults.
  await setAutoArchiveSettings(projectId, { completedDays: 28, canceledDays: 7 });
  return (await getProjectById(projectId))!;
}
