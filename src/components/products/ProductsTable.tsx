'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { CATEGORY_LABEL, CHEMISTRY_INFO } from '@/lib/domain/catalog';
import type { ProductListItem } from '@/lib/db/queries';
import { Alert, apiFetch, Badge, Spinner } from '../ui';

export function ProductsTable({ products }: { products: ProductListItem[] }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<'all' | 'primer' | 'finish'>('all');
  const [loc, setLoc] = useState<'all' | 'interior' | 'exterior'>('all');
  const [brand, setBrand] = useState('all');
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const brands = useMemo(() => [...new Set(products.map((p) => p.brand))].sort(), [products]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const samples = products.filter((p) => p.isSample).length;
  const linkOnly = products.filter((p) => p.datasheetUrl && !p.hasDatasheet).length;
  const inactive = products.filter((p) => !p.active).length;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return products.filter((p) => {
      if (cat === 'primer' && p.category === 'finish') return false;
      if (cat === 'finish' && p.category === 'primer') return false;
      if (loc !== 'all' && !p[loc]) return false;
      if (brand !== 'all' && p.brand !== brand) return false;
      if (status === 'active' && !p.active) return false;
      if (status === 'inactive' && p.active) return false;
      if (!needle) return true;
      return `${p.brand} ${p.name} ${p.productLine ?? ''} ${p.code ?? ''} ${CHEMISTRY_INFO[p.chemistry].label}`.toLowerCase().includes(needle);
    });
  }, [products, q, cat, loc, brand, status]);

  async function samplesAction(method: 'DELETE' | 'POST') {
    if (method === 'DELETE' && !confirm(`Remove the ${samples} demo products?`)) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/products/samples', { method });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Products & datasheets</h1>
          <p className="text-sm text-slate-500">
            {products.length} products. Upload a datasheet PDF to add a product: the AI reads it and you review the values.
          </p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <a href="/api/products/export" className="btn">
            Export CSV
          </a>
          <Link href="/products/import" className="btn">
            Import CSV
          </Link>
          <Link href="/products/new" className="btn btn-primary">
            + Add product / datasheet
          </Link>
        </div>
      </div>

      {samples > 0 ? (
        <Alert tone="info">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              <b>{samples} demo products</b> (&quot;Sample Co.&quot;) are loaded so you can try the advisor. They are fictional: replace
              them with your real products.
            </span>
            <button type="button" className="btn btn-danger ml-auto py-1" disabled={busy} onClick={() => samplesAction('DELETE')}>
              {busy && <Spinner />} Remove demo products
            </button>
          </div>
        </Alert>
      ) : (
        products.length === 0 && (
          <Alert tone="info">
            <div className="flex flex-wrap items-center gap-3">
              <span>The catalogue is empty.</span>
              <button type="button" className="btn ml-auto py-1" disabled={busy} onClick={() => samplesAction('POST')}>
                Load demo products
              </button>
            </div>
          </Alert>
        )
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {linkOnly > 0 && (
        <Alert tone="info">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              {linkOnly} product{linkOnly === 1 ? ' has' : 's have'} a datasheet link but no stored datasheet yet (needed for search and AI answers).
            </span>
            <Link href="/products/import#datasheets" className="btn ml-auto py-1">
              Download datasheets
            </Link>
          </div>
        </Alert>
      )}
      {inactive > 0 && (
        <Alert>
          {inactive} product{inactive === 1 ? ' is' : 's are'} inactive (not used by the advisor): additives, cleaners, discontinued
          products, or products whose chemistry or interior/exterior use is missing. The reason is in each product&apos;s notes; complete
          and activate the ones you want recommended.
        </Alert>
      )}

      <div className="flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Search brand, name, chemistry…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-auto" value={cat} onChange={(e) => setCat(e.target.value as typeof cat)}>
          <option value="all">Primers & finishes</option>
          <option value="primer">Primers</option>
          <option value="finish">Finishes</option>
        </select>
        <select className="input w-auto" value={brand} onChange={(e) => setBrand(e.target.value)}>
          <option value="all">All brands</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="all">Active & inactive</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive only</option>
        </select>
        <span className="self-center text-xs text-slate-400">{rows.length} shown</span>
        <select className="input w-auto" value={loc} onChange={(e) => setLoc(e.target.value as typeof loc)}>
          <option value="all">Interior & exterior</option>
          <option value="exterior">Exterior</option>
          <option value="interior">Interior</option>
        </select>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Product</th>
              <th className="px-2 py-2">Type</th>
              <th className="px-2 py-2">Use</th>
              <th className="px-2 py-2">$/gal</th>
              <th className="px-2 py-2">Min °C</th>
              <th className="px-4 py-2">Datasheet</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => router.push(`/products/${p.id}`)}>
                <td className="px-4 py-2.5">
                  <div className="font-medium text-slate-900">
                    {p.brand} {p.name}
                  </div>
                  <div className="mt-0.5 flex gap-1">
                    {p.isSample && <Badge tone="amber">DEMO</Badge>}
                    {!p.active && <Badge>inactive</Badge>}
                    {p.code && <span className="text-xs text-slate-400">#{p.code}</span>}
                    {p.tier && <span className="text-xs text-slate-400">· {p.tier.replace(/_/g, ' ')}</span>}
                  </div>
                </td>
                <td className="px-2 py-2.5 text-slate-600">
                  <div>{CHEMISTRY_INFO[p.chemistry].short}</div>
                  <div className="text-xs text-slate-400">{CATEGORY_LABEL[p.category].split(' (')[0]}</div>
                </td>
                <td className="px-2 py-2.5 text-xs text-slate-600">{[p.interior && 'Int', p.exterior && 'Ext'].filter(Boolean).join(' / ')}</td>
                <td className="px-2 py-2.5 text-slate-700">{p.pricePerGallon !== null ? `$${p.pricePerGallon}` : <span className="text-slate-300">–</span>}</td>
                <td className="px-2 py-2.5 text-slate-700">{p.minAppTempC ?? <span className="text-slate-300">–</span>}</td>
                <td className="px-4 py-2.5 text-xs">
                  {p.hasDatasheet ? (
                    <span className="text-emerald-700">stored</span>
                  ) : p.datasheetUrl ? (
                    <span className="text-amber-700">link only</span>
                  ) : (
                    <span className="text-slate-300">none</span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400">
                  No products match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
