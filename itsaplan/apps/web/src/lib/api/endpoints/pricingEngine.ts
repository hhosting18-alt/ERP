import { request } from '@/lib/api/core/client';

// Pricing engine (Zescorp). Served by apps/api/src/modules/pricing-engine. Every
// route is reached through a workspace of a pricing team (Agency).

export interface StoredDocument {
  data: Record<string, unknown>;
  version: number;
}

export interface PricingSession {
  html: string;
  workspace: { key: string; name: string; teamName: string };
  card: { id: number; identifier: string; title: string } | null;
  setup: StoredDocument | null;
  quote: StoredDocument | null;
  targets: { key: string; name: string }[];
  canAddTasks: boolean;
  // Only the admin and the people given the Studio switch (admin-access.patch).
  canEditSetup: boolean;
  ai: boolean;
}

export interface PricingTask {
  title: string;
  description?: string;
}

export interface CreateFromQuoteInput {
  issueId?: number;
  targetProjectKey?: string;
  title?: string;
  description?: string;
  quote?: Record<string, unknown>;
  tasks: PricingTask[];
}

export interface CreatedFromQuote {
  issueId: number;
  workspaceKey: string;
  sequenceNumber: number;
  created: number;
  skipped: number;
  failed: string[];
}

const base = (projectKey: string) => `/pricing-engine/projects/${encodeURIComponent(projectKey)}`;

export const getPricingAccess = (projectKey: string) =>
  request<{ allowed: boolean }>(`${base(projectKey)}/access`);

export const getPricingSession = (projectKey: string, issueId?: number) =>
  request<PricingSession>(
    `${base(projectKey)}/session${issueId != null ? `?issueId=${issueId}` : ''}`,
  );

export const savePricingSetup = (
  projectKey: string,
  data: Record<string, unknown>,
  version: number | null,
) =>
  request<{ version: number }>(`${base(projectKey)}/setup`, {
    method: 'PUT',
    body: JSON.stringify({ data, version }),
  });

export const savePricingQuote = (
  projectKey: string,
  issueId: number | null,
  data: Record<string, unknown>,
  version: number | null,
) =>
  request<{ version: number }>(`${base(projectKey)}/quote`, {
    method: 'PUT',
    body: JSON.stringify({ issueId, data, version }),
  });

export const createFromQuote = (projectKey: string, input: CreateFromQuoteInput) =>
  request<CreatedFromQuote>(`${base(projectKey)}/create`, {
    method: 'POST',
    body: JSON.stringify(input),
  });

export const askPricingAi = (projectKey: string, prompt: string) =>
  request<{ json: unknown }>(`${base(projectKey)}/ai`, {
    method: 'POST',
    body: JSON.stringify({ prompt }),
  });
