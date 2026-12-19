'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, apiFetch, Spinner } from '../ui';

interface Result {
  created: number;
  updated: number;
  passages: number;
  report: {
    total: number;
    active: number;
    inactive: Record<string, number>;
    byBrand: Record<string, number>;
    systemsLinked: number;
    systemsTextOnly: number;
    selfPriming: number;
    exclusions: number;
    unmappedSubstrates: Record<string, number>;
  };
}

/** Upload a datasheet data package (paint_compat_db.zip) to load or refresh the catalogue. */
export function PackageImport() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      setResult(await apiFetch<Result>('/api/products/package', { method: 'POST', body: form }));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const r = result?.report;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        A <b>data package</b> is a zip of manufacturer datasheets already extracted into tables (<code>paint_compat_db.zip</code>:
        products, manufacturer systems, substrates and the full datasheet text). Importing it again refreshes the datasheet facts and
        keeps your prices, ratings, notes and active/inactive choices.
      </p>
      <label className={`btn cursor-pointer ${busy ? 'pointer-events-none opacity-60' : ''}`}>
        {busy && <Spinner />} {busy ? 'Importing… (about a minute for large packages)' : 'Choose data package (.zip)…'}
        <input type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      {result && r && (
        <Alert tone="info">
          <div className="space-y-1">
            <div>
              <b>Package imported:</b> {result.created} new, {result.updated} refreshed ({Object.entries(r.byBrand).map(([b, n]) => `${b} ${n}`).join(', ')}).{' '}
              {result.passages.toLocaleString()} datasheet passages indexed for search.
            </div>
            <div>
              {r.active} products are active in the advisor. Manufacturer systems: {r.systemsLinked} with a catalogue primer,{' '}
              {r.systemsTextOnly} as text, {r.selfPriming} self-priming. {r.exclusions} &quot;do not use on&quot; exclusions.
            </div>
            {Object.keys(r.inactive).length > 0 && (
              <div className="text-xs">
                Inactive (not recommended until reviewed):{' '}
                {Object.entries(r.inactive)
                  .map(([reason, n]) => `${reason} (${n})`)
                  .join(' · ')}
              </div>
            )}
            {Object.keys(r.unmappedSubstrates).length > 0 && (
              <div className="text-xs text-slate-500">
                Surfaces in the package that the app doesn&apos;t model yet (ignored):{' '}
                {Object.entries(r.unmappedSubstrates)
                  .sort((a, b) => b[1] - a[1])
                  .map(([s, n]) => `${s.replace(/_/g, ' ')} (${n})`)
                  .join(', ')}
              </div>
            )}
          </div>
        </Alert>
      )}
    </div>
  );
}
