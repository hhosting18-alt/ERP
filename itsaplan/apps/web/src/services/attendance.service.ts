import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addHoliday,
  applyLeave,
  cancelLeave,
  checkIn,
  checkOut,
  getMyAttendance,
  getOverview,
  getPersonDetail,
  removeHoliday,
  setDay,
  setLeaveBalance,
  type LeaveType,
  type OverviewFilters,
  type SetDayInput,
} from '@/lib/api/endpoints/attendance';

// Attendance (Zescorp). Every write refreshes everything under this key: your own
// calendar, the overview and any open person panel all read the same register.
const KEY = ['attendance'] as const;

export function useMyAttendanceQuery(from: string, to: string) {
  return useQuery({
    queryKey: [...KEY, 'me', from, to],
    queryFn: () => getMyAttendance(from, to),
    placeholderData: keepPreviousData,
  });
}

export function useAttendanceOverviewQuery(filters: OverviewFilters, enabled: boolean) {
  return useQuery({
    queryKey: [...KEY, 'overview', filters],
    queryFn: () => getOverview(filters),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function usePersonDetailQuery(userId: string | null, from: string, to: string) {
  return useQuery({
    queryKey: [...KEY, 'person', userId, from, to],
    queryFn: () => getPersonDetail(userId!, from, to),
    enabled: userId != null,
  });
}

function useAttendanceMutation<TVars, TData>(fn: (vars: TVars) => Promise<TData>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });
}

export const useCheckIn = () => useAttendanceMutation((note?: string) => checkIn(note));
export const useCheckOut = () => useAttendanceMutation((_: void) => checkOut());
export const useApplyLeave = () =>
  useAttendanceMutation(
    (input: { startDate: string; endDate: string; leaveType: LeaveType; reason?: string }) =>
      applyLeave(input),
  );
export const useCancelLeave = () => useAttendanceMutation((leaveId: number) => cancelLeave(leaveId));
export const useSetDay = () =>
  useAttendanceMutation((input: SetDayInput) => setDay(input));
export const useAddHoliday = () =>
  useAttendanceMutation((input: { day: string; name: string }) => addHoliday(input.day, input.name));
export const useRemoveHoliday = () => useAttendanceMutation((day: string) => removeHoliday(day));
export const useSetLeaveBalance = () =>
  useAttendanceMutation(
    (input: { userId: string; year?: number; available?: number; adjustment?: number; note?: string }) => {
      const { userId, ...body } = input;
      return setLeaveBalance(userId, body);
    },
  );
