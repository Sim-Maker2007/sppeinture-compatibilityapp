'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Alert, apiFetch, Spinner } from '../ui';

interface QueueItem {
  id: string;
  name: string;
  url: string;
}

/**
 * Downloads the datasheet behind each product's link, one by one, so its text
 * is searchable (Ask page, AI explanations). Optionally lets the AI fill the
 * product fields that are still empty.
 */
export function DatasheetFetcher({ aiEnabled }: { aiEnabled: boolean }) {
  const router = useRouter();
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [aiFill, setAiFill] = useState(false);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [filledCount, setFilledCount] = useState(0);
  const [failures, setFailures] = useState<{ name: string; url: string; error: string }[]>([]);
  const [lastRun, setLastRun] = useState<{ total: number; ok: number; filled: number } | null>(null);
  const stop = useRef(false);

  async function load() {
    setQueue(await apiFetch<QueueItem[]>('/api/products/datasheet-queue'));
  }
  useEffect(() => {
    load().catch(() => setQueue([]));
  }, []);

  async function run() {
    if (!queue?.length) return;
    stop.current = false;
    setRunning(true);
    setDone(0);
    setFilledCount(0);
    setFailures([]);
    let next = 0;
    let ok = 0;
    let filled = 0;
    const worker = async () => {
      while (!stop.current && next < queue.length) {
        const item = queue[next++];
        try {
          const r = await apiFetch<{ filled: string[]; aiError: string | null }>(`/api/products/${item.id}/datasheet`, {
            method: 'POST',
            json: { aiFill },
          });
          ok++;
          if (r.filled.length) {
            filled++;
            setFilledCount((n) => n + 1);
          }
          if (r.aiError) setFailures((f) => [...f, { name: item.name, url: item.url, error: `AI: ${r.aiError}` }]);
        } catch (e) {
          setFailures((f) => [...f, { name: item.name, url: item.url, error: e instanceof Error ? e.message : String(e) }]);
        }
        setDone((d) => d + 1);
      }
    };
    await Promise.all([worker(), worker()]);
    setLastRun({ total: next, ok, filled });
    setRunning(false);
    await load();
    router.refresh();
  }

  if (queue === null) return <div className="text-sm text-slate-400">Checking datasheet links…</div>;
  const total = queue.length;

  return (
    <div className="space-y-3">
      {queue.length === 0 && !running ? (
        <p className="text-sm text-slate-500">
          {lastRun ? 'Nothing left to download.' : 'Every product with a datasheet link has its datasheet stored.'}
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            <b>{queue.length}</b> product{queue.length === 1 ? ' has' : 's have'} a datasheet link that hasn&apos;t been downloaded yet. Downloading
            stores the text so the <b>Ask</b> page and the AI explanations can quote it.
          </p>
          <label className={`flex items-center gap-2 text-sm ${aiEnabled ? 'text-slate-700' : 'text-slate-400'}`}>
            <input type="checkbox" disabled={!aiEnabled || running} checked={aiFill} onChange={(e) => setAiFill(e.target.checked)} />
            Also let the AI fill fields that are still empty (never overwrites; uses OpenRouter credits)
          </label>
          <div className="flex items-center gap-3">
            {running ? (
              <button type="button" className="btn" onClick={() => (stop.current = true)}>
                Stop
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={run}>
                Download {queue.length} datasheet{queue.length === 1 ? '' : 's'}
              </button>
            )}
            {(running || done > 0) && (
              <div className="flex flex-1 items-center gap-2 text-xs text-slate-500">
                {running && <Spinner />}
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-brand-500 transition-all" style={{ width: `${(done / Math.max(1, total)) * 100}%` }} />
                </div>
                {done}/{total}
                {aiFill && ` · ${filledCount} completed by AI`}
              </div>
            )}
          </div>
        </>
      )}
      {lastRun && !running && (
        <Alert tone="info">
          Downloaded {lastRun.ok} of {lastRun.total} datasheet{lastRun.total === 1 ? '' : 's'}
          {aiFill && `; the AI completed missing fields on ${lastRun.filled}`}. Datasheet text is now searchable on the Ask page.
          {aiFill && ' Check AI-completed products before activating them.'}
        </Alert>
      )}
      {failures.length > 0 && (
        <Alert>
          <div className="mb-1 font-semibold">
            {failures.length} could not be read (the site may block downloads, or the link isn&apos;t a datasheet). Upload those PDFs on
            the product page instead.
          </div>
          <ul className="max-h-48 space-y-0.5 overflow-auto text-xs">
            {failures.map((f, i) => (
              <li key={i}>
                <a className="underline" href={f.url} target="_blank" rel="noreferrer">
                  {f.name}
                </a>
                : {f.error}
              </li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  );
}
