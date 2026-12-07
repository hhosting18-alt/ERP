'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  disconnectOutlookAccount,
  getOutlookAccount,
  startOutlookConnect,
  syncOutlookAccount,
} from '@/lib/api/endpoints/outlook';
import { qk } from '@/services/queryKeys';

// The session user's Outlook calendar connection. The api's OAuth callback writes
// the connection out of band and sends the browser back to the accounts page, which
// re-reads it from here.

export function useOutlookAccountQuery() {
  return useQuery({
    queryKey: qk.outlookAccount,
    queryFn: () => getOutlookAccount(),
  });
}

// Starts a connection: the api mints a one-time state and returns the Microsoft
// sign-in URL that completes it.
export function useStartOutlookConnect() {
  return useMutation({ mutationFn: () => startOutlookConnect() });
}

export function useSyncOutlookAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => syncOutlookAccount(),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.outlookAccount }),
  });
}

export function useDisconnectOutlook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => disconnectOutlookAccount(),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.outlookAccount }),
  });
}
