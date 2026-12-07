'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { listHolidays } from '@/lib/api/endpoints/attendance';
import { useAddHoliday, useRemoveHoliday } from '@/services/attendance.service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDay } from '../dates';

// Company holidays for one year, on top of Sundays. Instance-wide, so only the admin
// and HR add or remove them; owners see the list.
export default function HolidaysPanel({ today, canEdit }: { today: string; canEdit: boolean }) {
  const t = useTranslations('attendance.holidays');
  const format = useFormatter();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const list = useQuery({
    queryKey: ['attendance', 'holidays', year],
    queryFn: () => listHolidays(`${year}-01-01`, `${year}-12-31`),
  });
  const add = useAddHoliday();
  const remove = useRemoveHoliday();
  const [day, setDay] = useState('');
  const [name, setName] = useState('');

  async function submit() {
    if (!day || !name.trim()) return;
    try {
      await add.mutateAsync({ day, name: name.trim() });
      setDay('');
      setName('');
      toast.success(t('added'));
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" className="h-7" onClick={() => setYear(year - 1)}>
          {year - 1}
        </Button>
        <span className="text-sm font-semibold">{year}</span>
        <Button variant="outline" size="sm" className="h-7" onClick={() => setYear(year + 1)}>
          {year + 1}
        </Button>
        <span className="text-xs text-muted-foreground">{t('sundays')}</span>
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          <Input type="date" className="w-40" value={day} onChange={(e) => setDay(e.target.value)} aria-label={t('date')} />
          <Input
            className="min-w-48 flex-1"
            placeholder={t('namePlaceholder')}
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void submit()}
          />
          <Button disabled={!day || !name.trim() || add.isPending} onClick={() => void submit()}>
            {t('add')}
          </Button>
        </div>
      )}

      {list.data && list.data.length === 0 ? (
        <p className="rounded-lg bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {(list.data ?? []).map((h) => (
            <li key={h.day} className="flex items-center gap-3 px-4 py-2 text-sm">
              <span className="w-40 shrink-0">
                {formatDay(format, h.day, { weekday: 'short', day: 'numeric', month: 'short' })}
              </span>
              <span className="flex-1">{h.name}</span>
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label={t('remove', { name: h.name })}
                  disabled={remove.isPending}
                  onClick={() => void remove.mutateAsync(h.day).then(() => toast.success(t('removed')))}
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
