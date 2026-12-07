// Team sidebar layouts (Zescorp, team-sidebar-attendance.patch). Kept here, apart
// from modules/templates/layout.ts which sets them up, so the teams module can read
// the type without importing the template installer.
export const SIDEBAR_LAYOUTS = ['agency', 'standard'] as const;
export type SidebarLayout = (typeof SIDEBAR_LAYOUTS)[number];

export function asSidebarLayout(value: string | null | undefined): SidebarLayout {
  return value === 'standard' ? 'standard' : 'agency';
}
