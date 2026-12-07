'use client';

import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSetInstanceUserRole } from '../../services/god.service';

// Zescorp: the instance role of one account, User or HR. HR gets a read-only All
// teams view on the Simple Dashboard and nothing else. Not shown for the instance
// owner or an agent's bot user; the API refuses both as well.
export default function GodUserRoleSelect({ userId, role }: { userId: string; role: string }) {
  const t = useTranslations('god.userPanel');
  const setRole = useSetInstanceUserRole();
  const value = role === 'hr' ? 'hr' : 'user';

  async function change(next: string) {
    if (next === value || (next !== 'hr' && next !== 'user')) return;
    try {
      await setRole.mutateAsync({ userId, role: next });
      toast.success(t('roleSaved'));
    } catch {
      // The failure already surfaced through the global mutation error toast.
    }
  }

  return (
    <div className="space-y-1.5">
      <Select value={value} onValueChange={(v) => void change(v)} disabled={setRole.isPending}>
        <SelectTrigger size="sm" className="h-8 w-40 text-sm" aria-label={t('instanceRole')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="user">{t('user')}</SelectItem>
          <SelectItem value="hr">{t('hr')}</SelectItem>
        </SelectContent>
      </Select>
      <p className="max-w-[44ch] text-xs text-muted-foreground">{t('instanceRoleHint')}</p>
    </div>
  );
}
