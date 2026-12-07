import { request } from '@/lib/api/core/client';

// Project templates.
//
// These types and calls lived in lib/api.ts before v1.0.0 split that file into
// lib/api/core and lib/api/endpoints. Same routes, same shapes — only the module
// they are declared in changed.

// A saved view (a tab above the work items view): a named filter set plus a display
// snapshot (layout + that layout's settings). The view itself is shared by the
// project; only `favorite` is per user. filters/display are stored as jsonb.
// One sidebar entry a project template installed: a link to one of its views or a
// shortcut that opens the new-item dialog with a type preselected.
export interface TemplateNavItem {
  label: string;
  icon: string | null;
  viewId?: number;
  typeId?: number;
}

export interface TemplateNavGroup {
  name: string;
  items: TemplateNavItem[];
}

// Which template a project was installed from. `navigation` is present only for a
// template that supplies its own sidebar; the project then shows it in place of the
// Work items entry.
export interface TemplateInstallation {
  templateId: string;
  version: number;
  installedAt: string;
  installedBy: string;
  latestVersion: number | null;
  navigation?: TemplateNavGroup[];
}

// Which template a project was installed from, or null for a project created
// without one. Read by the sidebar to swap in the template's own navigation.
export const getProjectTemplate = (projectKey: string) =>
  request<{ installation: TemplateInstallation | null }>(`/projects/${projectKey}/template`);
