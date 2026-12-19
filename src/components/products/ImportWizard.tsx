'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { COLUMNS } from '@/lib/import/products-csv';
import { Alert, apiFetch, Badge, Spinner } from '../ui';
import { DatasheetFetcher } from './DatasheetFetcher';
import { PackageImport } from './PackageImport';

interface PreviewRow {
  line: number;
  brand: string;
  name: string;
  action: 'create' | 'update' | 'skip';
  targetName: string | null;
  changes: string[];
  needsReview: string[];
  errors: string[];
  warnings: string[];
  interpreted: string[];
}

interface Counts {
  create: number;
  update: number;
  unchanged: number;
  skip: number;
  review: number;
}

interface Preview {
  counts: Counts;
  columns: { header: string; key: string | null }[];
  ignoredColumns: string[];
  rows: PreviewRow[];
}

interface Summary {
  created: number;
  updated: number;
  unchanged: number;
  inactive: number;
  skipped: number;
  failed: { line: number; error: string }[];
}

/** Excel on Windows often saves CSV as Windows-1252: fall back to it when the file isn't valid UTF-8. */
async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

const MAX_SHOWN = 400;

export function ImportWizard({ aiEnabled }: { aiEnabled: boolean }) {
  const router = useRouter();
  const [fileName, setFileName] = useState<string | null>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [filter, setFilter] = useState<'all' | 'issues' | 'create' | 'update'>('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setPreview(null);
    setSummary(null);
    setFileName(file.name);
    const text = await readText(file);
    setCsv(text);
    setBusy(true);
    try {
      setPreview(await apiFetch<Preview>('/api/products/import', { method: 'POST', json: { csv: text, commit: false } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!csv) return;
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch<{ summary: Summary }>('/api/products/import', { method: 'POST', json: { csv, commit: true } });
      setSummary(r.summary);
      setPreview(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const rows = useMemo(() => {
    if (!preview) return [];
    return preview.rows.filter((r) => {
      if (filter === 'issues') return r.errors.length || r.warnings.length || r.needsReview.length;
      if (filter === 'create') return r.action === 'create';
      if (filter === 'update') return r.action === 'update' && r.changes.length > 0;
      return true;
    });
  }, [preview, filter]);

  const issueCount = preview?.rows.filter((r) => r.errors.length || r.warnings.length || r.needsReview.length).length ?? 0;

  return (
    <div className="space-y-5">
      <div>
        <Link href="/products" className="text-xs text-slate-500 hover:underline">
          ← Products
        </Link>
        <h1 className="text-xl font-bold text-slate-900">Import products from a spreadsheet</h1>
        <p className="max-w-3xl text-sm text-slate-500">
          One row per product. English or French headers, comma or semicolon separated. Free-text values (&quot;Latex 100%
          acrylique&quot;, &quot;Satiné&quot;, &quot;35 °F&quot;) are converted and every conversion is shown before anything is saved.
          Rows matching an existing product (same brand + product code, or same brand + name) <b>update</b> it, and blank cells keep the
          current value, so you can also re-import a price list.
        </p>
      </div>

      <section className="card space-y-3 p-4">
        <h2 className="text-sm font-semibold text-slate-900">1. Choose the CSV file</h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="btn btn-primary cursor-pointer">
            {busy && !preview && !summary ? <Spinner /> : null} Choose CSV…
            <input type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          {fileName && <span className="text-sm text-slate-600">{fileName}</span>}
          <span className="ml-auto flex gap-3 text-xs">
            <a className="text-brand-600 hover:underline" href="/api/products/export?template=1">
              Download template
            </a>
            <a className="text-brand-600 hover:underline" href="/api/products/export">
              Download current catalogue (CSV)
            </a>
          </span>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <details className="text-xs">
          <summary className="cursor-pointer font-medium text-slate-600">Column reference</summary>
          <table className="mt-2 w-full">
            <tbody>
              {COLUMNS.map((c) => (
                <tr key={c.key} className="border-t border-slate-100 align-top">
                  <td className="py-1 pr-3 font-mono text-slate-800">{c.key}</td>
                  <td className="py-1 pr-3 text-slate-600">{c.description}</td>
                  <td className="py-1 text-slate-400">{c.aliases.filter((a) => a !== c.key).slice(0, 4).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>

      {preview && (
        <section className="card space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">2. Check the preview</h2>
            <div className="flex flex-wrap gap-1.5 text-xs">
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">{preview.counts.create} new</span>
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-brand-800">{preview.counts.update} updated</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{preview.counts.unchanged} unchanged</span>
              {preview.counts.review > 0 && (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">{preview.counts.review} to review (imported inactive)</span>
              )}
              {preview.counts.skip > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-800">{preview.counts.skip} skipped</span>}
            </div>
            <button
              type="button"
              className="btn btn-primary ml-auto"
              disabled={busy || preview.counts.create + preview.counts.update === 0}
              onClick={commit}
            >
              {busy && <Spinner />} Import {preview.counts.create + preview.counts.update} products
            </button>
          </div>

          <details className="text-xs">
            <summary className="cursor-pointer text-slate-600">
              Column mapping ({preview.columns.filter((c) => c.key).length} used
              {preview.ignoredColumns.length > 0 && `, ${preview.ignoredColumns.length} ignored`})
            </summary>
            <div className="mt-2 grid gap-x-6 gap-y-0.5 sm:grid-cols-2 lg:grid-cols-3">
              {preview.columns.map((c, i) => (
                <div key={i} className={c.key ? 'text-slate-600' : 'text-slate-400 line-through'}>
                  {c.header || '(empty)'} {c.key && <span className="text-slate-400">→ {c.key}</span>}
                </div>
              ))}
            </div>
          </details>

          <div className="flex gap-1">
            {(
              [
                ['all', `All (${preview.rows.length})`],
                ['issues', `Needs attention (${issueCount})`],
                ['create', 'New'],
                ['update', 'Updated'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" className={`chip ${filter === k ? 'chip-on' : ''}`} onClick={() => setFilter(k)}>
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2 py-2">Line</th>
                  <th className="px-2 py-2">Action</th>
                  <th className="px-2 py-2">Product</th>
                  <th className="px-2 py-2">Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, MAX_SHOWN).map((r) => (
                  <tr key={r.line} className="border-t border-slate-100 align-top">
                    <td className="px-2 py-2 text-slate-400">{r.line}</td>
                    <td className="px-2 py-2">
                      {r.action === 'create' && <Badge tone="brand">new</Badge>}
                      {r.action === 'update' && (r.changes.length ? <Badge tone="brand">update</Badge> : <Badge>unchanged</Badge>)}
                      {r.action === 'skip' && <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] text-red-700">skip</span>}
                    </td>
                    <td className="px-2 py-2">
                      <div className="font-medium text-slate-800">
                        {r.brand} {r.name}
                      </div>
                      {r.targetName && r.targetName !== `${r.brand} ${r.name}` && <div className="text-slate-400">matches {r.targetName}</div>}
                    </td>
                    <td className="space-y-0.5 px-2 py-2">
                      {r.errors.map((m, i) => (
                        <div key={`e${i}`} className="text-red-700">
                          ✕ {m}
                        </div>
                      ))}
                      {r.needsReview.length > 0 && (
                        <div className="text-amber-700">⚠ Missing {r.needsReview.join(' and ')}: imported inactive, complete it on the product page.</div>
                      )}
                      {r.warnings.map((m, i) => (
                        <div key={`w${i}`} className="text-amber-700">
                          ⚠ {m}
                        </div>
                      ))}
                      {r.interpreted.map((m, i) => (
                        <div key={`i${i}`} className="text-slate-500">
                          ↳ {m}
                        </div>
                      ))}
                      {r.action === 'update' && r.changes.length > 0 && <div className="text-slate-400">changes: {r.changes.join(', ')}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > MAX_SHOWN && <p className="p-2 text-xs text-slate-400">Showing the first {MAX_SHOWN} of {rows.length} rows.</p>}
          </div>
        </section>
      )}

      {summary && (
        <Alert tone="info">
          <b>Import done:</b> {summary.created} created, {summary.updated} updated, {summary.unchanged} unchanged, {summary.skipped} skipped.
          {summary.inactive > 0 && ` ${summary.inactive} were imported inactive because the chemistry or interior/exterior use was missing: complete them on the Products page.`}
          {summary.failed.length > 0 && (
            <ul className="mt-1 text-xs text-red-700">
              {summary.failed.map((f) => (
                <li key={f.line}>
                  Line {f.line}: {f.error}
                </li>
              ))}
            </ul>
          )}
        </Alert>
      )}

      <section className="card space-y-2 p-4">
        <h2 className="text-sm font-semibold text-slate-900">Or: import a datasheet data package (.zip)</h2>
        <PackageImport />
      </section>

      <section id="datasheets" className="card space-y-2 p-4">
        <h2 className="text-sm font-semibold text-slate-900">3. Download the datasheets</h2>
        <DatasheetFetcher key={summary ? 'after' : 'before'} aiEnabled={aiEnabled} />
      </section>
    </div>
  );
}
