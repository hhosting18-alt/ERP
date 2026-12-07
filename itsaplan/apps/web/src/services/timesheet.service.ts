'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getMyTimesheet,
  getPersonTimesheet,
  getTeamTimesheet,
  saveMyTimesheet,
  type TimesheetEntryInput,
} from '@/lib/api/endpoints/timesheet';

// Timesheets (Zescorp, timesheet.patch).
const keys = {
  me: (day: string | undefined) => ['timesheet', 'me', day ?? 'now'] as const,
  team: (day: string | undefined) => ['timesheet', 'team', day ?? 'now'] as const,
  person: (userId: string, day: string | undefined) =>
    ['timesheet', 'person', userId, day ?? 'now'] as const,
};

export function useMyTimesheetQuery(day: string | undefined, enabled = true) {
  return useQuery({
    queryKey: keys.me(day),
    queryFn: () => getMyTimesheet(day),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useSaveMyTimesheet(day: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (entries: TimesheetEntryInput[]) => saveMyTimesheet(entries),
    onSuccess: (data) => {
      qc.setQueryData(keys.me(day), data);
      void qc.invalidateQueries({ queryKey: ['timesheet', 'team'] });
    },
  });
}

export function useTeamTimesheetQuery(day: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: keys.team(day),
    queryFn: () => getTeamTimesheet(day),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function usePersonTimesheetQuery(userId: string | null, day: string | undefined) {
  return useQuery({
    queryKey: keys.person(userId ?? '', day),
    queryFn: () => getPersonTimesheet(userId!, day),
    enabled: !!userId,
    placeholderData: keepPreviousData,
  });
}
