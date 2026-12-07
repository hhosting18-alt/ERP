'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AccountConnectionRow from './AccountConnectionRow';
import {
  useDisconnectOutlook,
  useOutlookAccountQuery,
  useStartOutlookConnect,
  useSyncOutlookAccount,
} from '@/services/outlook.service';

// The connected Outlook calendar. Connecting sends the browser to Microsoft; the api's
// callback stores the connection and comes back here with an `outlook=` flag saying
// how it went. Once connected, issues assigned to this person with a due date appear
// in their calendar and changes flow back both ways.

export default function AccountOutlookConnection() {
  const t = useTranslations('account.accounts');
  const { data } = useOutlookAccountQuery();
  const start = useStartOutlookConnect();
  const sync = useSyncOutlookAccount();
  const disconnect = useDisconnectOutlook();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const flag = params.get('outlook');
  const announced = useRef<string | null>(null);

  // Report the outcome the callback sent us back with, once, then drop it from the
  // URL so a reload does not repeat it.
  useEffect(() => {
    if (!flag || announced.current === flag) return;
    announced.current = flag;
    if (flag === 'connected') toast.success(t('outlookConnected'));
    else if (flag === 'cancelled') toast.message(t('outlookCancelled'));
    else if (flag === 'expired') toast.error(t('outlookExpired'));
    else if (flag === 'unavailable') toast.error(t('outlookUnavailable'));
    else toast.error(t('outlookFailed'));
    router.replace(pathname);
  }, [flag, pathname, router, t]);

  async function onConnect() {
    try {
      const { url } = await start.mutateAsync();
      // Same tab: Microsoft sends the browser back to this page when it is done.
      window.location.href = url;
    } catch {
      // The failure already surfaced through the global mutation error toast.
    }
  }

  // Not configured by an administrator: Outlook is not offered on this instance.
  if (!data || !data.available) return null;

  const connection = data.connection;
  const description = connection
    ? connection.status === 'error'
      ? (connection.lastError ?? t('outlookSyncFailed'))
      : connection.lastSyncedAt
        ? t('outlookLastSynced', { when: new Date(connection.lastSyncedAt).toLocaleString() })
        : t('outlookWaitingFirstSync')
    : t('outlookDescription');

  return (
    <div>
      <AccountConnectionRow
        icon={<CalendarDays className="size-4" />}
        name="Outlook calendar"
        description={description}
        connectedTo={
          connection
            ? (connection.email ?? connection.displayName ?? t('outlookConnectedLabel'))
            : null
        }
        busy={start.isPending || disconnect.isPending}
        onConnect={() => void onConnect()}
        onDisconnect={() =>
          disconnect.mutate(undefined, { onSuccess: () => toast.success(t('outlookDisconnected')) })
        }
      />
      {connection && (
        <div className="-mt-2 flex items-center gap-3 pb-4 pl-11">
          <p
            className={
              connection.status === 'error'
                ? 'text-xs text-destructive'
                : 'text-xs text-muted-foreground'
            }
          >
            {description}
          </p>
          <Button
            variant="ghost"
            size="sm"
            disabled={sync.isPending}
            onClick={() =>
              sync.mutate(undefined, {
                onSuccess: (r) =>
                  toast.success(
                    t('outlookSynced', {
                      pushed: r.created + r.updated + r.removed,
                      pulled: r.pulled,
                    }),
                  ),
              })
            }
          >
            {sync.isPending ? t('outlookSyncing') : t('outlookSyncNow')}
          </Button>
        </div>
      )}
    </div>
  );
}
