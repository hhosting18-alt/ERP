'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Team } from '@/lib/api/endpoints/teams';
import { cn } from '@/lib/utils';
import { teamPath } from '@/utils/paths';
import ListSkeleton from '@/components/common/skeleton/ListSkeleton';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useSession } from '@/lib/auth-client';

// The teams the account belongs to, as the page's leftmost rail. Each one is a route
// of its own, opening on the team's own section.
export default function TeamsRail({
  teams,
  isPending,
  activeId,
  onCreate,
}: {
  teams: Team[];
  isPending: boolean;
  activeId: number | null;
  onCreate: () => void;
}) {
  const t = useTranslations('teams.manage');
  const tAccess = useTranslations('god.access');
  // Zescorp (admin-access.patch): the instance admin manages anyone's access from
  // god mode, without invites. Read after mount so the first render matches the server.
  const { data: session } = useSession();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const isAdmin = mounted && session?.user.role === 'god';

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 px-2">
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t('teams')}
        </h2>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="ms-auto size-7 text-muted-foreground hover:text-foreground"
              aria-label={t('newTeam')}
              onClick={onCreate}
            >
              <Plus className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('newTeam')}</TooltipContent>
        </Tooltip>
      </div>

      {isPending ? (
        <ListSkeleton rows={3} rowClassName="h-8" />
      ) : teams.length === 0 ? (
        <p className="px-2 text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="space-y-0.5">
          {teams.map((team) => {
            const active = team.id === activeId;
            return (
              <li key={team.id}>
                <Link
                  href={teamPath(team.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-8 w-full items-center gap-2 rounded-md px-2 text-start text-sm transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                    active
                      ? 'bg-secondary font-medium text-secondary-foreground'
                      : 'text-foreground/85 hover:bg-accent/60 hover:text-foreground',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{team.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {t(`roles.${team.role}`)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {isAdmin && (
        <Link
          href="/god/users"
          className="mt-3 flex items-start gap-2 rounded-md bg-muted/50 px-2 py-2 text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          <span>{tAccess('teamsLink')}</span>
        </Link>
      )}
    </div>
  );
}
