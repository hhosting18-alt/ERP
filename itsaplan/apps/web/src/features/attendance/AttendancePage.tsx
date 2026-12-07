'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMyAttendanceQuery } from '@/services/attendance.service';
import SectionPageView from '@/components/common/page/SectionPageView';
import SectionPageSkeleton from '@/components/common/skeleton/SectionPageSkeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { monthEnd, monthStart } from './dates';
import LeaveBalanceCard from './components/LeaveBalanceCard';
import LeaveDialog from './components/LeaveDialog';
import LeaveList from './components/LeaveList';
import MonthCalendar from './components/MonthCalendar';
import TeamAttendance from './components/TeamAttendance';
import TodayCard from './components/TodayCard';

// Attendance (Zescorp). Everyone gets "My attendance": mark today, apply for leave
// (only through its button), their leave balance, and a read-only month calendar of
// their own days. Team owners, the admin and HR also get
// "Team attendance". The register is per person, so this page is the same from
// whichever team's sidebar it is opened.
export default function AttendancePage() {
  const t = useTranslations('attendance');
  // Which month the calendar shows; null until the API has said what today is.
  const [month, setMonth] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);

  // The first load asks for the current month (the API's default range).
  const probe = useMyAttendanceQuery(month ? monthStart(month) : '', month ? monthEnd(month) : '');
  const data = probe.data;
  const today = data?.today ?? null;

  if (!data || !today) {
    return (
      <SectionPageView title={t('title')} description={t('description')}>
        {probe.error ? (
          <p className="text-sm text-destructive">{probe.error.message}</p>
        ) : (
          <SectionPageSkeleton rows={4} />
        )}
      </SectionPageView>
    );
  }

  const shownMonth = month ?? today;

  const mine = (
    <div className="space-y-6">
      <TodayCard data={data} onApplyLeave={() => setLeaveOpen(true)} />
      <LeaveBalanceCard balance={data.balance} />
      <MonthCalendar
        month={shownMonth}
        today={today}
        days={data.days}
        summary={data.summary}
        holidays={data.holidays}
        onMonthChange={setMonth}
      />
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t('myLeaves')}</h3>
        <LeaveList leaves={data.leaves} today={today} canManage={data.canEdit} emptyText={t('noLeaves')} />
      </section>
    </div>
  );

  return (
    <SectionPageView title={t('title')} description={t('description')} wide>
      {data.canManage ? (
        <Tabs defaultValue="mine" className="space-y-4">
          <TabsList>
            <TabsTrigger value="mine">{t('tabs.mine')}</TabsTrigger>
            <TabsTrigger value="team">{t('tabs.team')}</TabsTrigger>
          </TabsList>
          <TabsContent value="mine">{mine}</TabsContent>
          <TabsContent value="team">
            <TeamAttendance today={today} />
          </TabsContent>
        </Tabs>
      ) : (
        mine
      )}
      <LeaveDialog
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        today={today}
        holidays={data.holidays}
        balance={data.balance}
      />
    </SectionPageView>
  );
}
