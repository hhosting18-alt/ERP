'use client';

import { useState } from 'react';
import { ChevronDown, FileSpreadsheet } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { downloadProjectExport, type ProjectExportStatus } from '@/lib/api/endpoints/projectExport';
import { useProjectExportAccessQuery } from '@/services/projectExport.service';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const CHOICES: ProjectExportStatus[] = ['running', 'open', 'all'];

// The Export projects button on the dashboard (Zescorp, project-export.patch), next to
// the Pricing engine. Shown only to the people the api lets in: the admin, HR, team
// owners and workspace owners (project-export-access.patch). The answer is re-asked
// often, so a promotion shows the button within seconds.
export default function ProjectExportButton({ projectKey }: { projectKey: string }) {
  const t = useTranslations('dashboards.export');
  const access = useProjectExportAccessQuery(projectKey);
  const [exporting, setExporting] = useState(false);
  if (!access.data?.allowed) return null;

  async function run(status: ProjectExportStatus) {
    setExporting(true);
    try {
      await downloadProjectExport(projectKey, status);
      toast.success(t('done'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('failed'));
    } finally {
      setExporting(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={exporting}>
          <FileSpreadsheet />
          {exporting ? t('exporting') : t('button')}
          <ChevronDown className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs text-muted-foreground">
          {t('title')}
        </DropdownMenuLabel>
        {CHOICES.map((status) => (
          <DropdownMenuItem
            key={status}
            className="flex-col items-start gap-0.5"
            onSelect={() => void run(status)}
          >
            <span>{t(`${status}.label`)}</span>
            <span className="text-xs text-muted-foreground">{t(`${status}.hint`)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
