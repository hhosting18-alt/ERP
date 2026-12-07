import type { ProjectFeatures } from '#modules/projects/service';
import { oneManAgencyDashboard } from './definitions/one-man-agency-dashboard';

// A template is a project configuration written by name. The installer resolves
// every name to the id of the row it created, so a definition never holds an id
// and stays valid across instances. Definitions are code: they are versioned with
// the schema they depend on and validated in the unit test of this module.

export type StateType = 'pitch' | 'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled';

export type TemplateFieldType =
  | 'text'
  | 'markdown'
  | 'url'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'datetime_range'
  | 'select'
  | 'multi_select'
  | 'member';

export interface TemplateState {
  name: string;
  stateType: StateType;
  color?: string;
  wipLimit?: number;
}

export interface TemplateIssueType {
  name: string;
  color?: string;
  icon?: string;
  // The type a new issue starts with. Without one flagged, the first type is it.
  isDefault?: boolean;
}

export interface TemplateLabel {
  name: string;
  color?: string;
}

export interface TemplateLabelGroup {
  name: string;
  color?: string;
  labels: TemplateLabel[];
}

export interface TemplateCustomField {
  name: string;
  fieldType: TemplateFieldType;
  // Restricts the field to one issue type, by name. Absent: every type.
  issueType?: string;
  options?: string[];
  memberScope?: 'all' | 'humans' | 'agents';
  showInBody?: boolean;
}

// A reference to a custom field by name, where the UI shape carries `cf:<id>`.
export interface CustomFieldRef {
  customField: string;
}

// The filter condition of a view, a dashboard widget or an action, with the
// project-scoped values written by name: state names for `status`, type names for
// `type`, label names for `labels`, option values for a select field. Every other
// field takes the value the UI stores (a state type, a priority, a date).
export interface TemplateFilterCondition {
  field:
    | 'status'
    | 'statusType'
    | 'type'
    | 'labels'
    | 'priority'
    | 'assignee'
    | 'dueDate'
    | 'startDate'
    | 'created'
    | 'updated'
    | 'payment'
    | CustomFieldRef;
  op: 'is' | 'is_not' | 'before' | 'after' | 'is_set' | 'is_not_set' | 'contains' | 'not_contains';
  values?: (string | number | boolean | null)[];
}

export interface TemplateFilterSet {
  conditions: TemplateFilterCondition[];
}

export type TemplateViewLayout = 'kanban' | 'table' | 'timeline' | 'calendar';

export type TemplateProperty =
  | 'id'
  | 'status'
  | 'priority'
  | 'type'
  | 'assignee'
  | 'delegate'
  | 'labels'
  | 'startDate'
  | 'dueDate'
  | 'created'
  | 'updated'
  | 'payment'
  | CustomFieldRef;

// The subset of the web app's SavedViewDisplay a template sets. Whatever it leaves
// out, the web app fills from that layout's defaults when the view is opened.
export interface TemplateViewDisplay {
  layout: TemplateViewLayout;
  group?: 'none' | 'status' | 'assignee' | 'priority' | 'type';
  subgroup?: 'none' | 'status' | 'assignee' | 'priority' | 'type';
  sort?: {
    field: 'manual' | 'title' | 'priority' | 'dueDate' | 'startDate' | 'created' | 'updated';
    dir: 'asc' | 'desc';
  };
  properties?: TemplateProperty[];
  calendarDateField?: 'dueDate' | 'startDate' | CustomFieldRef;
  timelineScale?: 'week' | 'month' | 'quarter';
}

export interface TemplateView {
  name: string;
  icon?: string;
  filters?: TemplateFilterSet;
  display: TemplateViewDisplay;
}

// One tile of a dashboard, on the web app's 12-column grid. `filters` is read by the
// stat and recent_issues widgets; `by` by breakdown; `view` names one of the
// template's own views and is what the view widget renders; the rest carry no
// reference.
export interface TemplateWidget {
  type: 'stat' | 'recent_issues' | 'activity_feed' | 'pulse' | 'throughput' | 'breakdown' | 'view';
  x: number;
  y: number;
  w: number;
  h: number;
  title?: string;
  filters?: TemplateFilterSet;
  view?: string;
  by?: 'status' | 'priority' | 'type' | 'assignee';
  sort?: 'created' | 'updated';
  limit?: number;
  weeks?: number;
  granularity?: 'hour' | 'day' | 'week';
}

export interface TemplateDashboard {
  name: string;
  icon?: string;
  layout: TemplateWidget[];
}

// A manual action: the issues it applies to and the patch it applies, by name.
export interface TemplateAction {
  name: string;
  icon?: string;
  condition?: TemplateFilterSet;
  effect: {
    state?: string;
    type?: string;
    labels?: string[];
    priority?: string;
  };
}

// One entry of the project's sidebar when a template supplies its own navigation.
// `view` opens one of the template's views; `newIssueType` opens the new-item dialog
// with that type preselected. Exactly one of the two is set. Icons are view icon
// names (the web app's viewIcons set).
export interface TemplateNavItem {
  label: string;
  icon?: string;
  view?: string;
  newIssueType?: string;
}

export interface TemplateNavGroup {
  name: string;
  items: TemplateNavItem[];
}

// The template's meetings: items of `issueType` whose `dateField` (a datetime or
// datetime_range field) is set appear in the Outlook calendar of every project member
// who connected Outlook. A datetime field's entry lasts `durationMinutes` (default 60).
export interface TemplateCalendar {
  issueType: string;
  dateField: string;
  durationMinutes?: number;
}

export interface TemplateDefinition {
  id: string;
  version: number;
  name: string;
  description: string;
  category: string;
  project: {
    // The key the install dialog suggests; the caller may change it.
    key: string;
    name: string;
    description?: string;
    features?: Partial<ProjectFeatures>;
  };
  states: TemplateState[];
  issueTypes: TemplateIssueType[];
  labelGroups?: TemplateLabelGroup[];
  labels?: TemplateLabel[];
  customFields?: TemplateCustomField[];
  views?: TemplateView[];
  dashboards?: TemplateDashboard[];
  actions?: TemplateAction[];
  // Replaces the sidebar's "Work items" entry for a project installed from the
  // template. Absent: the project keeps the standard sidebar.
  navigation?: TemplateNavGroup[];
  calendar?: TemplateCalendar;
}

export const TEMPLATES: Record<string, TemplateDefinition> = {
  [oneManAgencyDashboard.id]: oneManAgencyDashboard,
};

export function getTemplateDefinition(id: string): TemplateDefinition | null {
  return TEMPLATES[id] ?? null;
}
