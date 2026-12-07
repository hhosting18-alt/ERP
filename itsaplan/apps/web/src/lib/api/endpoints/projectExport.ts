import { API_URL, apiFailure, request } from '@/lib/api/core/client';

// Projects export (Zescorp). Served by apps/api/src/modules/project-export.

export type ProjectExportStatus = 'running' | 'open' | 'all';

const base = (projectKey: string) => `/project-export/projects/${encodeURIComponent(projectKey)}`;

export const getProjectExportAccess = (projectKey: string) =>
  request<{ allowed: boolean }>(`${base(projectKey)}/access`);

// The workbook comes back as bytes, not JSON, so it skips request() and is saved
// through a temporary link.
export async function downloadProjectExport(
  projectKey: string,
  status: ProjectExportStatus,
): Promise<void> {
  const res = await fetch(`${API_URL}${base(projectKey)}?status=${status}`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) throw await apiFailure(res);
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename\*=UTF-8''([^;]+)/.exec(disposition);
  const filename = match ? decodeURIComponent(match[1]) : `projects_${status}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
