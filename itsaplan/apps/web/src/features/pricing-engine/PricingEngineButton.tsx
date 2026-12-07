'use client';

import { useState } from 'react';
import { Calculator } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePricingAccessQuery } from '@/services/pricingEngine.service';
import { Button } from '@/components/ui/button';
import PricingEngineDialog from './PricingEngineDialog';

// Shown only to the people the api lets in (owners, HR, the admin, or a role with the
// Pricing engine permission) and only in the pricing teams' workspaces.
export default function PricingEngineButton({
  projectKey,
  issueId,
  variant = 'outline',
}: {
  projectKey: string;
  issueId?: number;
  variant?: 'outline' | 'secondary';
}) {
  const t = useTranslations('dashboards.pricing');
  const access = usePricingAccessQuery(projectKey);
  const [open, setOpen] = useState(false);
  if (!access.data?.allowed) return null;
  return (
    <>
      <Button variant={variant} size="sm" onClick={() => setOpen(true)}>
        <Calculator />
        {t('button')}
      </Button>
      <PricingEngineDialog
        projectKey={projectKey}
        issueId={issueId}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
