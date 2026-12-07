import { request } from '@/lib/api/core/client';

// Outlook calendar integration.
//
// These types and calls lived in lib/api.ts before v1.0.0 split that file into
// lib/api/core and lib/api/endpoints. Same routes, same shapes — only the module
// they are declared in changed.

// The Microsoft Entra app registration the Outlook calendar sync signs users in
// through. The secret is write-only; `redirectUri` is what to register on the app.
export interface InstanceOutlookSettings {
  enabled: boolean;
  tenantId: string;
  clientId: string;
  hasClientSecret: boolean;
  redirectUri: string;
}

export interface InstanceOutlookSettingsPatch {
  enabled?: boolean;
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
}

// The session user's Outlook calendar connection. `available` is false when no
// administrator has configured the integration, which is when Outlook is not offered
// at all; `connection` is null while the user has not connected a mailbox.
export interface OutlookAccount {
  available: boolean;
  connection: {
    email: string | null;
    displayName: string | null;
    connectedAt: string;
    lastSyncedAt: string | null;
    status: 'ok' | 'error';
    lastError: string | null;
  } | null;
}

// The Microsoft sign-in URL that completes an Outlook connection.
export interface OutlookConnectStart {
  url: string;
  expiresAt: string;
}

export interface OutlookSyncResult {
  created: number;
  updated: number;
  removed: number;
  pulled: number;
}

// The session user's own Outlook connection.
export const getOutlookAccount = () => request<OutlookAccount>('/outlook/account');

export const startOutlookConnect = () =>
  request<OutlookConnectStart>('/outlook/account/connect', { method: 'POST' });

export const syncOutlookAccount = () =>
  request<OutlookSyncResult>('/outlook/account/sync', { method: 'POST' });

export const disconnectOutlookAccount = () => request<void>('/outlook/account', { method: 'DELETE' });

// The instance-wide Entra app registration, read and written in god mode.
export const getInstanceOutlookSettings = () =>
  request<InstanceOutlookSettings>('/god/outlook-settings');

export const updateInstanceOutlookSettings = (patch: InstanceOutlookSettingsPatch) =>
  request<InstanceOutlookSettings>('/god/outlook-settings', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
