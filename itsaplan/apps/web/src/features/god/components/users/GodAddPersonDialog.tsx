'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCreatePerson } from '../../services/godAccess.service';

// Creates an account for someone who has not signed up yet (admin-access.patch), so
// they can be given access straight away. Their password is shown once.
export default function GodAddPersonDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (userId: string) => void;
}) {
  const t = useTranslations('god.access');
  const create = useCreatePerson();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [done, setDone] = useState<{ userId: string; password: string } | null>(null);

  function close(next: boolean) {
    if (!next) {
      setName('');
      setEmail('');
      setPassword('');
      setDone(null);
    }
    onOpenChange(next);
  }

  async function submit() {
    try {
      const r = await create.mutateAsync({ name, email, password: password || undefined });
      setDone({ userId: r.userId, password: r.password ?? password });
      toast.success(t('personCreated'));
    } catch {
      // Shown by the global mutation error toast.
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('addPersonTitle')}</DialogTitle>
          <DialogDescription>{t('addPersonHint')}</DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="space-y-3">
            <p className="text-sm">{t('addPersonDone', { email })}</p>
            <p className="text-sm">
              {t('passwordShown')}{' '}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono">{done.password}</code>
            </p>
            <p className="text-xs text-muted-foreground">{t('addPersonSignIn')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="ap-name">{t('name')}</Label>
              <Input id="ap-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-email">{t('email')}</Label>
              <Input
                id="ap-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-pw">{t('passwordOptional')}</Label>
              <Input
                id="ap-pw"
                type="text"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('passwordPlaceholder')}
              />
            </div>
          </div>
        )}
        <DialogFooter>
          {done ? (
            <Button
              onClick={() => {
                const id = done.userId;
                close(false);
                onCreated(id);
              }}
            >
              {t('giveAccess')}
            </Button>
          ) : (
            <Button
              onClick={() => void submit()}
              disabled={
                create.isPending || !email.trim() || (password.length > 0 && password.length < 8)
              }
            >
              {t('create')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
