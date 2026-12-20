'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import {
  CATEGORY_LABEL,
  certLabel,
  CHEMISTRY_INFO,
  FEATURE_INFO,
  HEALTH_CERTS,
  ODOUR_LABEL,
  SHEEN_LABEL,
  SUBSTRATE_GROUPS,
  SUBSTRATE_INFO,
} from '@/lib/domain/catalog';
import type { ProductInput } from '@/lib/domain/product-schema';
import {
  CATEGORIES,
  CHEMISTRIES,
  FEATURES,
  RATING_KEYS,
  SHEENS,
  SUBSTRATES,
  type ManufacturerSystem,
  type OdourInfo,
  type RatingKey,
  type SiteLimits,
  type SpaceVerdict,
  type TestResult,
} from '@/lib/domain/types';
import { Alert, apiFetch, Badge, Chip, Field, Spinner } from '../ui';

const RATING_LABEL: Record<RatingKey, string> = {
  flexibility: 'Flexibility',
  uv: 'UV resistance',
  moisture: 'Moisture resistance',
  abrasion: 'Abrasion / scrub',
  mildew: 'Mildew resistance',
  breathability: 'Breathability',
};
const RATING_OPTIONS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];

interface ExtractResult {
  file: string | null;
  sourceUrl: string | null;
  pages: number;
  text: string;
  aiEnabled: boolean;
  aiError: string | null;
  ai: { draft: ProductInput; evidence: Record<string, string>; confidence: string; warnings: string[] } | null;
}

function Num({ value, onChange, step = 1 }: { value: number | null; onChange: (v: number | null) => void; step?: number }) {
  return (
    <input
      type="number"
      step={step}
      className="input"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
    />
  );
}

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export function ProductForm({
  id,
  initial,
  isSample = false,
  datasheetFile,
  datasheetText,
  systems = [],
  tier = null,
  testResults = [],
  ratingEvidence = {},
  siteLimits = null,
  odour = null,
  certifications = [],
  spaceLimits = [],
}: {
  id?: string;
  initial: ProductInput;
  isSample?: boolean;
  datasheetFile?: string | null;
  datasheetText?: string | null;
  /** Manufacturer systems with primer names resolved (read-only). */
  systems?: (ManufacturerSystem & { primerName: string | null })[];
  tier?: string | null;
  testResults?: TestResult[];
  ratingEvidence?: Partial<Record<RatingKey, string>>;
  siteLimits?: SiteLimits | null;
  odour?: OdourInfo | null;
  certifications?: string[];
  /** Occupied-space verdicts that are not OK, with the space names resolved. */
  spaceLimits?: { space: string; verdict: SpaceVerdict['verdict']; reasons: string | null }[];
}) {
  const router = useRouter();
  const [p, setP] = useState<ProductInput>(initial);
  const [datasheet, setDatasheet] = useState<{ file: string | null; text: string | null } | null>(null);
  const [extract, setExtract] = useState<ExtractResult | null>(null);
  const [url, setUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const upd = (patch: Partial<ProductInput>) => setP((prev) => ({ ...prev, ...patch }));
  const baseline = CHEMISTRY_INFO[p.chemistry].baseline;
  const currentFile = datasheet?.file ?? datasheetFile ?? null;

  async function runImport(kind: 'file' | 'url') {
    setImporting(true);
    setError(null);
    try {
      let res: ExtractResult;
      if (kind === 'file') {
        const f = fileRef.current?.files?.[0];
        if (!f) throw new Error('Choose a PDF first.');
        const form = new FormData();
        form.append('file', f);
        res = await apiFetch<ExtractResult>('/api/datasheets/extract', { method: 'POST', body: form });
      } else {
        res = await apiFetch<ExtractResult>('/api/datasheets/extract', { method: 'POST', json: { url } });
      }
      setExtract(res);
      setDatasheet({ file: res.file, text: res.text || null });
      if (res.ai && !id) applyDraft(res.ai.draft, res.sourceUrl);
      else if (res.sourceUrl) upd({ datasheetUrl: res.sourceUrl });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  }

  function applyDraft(d: ProductInput, sourceUrl: string | null) {
    setP((prev) => ({
      ...d,
      // keep what the datasheet rarely has
      pricePerGallon: d.pricePerGallon ?? prev.pricePerGallon,
      datasheetUrl: sourceUrl ?? d.datasheetUrl ?? prev.datasheetUrl,
      active: prev.active,
    }));
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const body = { product: p, datasheet: datasheet ?? undefined };
      if (id) await apiFetch(`/api/products/${id}`, { method: 'PUT', json: body });
      else await apiFetch('/api/products', { method: 'POST', json: body });
      router.push('/products');
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  async function remove() {
    if (!id || !confirm(`Delete ${p.brand} ${p.name}?`)) return;
    try {
      await apiFetch(`/api/products/${id}`, { method: 'DELETE' });
      router.push('/products');
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <Link href="/products" className="text-xs text-slate-500 hover:underline">
            ← Products
          </Link>
          <h1 className="text-xl font-bold text-slate-900">
            {id ? `${initial.brand} ${initial.name}` : 'New product'} {isSample && <Badge tone="amber">DEMO</Badge>}{' '}
            {tier && <Badge>{tier.replace(/_/g, ' ')}</Badge>}
          </h1>
        </div>
        <div className="ml-auto flex gap-2">
          {id && (
            <button type="button" className="btn btn-danger" onClick={remove}>
              Delete
            </button>
          )}
          <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
            {saving && <Spinner />} Save product
          </button>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <section className="card grid gap-3 p-4 sm:grid-cols-2">
            <Field label="Brand">
              <input className="input" value={p.brand} onChange={(e) => upd({ brand: e.target.value })} />
            </Field>
            <Field label="Product name">
              <input className="input" value={p.name} onChange={(e) => upd({ name: e.target.value })} />
            </Field>
            <Field label="Product line">
              <input className="input" value={p.productLine ?? ''} onChange={(e) => upd({ productLine: e.target.value || null })} />
            </Field>
            <Field label="Product code / SKU">
              <input className="input" value={p.code ?? ''} onChange={(e) => upd({ code: e.target.value || null })} />
            </Field>
            <Field label="Category">
              <select className="input" value={p.category} onChange={(e) => upd({ category: e.target.value as ProductInput['category'] })}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Chemistry" hint={CHEMISTRY_INFO[p.chemistry].description}>
              <select className="input" value={p.chemistry} onChange={(e) => upd({ chemistry: e.target.value as ProductInput['chemistry'] })}>
                {CHEMISTRIES.map((c) => (
                  <option key={c} value={c}>
                    {CHEMISTRY_INFO[c].label}
                  </option>
                ))}
              </select>
            </Field>
            <div className="flex items-center gap-4 sm:col-span-2">
              <span className="label mb-0">Use</span>
              <label className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={p.exterior} onChange={(e) => upd({ exterior: e.target.checked })} /> Exterior
              </label>
              <label className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={p.interior} onChange={(e) => upd({ interior: e.target.checked })} /> Interior
              </label>
              <label className="ml-auto flex items-center gap-1.5 text-sm text-slate-600">
                <input type="checkbox" checked={p.active} onChange={(e) => upd({ active: e.target.checked })} /> Active (used by the advisor)
              </label>
            </div>
            <div className="sm:col-span-2">
              <span className="label">Sheens available</span>
              <div className="flex flex-wrap gap-1.5">
                {SHEENS.map((s) => (
                  <Chip key={s} on={p.sheens.includes(s)} onClick={() => upd({ sheens: toggle(p.sheens, s) })}>
                    {SHEEN_LABEL[s]}
                  </Chip>
                ))}
              </div>
            </div>
          </section>

          <section className="card grid gap-3 p-4 sm:grid-cols-3">
            <Field label="Price $ / gal" hint="Your cost, CAD">
              <Num value={p.pricePerGallon} step={0.01} onChange={(v) => upd({ pricePerGallon: v })} />
            </Field>
            <Field label="Coverage ft² / gal">
              <Num value={p.coverageSqftPerGal} onChange={(v) => upd({ coverageSqftPerGal: v })} />
            </Field>
            <Field label="Volume solids %">
              <Num value={p.volumeSolidsPct} onChange={(v) => upd({ volumeSolidsPct: v })} />
            </Field>
            <Field label="Min. application °C">
              <Num value={p.minAppTempC} onChange={(v) => upd({ minAppTempC: v })} />
            </Field>
            <Field label="Max. application °C">
              <Num value={p.maxAppTempC} onChange={(v) => upd({ maxAppTempC: v })} />
            </Field>
            <Field label="Recoat (hours)">
              <Num value={p.recoatHours} step={0.5} onChange={(v) => upd({ recoatHours: v })} />
            </Field>
            <Field label="VOC g/L">
              <Num value={p.vocGL} onChange={(v) => upd({ vocGL: v })} />
            </Field>
          </section>

          <section className="card space-y-3 p-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Performance ratings (1–5)</h2>
              <p className="text-xs text-slate-500">
                Leave on &quot;default&quot; to use the typical value for {CHEMISTRY_INFO[p.chemistry].label.toLowerCase()}. Override
                when the datasheet justifies it (warranty, volume solids, stated resistance…).
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {RATING_KEYS.map((k) => (
                <Field key={k} label={RATING_LABEL[k]}>
                  <select
                    className={`input ${p.ratings[k] !== undefined ? 'border-brand-500' : ''}`}
                    value={p.ratings[k] ?? ''}
                    onChange={(e) => {
                      const ratings = { ...p.ratings };
                      if (e.target.value === '') delete ratings[k];
                      else ratings[k] = Number(e.target.value);
                      upd({ ratings });
                    }}
                  >
                    <option value="">default ({baseline[k]})</option>
                    {RATING_OPTIONS.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                  {ratingEvidence[k] && p.ratings[k] === initial.ratings[k] && (
                    <span className="mt-1 block text-[11px] leading-snug text-slate-400">{ratingEvidence[k]}</span>
                  )}
                </Field>
              ))}
            </div>
          </section>

          <section className="card space-y-3 p-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Features</h2>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FEATURES.map((f) => (
                <Chip key={f} title={FEATURE_INFO[f].description} on={p.features.includes(f)} onClick={() => upd({ features: toggle(p.features, f) })}>
                  {FEATURE_INFO[f].label}
                </Chip>
              ))}
            </div>
            <div className="pt-2">
              <h2 className="text-sm font-semibold text-slate-900">Substrates listed on the datasheet</h2>
              <p className="mb-2 text-xs text-slate-500">
                Surfaces the datasheet recommends (small bonus). Surfaces not listed are neutral.
              </p>
              {SUBSTRATE_GROUPS.map((g) => (
                <div key={g} className="mb-2 flex flex-wrap items-center gap-1.5">
                  <span className="w-32 text-xs text-slate-400">{g}</span>
                  {SUBSTRATES.filter((s) => SUBSTRATE_INFO[s].group === g).map((s) => (
                    <Chip key={s} on={p.approvedSubstrates.includes(s)} onClick={() => upd({ approvedSubstrates: toggle(p.approvedSubstrates, s) })}>
                      {SUBSTRATE_INFO[s].label.replace(/^Wood – /, '')}
                    </Chip>
                  ))}
                </div>
              ))}
            </div>
            <div className="pt-2">
              <h2 className="text-sm font-semibold text-slate-900">Do not use on</h2>
              <p className="mb-2 text-xs text-slate-500">Surfaces the datasheet excludes (&quot;not for floors or decks&quot;). The advisor won&apos;t recommend it there.</p>
              <div className="flex flex-wrap gap-1.5">
                {SUBSTRATES.map((s) => (
                  <Chip key={s} on={p.excludedSubstrates.includes(s)} onClick={() => upd({ excludedSubstrates: toggle(p.excludedSubstrates, s) })}>
                    {SUBSTRATE_INFO[s].label.replace(/^Wood – /, '')}
                  </Chip>
                ))}
              </div>
            </div>
          </section>

          <section className="card grid gap-3 p-4">
            <Field label="Notes / limitations">
              <textarea className="input min-h-20" value={p.notes ?? ''} onChange={(e) => upd({ notes: e.target.value || null })} />
            </Field>
            <Field label="Datasheet link">
              <input className="input" value={p.datasheetUrl ?? ''} onChange={(e) => upd({ datasheetUrl: e.target.value || null })} />
            </Field>
          </section>
        </div>

        <aside className="space-y-4">
          <section className="card space-y-3 p-4">
            <h2 className="text-sm font-semibold text-slate-900">Datasheet (TDS)</h2>
            {currentFile && (
              <a className="block text-sm text-brand-600 hover:underline" href={`/api/datasheets/${currentFile}`} target="_blank" rel="noreferrer">
                View PDF on file ↗
              </a>
            )}
            <div className="space-y-2">
              <input ref={fileRef} type="file" accept="application/pdf" className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-slate-700" />
              <button type="button" className="btn w-full" disabled={importing} onClick={() => runImport('file')}>
                {importing && <Spinner />} Upload & read PDF
              </button>
            </div>
            <div className="flex gap-2">
              <input className="input" placeholder="…or paste a PDF link" value={url} onChange={(e) => setUrl(e.target.value)} />
              <button type="button" className="btn" disabled={importing || !url} onClick={() => runImport('url')}>
                Fetch
              </button>
            </div>
            <p className="text-xs text-slate-400">
              The text is stored for search and AI answers. {extract?.aiEnabled === false && 'AI is off: fill the form by hand.'}
            </p>
          </section>

          {extract && (
            <section className="card space-y-2 p-4 text-sm">
              <div className="font-semibold text-slate-900">
                Read {extract.pages} page{extract.pages === 1 ? '' : 's'}
                {extract.ai && <span className="ml-1 font-normal text-slate-500">· AI confidence: {extract.ai.confidence}</span>}
              </div>
              {extract.aiError && <Alert tone="error">{extract.aiError}</Alert>}
              {extract.ai && (
                <>
                  {id ? (
                    <button type="button" className="btn btn-primary w-full" onClick={() => applyDraft(extract.ai!.draft, extract.sourceUrl)}>
                      Replace form values with the AI reading
                    </button>
                  ) : (
                    <Alert tone="info">The form was filled from the datasheet. Check every value before saving.</Alert>
                  )}
                  {extract.ai.warnings.map((w, i) => (
                    <Alert key={i}>{w}</Alert>
                  ))}
                  {Object.keys(extract.ai.evidence).length > 0 && (
                    <details open>
                      <summary className="cursor-pointer text-xs font-semibold text-slate-600">Where the values come from</summary>
                      <dl className="mt-1 space-y-1 text-xs">
                        {Object.entries(extract.ai.evidence).map(([k, v]) => (
                          <div key={k}>
                            <dt className="font-medium text-slate-700">{k}</dt>
                            <dd className="text-slate-500">“{v}”</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  )}
                </>
              )}
            </section>
          )}

          {testResults.length > 0 && (
            <section className="card space-y-2 p-4 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">Published test results</h2>
              <p className="text-slate-500">From the datasheet. Some of them set the ratings (see the notes under each rating).</p>
              <table className="w-full">
                <tbody>
                  {testResults.map((t, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="py-1 pr-2 text-slate-600">{t.test.replace(/_/g, ' ')}</td>
                      <td className="py-1 pr-2 font-medium text-slate-800">
                        {t.value} {t.unit}
                      </td>
                      <td className="py-1 text-slate-400">{t.method}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {(odour || certifications.length > 0 || spaceLimits.length > 0) && (
            <section className="card space-y-2 p-4 text-xs text-slate-600">
              <h2 className="text-sm font-semibold text-slate-900">Odour, emissions & occupied spaces</h2>
              {odour && (
                <div>
                  {ODOUR_LABEL[odour.level] ?? odour.level} ({odour.score}/5)
                  {odour.reoccupancyHours !== null && ` · ventilate ~${odour.reoccupancyHours} h before re-occupancy`}
                  <span className="block text-slate-400">Estimate from VOC, safety-data-sheet ingredients and claims, not a measured odour test.</span>
                </div>
              )}
              {odour && odour.healthFlags.length > 0 && (
                <ul className="list-disc pl-4">
                  {odour.healthFlags.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              )}
              {certifications.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {certifications.map((c) => (
                    <Badge key={c} tone={HEALTH_CERTS.includes(c) ? 'brand' : 'slate'}>
                      {certLabel(c)}
                    </Badge>
                  ))}
                </div>
              )}
              {spaceLimits.length > 0 && (
                <details>
                  <summary className="cursor-pointer font-medium text-slate-700">
                    Limited in {spaceLimits.length} kind{spaceLimits.length === 1 ? '' : 's'} of occupied space
                  </summary>
                  <ul className="mt-1 space-y-0.5">
                    {spaceLimits.map((s) => (
                      <li key={s.space}>
                        <span className="text-slate-700">{s.space}</span>:{' '}
                        {s.verdict === 'not_suitable' ? 'not suitable' : s.verdict === 'after_hours_only' ? 'after hours only' : 'verify'}
                        {s.reasons ? ` (${s.reasons})` : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}

          {siteLimits && (
            <section className="card space-y-1 p-4 text-xs text-slate-600">
              <h2 className="mb-1 text-sm font-semibold text-slate-900">Application limits (datasheet)</h2>
              {siteLimits.maxRhPct !== null && <div>Max relative humidity: {siteLimits.maxRhPct} %</div>}
              {siteLimits.dewPointMarginC !== null && <div>Surface at least {siteLimits.dewPointMarginC} °C above the dew point</div>}
              {siteLimits.substrateMoistureMaxPct !== null && <div>Substrate moisture: max {siteLimits.substrateMoistureMaxPct} %</div>}
              {siteLimits.substratePhMax !== null && <div>Substrate pH: max {siteLimits.substratePhMax}</div>}
              {siteLimits.masonryCureDaysMin !== null && <div>New masonry: cure at least {siteLimits.masonryCureDaysMin} days</div>}
              {siteLimits.maxRecoatHours !== null && <div>Maximum recoat window: {siteLimits.maxRecoatHours} h</div>}
              {siteLimits.freezeSensitive && <div>Protect from freezing (in the can and before it dries)</div>}
            </section>
          )}

          {systems.length > 0 && (
            <section className="card space-y-2 p-4 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">Manufacturer systems (from the datasheet)</h2>
              <p className="text-slate-500">The advisor favours these primers for this finish.</p>
              <ul className="space-y-1.5">
                {systems.map((s, i) => (
                  <li key={i}>
                    <span className="font-medium text-slate-700">{s.substrate === 'any' ? 'All surfaces' : SUBSTRATE_INFO[s.substrate].label}:</span>{' '}
                    {s.selfPriming ? (
                      <span className="text-slate-600">self-priming</span>
                    ) : s.primerId ? (
                      <Link className="text-brand-600 hover:underline" href={`/products/${s.primerId}`}>
                        {s.primerName ?? s.primerText}
                      </Link>
                    ) : (
                      <span className="text-slate-600">{s.primerText}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(datasheet?.text || datasheetText) && (
            <details className="card p-4 text-xs">
              <summary className="cursor-pointer font-semibold text-slate-700">Datasheet text</summary>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-[11px] text-slate-600">{datasheet?.text ?? datasheetText}</pre>
            </details>
          )}
        </aside>
      </div>
    </div>
  );
}
