'use client';

import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ApiError } from '@/lib/api/core/client';
import {
  askPricingAi,
  createFromQuote,
  getPricingSession,
  savePricingQuote,
  savePricingSetup,
  type PricingSession,
  type PricingTask,
} from '@/lib/api/endpoints/pricingEngine';
import { qk } from '@/services/queryKeys';
import { issuePath } from '@/utils/paths';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Card = NonNullable<PricingSession['card']>;

// The Do It Silly Pricing engine (Zescorp, pricing-engine.patch), in a popup. The
// engine page comes from the api and runs in a sandboxed iframe with no access to
// this page or its cookies; it reads and saves through messages, and this component
// makes the api calls. With issueId it shows that card's quote, without it the
// viewer's own draft for the team. Making the proposal from a draft creates the
// Project card in Pitch, and the engine carries on as that card's quote.
export default function PricingEngineDialog({
  projectKey,
  issueId,
  open,
  onOpenChange,
}: {
  projectKey: string;
  issueId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('dashboards.pricing');
  // Loaded once per opening, so the engine always starts from the latest save and a
  // refetch can never replace it while someone is typing.
  const [data, setData] = useState<PricingSession | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ state: 'idle' });
  const retryRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setData(null);
    setCard(null);
    setError(null);
    setStatus({ state: 'idle' });
    getPricingSession(projectKey, issueId).then(
      (s) => {
        if (!live) return;
        setData(s);
        setCard(s.card);
      },
      (err: unknown) => live && setError(err instanceof Error ? err.message : t('loadFailed')),
    );
    return () => {
      live = false;
    };
  }, [open, projectKey, issueId, t]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:max-w-none">
        <DialogHeader className="flex-row items-center gap-4 border-b px-4 py-2 pr-12 text-left">
          <DialogTitle className="truncate text-sm">
            {card
              ? t('titleCard', { identifier: card.identifier, title: card.title })
              : data
                ? t('titleDraft', { workspace: data.workspace.name })
                : t('title')}
          </DialogTitle>
          <DialogDescription className="sr-only">{t('title')}</DialogDescription>
          {data && (
            <div className="ml-auto shrink-0 text-xs">
              <SaveStatus status={status} onRetry={() => retryRef.current?.()} />
            </div>
          )}
        </DialogHeader>
        {error ? (
          <p className="p-6 text-sm text-muted-foreground">{error}</p>
        ) : !data ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-96 w-full" />
          </div>
        ) : (
          <EngineFrame
            projectKey={projectKey}
            session={data}
            onCard={setCard}
            setStatus={setStatus}
            retryRef={retryRef}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

type Part = 'setup' | 'quote';
type Doc = Record<string, unknown>;

interface CreateRequest {
  title: string;
  description: string;
  tasks: PricingTask[];
  quote: Doc;
}

type Status =
  | { state: 'idle' }
  | { state: 'saving' }
  | { state: 'saved' }
  | { state: 'error'; message: string }
  | { state: 'conflict'; message: string };

function EngineFrame({
  projectKey,
  session,
  onCard,
  setStatus,
  retryRef,
}: {
  projectKey: string;
  session: PricingSession;
  onCard: (card: Card) => void;
  setStatus: (status: Status) => void;
  retryRef: MutableRefObject<(() => void) | null>;
}) {
  const t = useTranslations('dashboards.pricing');
  const qc = useQueryClient();
  const router = useRouter();
  const frameRef = useRef<HTMLIFrameElement>(null);
  // The card the quote belongs to, and the workspace it lives in. A draft gets both
  // when making the proposal creates its card, which may be in another workspace of
  // the team.
  const cardRef = useRef<Card | null>(session.card);
  const quoteKey = useRef(projectKey);

  // The engine posts its whole state after every change. A part is sent to the api
  // only when it differs from what was last saved (or loaded), with the version it
  // was made from; the api refuses a save from an older version.
  const versions = useRef<Record<Part, number | null>>({
    setup: session.setup?.version ?? null,
    quote: session.quote?.version ?? null,
  });
  const saved = useRef<Record<Part, string | null>>({ setup: null, quote: null });
  const pending = useRef<Partial<Record<Part, Doc>>>({});
  // The studio setup is saved only by those allowed to change it (admin-access.patch).
  const stopped = useRef<Record<Part, boolean>>({ setup: !session.canEditSetup, quote: false });
  const busy = useRef(false);
  const creating = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function post(msg: Record<string, unknown>) {
    frameRef.current?.contentWindow?.postMessage({ src: 'erp', ...msg }, '*');
  }

  async function flush() {
    clearTimeout(timer.current);
    if (busy.current) return;
    busy.current = true;
    try {
      for (;;) {
        const part = (['setup', 'quote'] as const).find(
          (p) => pending.current[p] && !stopped.current[p],
        );
        if (!part) break;
        const data = pending.current[part]!;
        delete pending.current[part];
        const json = JSON.stringify(data);
        if (json === saved.current[part]) continue;
        setStatus({ state: 'saving' });
        try {
          const res =
            part === 'setup'
              ? await savePricingSetup(projectKey, data, versions.current.setup)
              : await savePricingQuote(
                  quoteKey.current,
                  cardRef.current?.id ?? null,
                  data,
                  versions.current.quote,
                );
          versions.current[part] = res.version;
          saved.current[part] = json;
          setStatus({ state: 'saved' });
        } catch (err) {
          const message = err instanceof Error ? err.message : t('saveFailed');
          if (err instanceof ApiError && err.code === 'version_conflict') {
            stopped.current[part] = true;
            setStatus({ state: 'conflict', message });
          } else {
            pending.current[part] ??= data;
            setStatus({ state: 'error', message });
            break;
          }
        }
      }
    } finally {
      busy.current = false;
    }
  }

  // Making the proposal. From a card: adds any new lines as subtasks. From a draft:
  // creates the Project card in Pitch in this workspace (or the first one of the team
  // where the viewer may create it), moves the draft onto it, and from then on the
  // engine saves to that card.
  async function create(req: CreateRequest) {
    if (creating.current) return;
    creating.current = true;
    const card = cardRef.current;
    let target = '';
    if (!card) {
      const own = session.targets.find((w) => w.key === session.workspace.key);
      target = own?.key ?? session.targets[0]?.key ?? '';
      if (!target) {
        creating.current = false;
        post({ type: 'createFailed', text: t('noTarget') });
        return;
      }
      // The draft becomes the new card's quote in the same call, so it is not saved
      // again as a draft.
      stopped.current.quote = true;
      delete pending.current.quote;
    }
    await flush();
    try {
      const res = await createFromQuote(
        card ? quoteKey.current : projectKey,
        card
          ? { issueId: card.id, tasks: req.tasks }
          : {
              targetProjectKey: target,
              title: req.title,
              description: req.description,
              quote: req.quote,
              tasks: req.tasks,
            },
      );
      void qc.invalidateQueries({ queryKey: qk.simpleDashboard });
      void qc.invalidateQueries({ queryKey: qk.project(res.workspaceKey) });
      if (res.failed.length)
        toast.warning(t('failed', { count: res.failed.length, list: res.failed.join('; ') }));
      if (card) {
        post({ type: 'created', text: t('added', { count: res.created, skipped: res.skipped }) });
        return;
      }
      const identifier = `${res.workspaceKey}-${res.sequenceNumber}`;
      const next: Card = { id: res.issueId, identifier, title: req.title };
      // The api stored the draft as the card's quote at version 1. Anything typed
      // meanwhile is still pending and now saves to the card.
      cardRef.current = next;
      quoteKey.current = res.workspaceKey;
      versions.current.quote = 1;
      saved.current.quote = JSON.stringify(req.quote);
      stopped.current.quote = false;
      onCard(next);
      const text = t('pitched', { identifier, count: res.created });
      post({ type: 'created', card: next, text });
      toast.success(text, {
        action: {
          label: t('open'),
          onClick: () => router.push(issuePath(res.workspaceKey, res.sequenceNumber)),
        },
      });
      void flushRef.current();
    } catch (err) {
      if (!card) {
        stopped.current.quote = false;
        pending.current.quote ??= req.quote;
      }
      const text = err instanceof Error ? err.message : t('createFailed');
      post({ type: 'createFailed', text });
      toast.error(text);
    } finally {
      creating.current = false;
    }
  }

  // Whatever is still waiting is saved when the popup closes.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const createRef = useRef(create);
  createRef.current = create;
  retryRef.current = () => void flushRef.current();
  useEffect(() => () => void flushRef.current(), []);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const m = e.data as Record<string, unknown> | null;
      if (!m || m.src !== 'pricing-engine') return;
      switch (m.type) {
        case 'hello':
          post({
            type: 'init',
            setup: session.setup?.data ?? null,
            quote: session.quote?.data ?? null,
            ctx: {
              card: cardRef.current,
              canCreate: cardRef.current ? session.canAddTasks : session.targets.length > 0,
              ai: session.ai,
              canEditSetup: session.canEditSetup,
            },
          });
          break;
        case 'ready':
          saved.current = { setup: JSON.stringify(m.setup), quote: JSON.stringify(m.quote) };
          break;
        case 'save':
          pending.current.setup = m.setup as Doc;
          pending.current.quote = m.quote as Doc;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void flushRef.current(), 800);
          break;
        case 'rpc': {
          const id = m.id;
          const args = (m.args ?? {}) as { prompt?: unknown };
          if (m.op !== 'ai') return post({ type: 'rpc', id, error: 'Unknown request' });
          askPricingAi(projectKey, String(args.prompt ?? '')).then(
            (r) => post({ type: 'rpc', id, result: r.json }),
            (err: unknown) =>
              post({
                type: 'rpc',
                id,
                error: err instanceof Error ? err.message : 'failed',
                code: err instanceof ApiError ? err.code : undefined,
              }),
          );
          break;
        }
        case 'create':
          void createRef.current({
            title: String(m.title ?? '').trim(),
            description: String(m.description ?? ''),
            tasks: (m.tasks as PricingTask[]) ?? [],
            quote: (m.quote ?? {}) as Doc,
          });
          break;
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [projectKey, session]);

  return (
    <iframe
      ref={frameRef}
      title={t('title')}
      srcDoc={session.html}
      sandbox="allow-scripts allow-modals allow-downloads"
      allow="clipboard-write"
      className="min-h-0 w-full flex-1 border-0 bg-white"
    />
  );
}

function SaveStatus({ status, onRetry }: { status: Status; onRetry: () => void }) {
  const t = useTranslations('dashboards.pricing');
  if (status.state === 'idle')
    return <span className="text-muted-foreground">{t('autosave')}</span>;
  if (status.state === 'saving')
    return <span className="text-muted-foreground">{t('saving')}</span>;
  if (status.state === 'saved') return <span className="text-muted-foreground">{t('saved')}</span>;
  return (
    <span className="flex items-center gap-2 text-destructive">
      {t('notSaved', { message: status.message })}
      {status.state === 'error' && (
        <Button size="sm" variant="outline" className="h-6" onClick={onRetry}>
          {t('retry')}
        </Button>
      )}
    </span>
  );
}
