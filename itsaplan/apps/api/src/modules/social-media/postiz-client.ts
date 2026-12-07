import type { SocialMediaConfig } from './config';

// The only place the ERP talks to Postiz. It calls the erp-bridge module added to
// Postiz (apps/backend/src/erp-bridge), which reconciles one organization to the state
// it is sent. A Postiz upgrade that moves that contract changes this file only.

export type PostizErrorCategory = 'unavailable' | 'timeout' | 'auth' | 'conflict' | 'contract';

export class PostizError extends Error {
  constructor(
    readonly category: PostizErrorCategory,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'PostizError';
  }
}

export interface PostizMember {
  // The OIDC subject Postiz stores as providerId: the ERP user id.
  subject: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'USER';
}

export interface OrganizationState {
  name: string;
  // false keeps the organization and its memberships but disables every membership.
  active: boolean;
  // true additionally soft-deletes the organization (Postiz deletedAt).
  archived: boolean;
  members: PostizMember[];
}

export interface OrganizationResult {
  organizationId: string;
  members: { subject: string; userId: string }[];
}

const TIMEOUT_MS = 15_000;

// Whether the Postiz backend answers at all. Its own nginx answers 502 when the
// backend behind it is down (after a reboot that left Temporal stopped, it never
// starts), and that page is what a user lands on if the ERP sends them there anyway.
// The launch asks this first, so the user gets a clear message instead. Any answer
// below 500 means the backend is up (its root may answer 404 or 401).
export async function postizReachable(config: SocialMediaConfig): Promise<boolean> {
  try {
    const res = await fetch(`${config.internalApiUrl}/`, {
      method: 'GET',
      signal: AbortSignal.timeout(4_000),
    });
    await res.body?.cancel().catch(() => undefined);
    return res.status < 500;
  } catch {
    return false;
  }
}

export async function applyOrganization(
  config: SocialMediaConfig,
  organizationId: string,
  state: OrganizationState,
): Promise<OrganizationResult> {
  let res: Response;
  try {
    res = await fetch(`${config.internalApiUrl}/erp-bridge/v1/organizations/${organizationId}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.bridgeToken}`,
      },
      body: JSON.stringify(state),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    throw new PostizError(
      timeout ? 'timeout' : 'unavailable',
      timeout ? 'Postiz did not answer in time' : 'Postiz is unreachable',
      true,
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new PostizError('auth', 'Postiz refused the bridge token', false);
  }
  if (res.status === 404) {
    throw new PostizError('contract', 'Postiz has no erp-bridge module (404)', false);
  }
  if (res.status === 409) {
    const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
    const detail = typeof body?.message === 'string' ? `: ${body.message.slice(0, 200)}` : '';
    throw new PostizError('conflict', `Postiz reported a conflict${detail}`, true);
  }
  if (!res.ok) {
    throw new PostizError(
      'unavailable',
      `Postiz answered ${res.status}`,
      res.status >= 500 || res.status === 429,
    );
  }
  const body = (await res.json().catch(() => null)) as OrganizationResult | null;
  if (
    !body ||
    body.organizationId !== organizationId ||
    !Array.isArray(body.members) ||
    !body.members.every((m) => typeof m?.subject === 'string' && typeof m?.userId === 'string')
  ) {
    throw new PostizError('contract', 'Postiz answered with an unexpected body', false);
  }
  return body;
}
