import { postInternal } from './internal-api';

// Asks the api to run one Outlook calendar sync pass. The api does the work (it holds
// the Graph client and the encryption key); this only keeps time, like the Telegram
// and notification jobs. A pass over many users can take a while, so the timeout is
// generous.
export async function syncOutlookCalendars(): Promise<void> {
  const res = await postInternal('/internal/outlook/sync', {}, 120_000);
  if (!res.ok) throw new Error(`api answered ${res.status}`);
  const summary = (await res.json().catch(() => null)) as {
    users: number;
    created: number;
    updated: number;
    removed: number;
    pulled: number;
    errors: number;
  } | null;
  if (summary && summary.created + summary.updated + summary.removed + summary.pulled > 0) {
    console.log(
      `[worker] outlook sync: ${summary.users} users, +${summary.created} ~${summary.updated} -${summary.removed} pulled ${summary.pulled}${summary.errors ? `, ${summary.errors} failed` : ''}`,
    );
  }
}
