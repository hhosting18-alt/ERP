'use client';

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { qk } from '@/services/queryKeys';
import {
  addToAllProjects,
  copyAccess,
  createPerson,
  getAccess,
  getPricingAccess,
  getTimesheetViewing,
  setFeatures,
  setPricingAccess,
  setTimesheetViewing,
  setPersonalPermissions,
  setProjectAccess,
  setUserPassword,
  type AccessLevel,
  type AccessOverview,
  type PricingAccessList,
} from '@/lib/api/endpoints/godAccess';
import type { Permissions } from '@/lib/api/endpoints/roles';

// Admin access (Zescorp, admin-access.patch).
export const accessKey = (userId: string) => ['godAccess', userId] as const;

// A change to someone's access also changes what the user directory and the other
// god-mode lists show about them.
function refresh(qc: QueryClient, userId: string, data?: AccessOverview) {
  if (data) qc.setQueryData(accessKey(userId), data);
  else void qc.invalidateQueries({ queryKey: accessKey(userId) });
  void qc.invalidateQueries({ queryKey: qk.instanceUser(userId) });
  void qc.invalidateQueries({ queryKey: qk.anyInstanceUsers });
  void qc.invalidateQueries({ queryKey: pricingAccessKey });
}

export function useAccessQuery(userId: string) {
  return useQuery({ queryKey: accessKey(userId), queryFn: () => getAccess(userId) });
}

export function useSetProjectAccess(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { projectId: number; access: AccessLevel; roleId?: number | null }) =>
      setProjectAccess(userId, v.projectId, v.access, v.roleId),
    onSuccess: (data) => refresh(qc, userId, data),
  });
}

export function useSetPersonalPermissions(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { projectId: number; permissions: Permissions }) =>
      setPersonalPermissions(userId, v.projectId, v.permissions),
    onSuccess: (data) => refresh(qc, userId, data),
  });
}

export function useSetFeatures(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (features: Partial<AccessOverview['features']>) => setFeatures(userId, features),
    onSuccess: (data) => refresh(qc, userId, data),
  });
}

export function useCopyAccess(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { fromUserId: string; mode: 'add' | 'replace' }) =>
      copyAccess(userId, v.fromUserId, v.mode),
    onSuccess: () => refresh(qc, userId),
  });
}

export function useAddToAllProjects(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (access: 'owner' | 'member') => addToAllProjects(userId, access),
    onSuccess: () => refresh(qc, userId),
  });
}

export function useSetUserPassword(userId: string) {
  return useMutation({ mutationFn: (password?: string) => setUserPassword(userId, password) });
}

export function useCreatePerson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createPerson,
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.anyInstanceUsers }),
  });
}

const timesheetViewingKey = (userId: string) => ['godTimesheetViewing', userId] as const;

export function useTimesheetViewingQuery(userId: string) {
  return useQuery({
    queryKey: timesheetViewingKey(userId),
    queryFn: () => getTimesheetViewing(userId),
  });
}

export function useSetTimesheetViewing(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (subjectUserIds: string[]) => setTimesheetViewing(userId, subjectUserIds),
    onSuccess: (data) => {
      qc.setQueryData(timesheetViewingKey(userId), data);
      void qc.invalidateQueries({ queryKey: ['timesheet'] });
    },
  });
}

// The god-mode Pricing engine page (pricing-access.patch).
const pricingAccessKey = ['godPricingAccess'] as const;

export function useGodPricingAccessQuery() {
  return useQuery({ queryKey: pricingAccessKey, queryFn: getPricingAccess });
}

export function useSetPricingAccess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { userId: string; engine?: boolean; studio?: boolean }) =>
      setPricingAccess(v.userId, { engine: v.engine, studio: v.studio }),
    onSuccess: (person) => {
      qc.setQueryData<PricingAccessList>(pricingAccessKey, (old) =>
        old
          ? { ...old, people: old.people.map((p) => (p.userId === person.userId ? person : p)) }
          : old,
      );
      void qc.invalidateQueries({ queryKey: accessKey(person.userId) });
      void qc.invalidateQueries({ queryKey: ['pricing-engine'] });
    },
  });
}
