'use client';

import { Fragment, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { PermissionCatalog, Permissions } from '@/lib/api/endpoints/roles';
import { catalogSupport, groupResources, orderActions } from '@/utils/permissions';
import { usePermissionLabels } from '@/hooks/usePermissionLabels';
import { MatrixCheckbox } from '@/features/teams/components/roles/MatrixCheckbox';

// An editable permission matrix for one person in one project (admin-access.patch):
// resources down, actions across, a checkbox per supported cell.
export default function GodAccessMatrixEditor({
  catalog,
  value,
  onChange,
  disabled,
}: {
  catalog: PermissionCatalog;
  value: Permissions;
  onChange: (next: Permissions) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('permissions');
  const { actionLabel, resourceLabel, groupLabel } = usePermissionLabels();
  const supports = useMemo(() => catalogSupport(catalog), [catalog]);
  const groups = useMemo(
    () => groupResources(catalog.resources.map((r) => r.key)),
    [catalog.resources],
  );
  const actions = useMemo(() => orderActions(catalog.actions), [catalog.actions]);

  function toggle(resource: keyof Permissions, action: string, on: boolean) {
    const row = { ...value[resource], [action]: on };
    // Anything beyond reading needs reading; taking reading away takes the rest.
    if (on && action !== 'read' && supports(resource, 'read')) row.read = true;
    if (!on && action === 'read') for (const a of actions) row[a] = false;
    onChange({ ...value, [resource]: row });
  }

  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="border-b">
          <th className="py-1.5 pr-2 text-left text-[11px] font-medium text-muted-foreground">
            {t('resourceColumn')}
          </th>
          {actions.map((a) => (
            <th
              key={a}
              className="px-1 py-1.5 text-center text-[11px] font-medium text-muted-foreground"
            >
              {actionLabel(a)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {groups.map((group) => (
          <Fragment key={group.key}>
            <tr className="border-b bg-muted/40">
              <td className="py-1 pr-2 text-xs font-medium" colSpan={actions.length + 1}>
                {groupLabel(group.key)}
              </td>
            </tr>
            {group.resources.map((resource) => (
              <tr key={resource} className="border-b last:border-b-0">
                <td className="py-1.5 pr-2 pl-4 text-xs">{resourceLabel(resource)}</td>
                {actions.map((a) => (
                  <td key={a} className="px-1 py-1.5 text-center">
                    {supports(resource, a) && (
                      <MatrixCheckbox
                        className="mx-auto"
                        checked={!!value[resource]?.[a]}
                        disabled={disabled}
                        aria-label={`${resourceLabel(resource)}: ${actionLabel(a)}`}
                        onCheckedChange={(v) => toggle(resource, a, v === true)}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}
