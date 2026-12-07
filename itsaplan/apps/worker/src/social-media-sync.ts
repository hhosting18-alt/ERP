import { postInternal } from './internal-api';

// Asks the api to push the projects whose Postiz state is due. The api holds the
// Postiz client and the bridge token; this only keeps time, like the Outlook sync.
export async function syncSocialMedia(reconcileAll: boolean): Promise<void> {
  const res = await postInternal('/internal/social-media/sync', { reconcileAll }, 120_000);
  if (!res.ok) throw new Error(`api answered ${res.status}`);
  const summary = (await res.json().catch(() => null)) as { synced: number; failed: number } | null;
  if (summary && summary.synced + summary.failed > 0) {
    console.log(`[worker] social media sync: ${summary.synced} synced, ${summary.failed} failed`);
  }
}
