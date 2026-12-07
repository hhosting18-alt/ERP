'use client';

import { useState } from 'react';
import { Clock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import TimesheetDialog from './TimesheetDialog';

// The Timesheet button on the dashboard (Zescorp, timesheet.patch), next to
// Attendance. Everyone has one: a timesheet is per person.
export default function TimesheetButton() {
  const t = useTranslations('attendance.timesheet');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Clock />
        {t('button')}
      </Button>
      <TimesheetDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
