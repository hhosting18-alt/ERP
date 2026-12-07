import { usePathname } from 'next/navigation';
import { useContext } from 'react';
import type { TemplateNavGroup } from '@/lib/api/endpoints/templates';
import { viewPath } from '@/utils/paths';
import { viewIcon } from '@/utils/viewIcons';
import { usePermissions } from '@/hooks/usePermissions';
import { ShellCtx } from '@/context/shellContext';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
} from '@/components/ui/sidebar';
import SidebarNavItem from '@/components/layout/SidebarNavItem';
import SidebarNavAction from '@/components/layout/SidebarNavAction';

// The sidebar groups a project template installed, shown in place of the Work items
// entry. A group's name is its heading; an item either links to one of the
// template's views or opens the new-item dialog with the template's type. Labels
// come from the template as installed, so they are not translated.
export default function SidebarTemplateNav({
  projectKey,
  groups,
}: {
  projectKey: string;
  groups: TemplateNavGroup[];
}) {
  const pathname = usePathname();
  const { can } = usePermissions();
  const shell = useContext(ShellCtx);
  const canCreate = can('work_items', 'create');

  return (
    <>
      {groups.map((group) => (
        <SidebarGroup key={group.name}>
          <SidebarGroupLabel>{group.name}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {group.items.map((item) =>
                item.viewId != null ? (
                  <SidebarNavItem
                    key={`${group.name}:${item.label}`}
                    href={viewPath(projectKey, item.viewId)}
                    icon={viewIcon(item.icon)}
                    label={item.label}
                    active={pathname === viewPath(projectKey, item.viewId)}
                    disabled={false}
                  />
                ) : (
                  <SidebarNavAction
                    key={`${group.name}:${item.label}`}
                    icon={viewIcon(item.icon)}
                    label={item.label}
                    disabled={!canCreate || !shell}
                    onClick={() => shell?.onAddIssue({ typeId: item.typeId ?? null })}
                  />
                ),
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  );
}
