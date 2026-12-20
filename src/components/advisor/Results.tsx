'use client';

import Link from 'next/link';
import { useState } from 'react';
import { certLabel, HEALTH_CERTS, ODOUR_LABEL, SHEEN_LABEL } from '@/lib/domain/catalog';
import type { JobCriteria, Product, Sheen } from '@/lib/domain/types';
import type { Delta, Recommendation } from '@/lib/engine/recommend';
import type { Factor, SystemEvaluation } from '@/lib/engine/score';
import { Alert, apiFetch, Badge, Bar, Markdown, ScorePill, ScoreRing, Spinner } from '../ui';

const FACTOR_SHORT: Record<string, string> = {
  adhesion: 'Adhesion',
  intercoat: 'Primer ↔ finish',
  flexibility: 'Flexibility',
  uv: 'UV / sun',
  moisture: 'Moisture',
  abrasion: 'Wear',
  mildew: 'Mildew',
  breathability: 'Breathability',
  application: 'Application temp.',
  heat: 'Heat on vinyl',
  purpose: 'Made for surface',
};

function money(v: number | null) {
  return v === null ? 'price ?' : `$${Number.isInteger(v) ? v : v.toFixed(2)}/gal`;
}

function ProductLine({ role, p, coats, otherSheens }: { role: string; p: Product; coats?: string; otherSheens?: Sheen[] }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
      <span className="w-12 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{role}</span>
      <Link href={`/products/${p.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
        {p.brand} {p.name}
      </Link>
      <span className="text-xs text-slate-500">
        {money(p.pricePerGallon)}
        {coats ? ` · ${coats}` : ''}
        {otherSheens?.length ? ` · also ${otherSheens.map((s) => SHEEN_LABEL[s].toLowerCase()).join(', ')}` : ''}
      </span>
      {p.datasheetUrl && (
        <a href={p.datasheetUrl} target="_blank" rel="noreferrer" className="text-xs text-brand-600 hover:underline">
          TDS ↗
        </a>
      )}
      {p.isSample && <Badge tone="amber">DEMO</Badge>}
    </div>
  );
}

/** Odour and the certifications that matter indoors, for the coats of a system. */
function Emissions({ s, showAll }: { s: SystemEvaluation; showAll: boolean }) {
  const layers = s.primer ? [s.primer, s.finish] : [s.finish];
  const parts = layers
    .map((p) => {
      const certs = p.certifications.filter((c) => HEALTH_CERTS.includes(c));
      const odour = p.odour ? ODOUR_LABEL[p.odour.level] ?? p.odour.level : null;
      if (!odour && certs.length === 0) return null;
      return { p, odour, certs };
    })
    .filter((x) => x !== null);
  if (parts.length === 0 || (!showAll && parts.every((x) => x.certs.length === 0))) return null;
  return (
    <div className="mt-2 space-y-0.5 text-xs text-slate-600">
      {parts.map(({ p, odour, certs }) => (
        <div key={p.id} className="flex flex-wrap items-center gap-1">
          {layers.length > 1 && <span className="text-slate-400">{p.id === s.finish.id ? 'Finish' : 'Primer'}:</span>}
          {odour && <span>{odour}</span>}
          {certs.map((c) => (
            <Badge key={c} tone={s.space?.preferredCerts.includes(c) ? 'brand' : 'slate'}>
              {certLabel(c)}
            </Badge>
          ))}
        </div>
      ))}
    </div>
  );
}

function SpaceNote({ s }: { s: SystemEvaluation }) {
  if (!s.space) return null;
  const { verdict, notes, reoccupancyHours } = s.space;
  const tone = verdict === 'ok' ? 'text-emerald-800 bg-emerald-50' : 'text-amber-900 bg-amber-50';
  const head = verdict === 'ok' ? 'OK for this space' : verdict === 'after_hours_only' ? 'After hours only' : 'Verify';
  return (
    <p className={`mt-2 rounded-lg px-3 py-1.5 text-xs ${tone}`}>
      <span className="font-semibold">{head}</span>
      {notes.length > 0 && `: ${notes.join(' · ')}`}
      {reoccupancyHours ? ` · ventilate ~${reoccupancyHours} h before people return (estimate)` : ''}
    </p>
  );
}

function FactorRows({ factors, detailed }: { factors: Factor[]; detailed: boolean }) {
  return (
    <div className="space-y-1.5">
      {factors.map((f) => (
        <div key={f.key}>
          <div className="flex items-center gap-2 text-xs">
            <span className="w-28 shrink-0 text-slate-500">{FACTOR_SHORT[f.key] ?? f.label}</span>
            <Bar value={f.score} />
            <span className="w-9 shrink-0 text-right font-semibold text-slate-700">{f.score}</span>
          </div>
          {detailed && (f.required !== undefined || f.note || f.evidence) && (
            <div className="ml-30 mt-0.5 text-[11px] leading-snug text-slate-500">
              {f.required !== undefined && (
                <span className="mr-1.5 text-slate-400">
                  needs {f.required}/5 · rated {f.actual}/5.
                </span>
              )}
              {f.note}
              {f.evidence && <span className="block text-slate-400">{f.evidence}</span>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function SystemCard({
  title,
  system: s,
  delta,
  highlight,
  subtitle,
}: {
  title: string;
  system: SystemEvaluation;
  delta?: Delta | null;
  highlight?: boolean;
  subtitle?: string;
}) {
  const [detailed, setDetailed] = useState(false);
  return (
    <div className={`card flex flex-col p-4 ${highlight ? 'ring-2 ring-brand-500' : ''}`}>
      <div className="flex items-start gap-4">
        <ScoreRing score={s.score} size={72} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="label mb-0">{title}</div>
          {s.primer && <ProductLine role="Primer" p={s.primer} coats="1 coat" />}
          <ProductLine
            role="Finish"
            p={s.finish}
            coats={s.finish.chemistry === 'oil_stain' ? 'wet-on-wet' : '2 coats'}
            otherSheens={s.otherSheens}
          />
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      <SpaceNote s={s} />
      <Emissions s={s} showAll={!!s.space || detailed} />
      {delta && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{delta.sentence}</p>}
      {s.manufacturerAdvice && (
        <p className="mt-2 text-xs text-slate-600">
          <span className="font-semibold text-slate-700">{s.finish.brand} datasheet, priming this substrate:</span> {s.manufacturerAdvice}
        </p>
      )}
      {s.limitReason && (
        <p className="mt-2 text-xs text-amber-800">
          <span className="font-semibold">Limited by {FACTOR_SHORT[s.limitedBy ?? ''] ?? s.limitedBy}:</span> {s.limitReason}
        </p>
      )}
      <div className="mt-3">
        <FactorRows factors={s.factors} detailed={detailed} />
      </div>
      {detailed && s.notes.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-slate-600">
          {s.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      <button type="button" className="mt-2 self-start text-xs font-medium text-brand-600 hover:underline" onClick={() => setDetailed((d) => !d)}>
        {detailed ? 'Hide details' : 'Why this score?'}
      </button>
    </div>
  );
}

function Needs({ req }: { req: Recommendation['requirements'] }) {
  const items: [string, number | null][] = [
    ['Flexibility', req.flexibility],
    ['UV resistance', req.uv],
    ['Moisture', req.moisture],
    ['Wear', req.abrasion],
    ['Mildew', req.mildew],
    ['Breathability', req.breathability],
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="mr-1 font-semibold text-slate-500">This job needs</span>
      {items
        .filter(([, v]) => v !== null)
        .map(([k, v]) => (
          <span key={k} className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-600">
            {k} <b className="text-slate-800">{v}</b>/5
          </span>
        ))}
    </div>
  );
}

function AiExplain({ criteria, aiEnabled }: { criteria: JobCriteria; aiEnabled: boolean }) {
  const [lang, setLang] = useState<'en' | 'fr'>('en');
  const [state, setState] = useState<{ key: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(criteria) + lang;

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ text: string }>('/api/ai/explain', { method: 'POST', json: { criteria, lang } });
      setState({ key, text: res.text });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900">AI explanation</h3>
        <span className="text-xs text-slate-400">Explains the scores above using your datasheets; it never changes them.</span>
        <div className="ml-auto flex items-center gap-2">
          <select className="input w-auto py-1.5" value={lang} onChange={(e) => setLang(e.target.value as 'en' | 'fr')}>
            <option value="en">English</option>
            <option value="fr">Français</option>
          </select>
          <button type="button" className="btn btn-primary" disabled={!aiEnabled || busy} onClick={run}>
            {busy && <Spinner />} {state ? 'Regenerate' : 'Explain'}
          </button>
        </div>
      </div>
      {!aiEnabled && <p className="mt-2 text-xs text-slate-400">Set OPENROUTER_API_KEY to enable AI explanations.</p>}
      {error && (
        <div className="mt-3">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      {state && (
        <div className="mt-3">
          {state.key !== key && <p className="mb-2 text-xs text-amber-700">The job changed since this was written: regenerate.</p>}
          <Markdown>{state.text}</Markdown>
        </div>
      )}
    </section>
  );
}

export function Results({
  rec,
  criteria,
  loading,
  error,
  aiEnabled,
}: {
  rec: Recommendation | null;
  criteria: JobCriteria;
  loading: boolean;
  error: string | null;
  aiEnabled: boolean;
}) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!rec)
    return (
      <div className="card flex h-64 items-center justify-center text-sm text-slate-400">
        <Spinner className="mr-2" /> Scoring systems…
      </div>
    );

  const { best, budgetPick, valuePick } = rec;
  const budget = criteria.budgetMaxPerGallon;

  return (
    <div className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
      {rec.warnings.map((w, i) => (
        <Alert key={i}>{w}</Alert>
      ))}
      {rec.space && (
        <Alert tone="info">
          <b>{rec.space.name}.</b>{' '}
          {rec.space.removed > 0
            ? `${rec.space.removed} products removed as not suitable${rec.space.reasons.length ? ` (${rec.space.reasons.join(', ')})` : ''}.`
            : 'No product had to be removed.'}{' '}
          {rec.space.afterHoursOnly > 0 &&
            (criteria.afterHours
              ? ''
              : `${rec.space.afterHoursOnly} more are fine if the work is done after hours: tick "Work after hours" to include them.`)}{' '}
          <span className="text-slate-500">Odour and VOC verdicts are estimates from the datasheets and safety data sheets; the client&apos;s spec wins.</span>
        </Alert>
      )}
      <Needs req={rec.requirements} />

      {!best ? (
        <div className="card p-6 text-sm text-slate-500">
          No product in the catalogue fits this job. <Link className="text-brand-600 underline" href="/products/new">Add products</Link>.
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <SystemCard
            title="Best system"
            system={best}
            highlight
            subtitle={budgetPick && !budgetPick.delta && budget !== null ? `Within your $${budget}/gal budget.` : undefined}
          />
          {budgetPick?.delta && <SystemCard title={`Best at or under $${budget}/gal`} system={budgetPick.system} delta={budgetPick.delta} />}
          {valuePick && <SystemCard title="Best value" system={valuePick.system} delta={valuePick.delta} />}
        </div>
      )}

      {best && <AiExplain criteria={criteria} aiEnabled={aiEnabled} />}

      <section className="card p-4">
        <h3 className="mb-2 text-sm font-semibold text-slate-900">Prep & application checklist</h3>
        <ul className="space-y-1.5 text-sm">
          {rec.prep.map((p, i) => (
            <li key={i} className="flex gap-2">
              <span
                className={`mt-0.5 h-fit shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                  p.kind === 'safety' ? 'bg-red-100 text-red-700' : p.kind === 'required' ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {p.kind === 'required' ? 'do' : p.kind}
              </span>
              <span className="text-slate-700">{p.text}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-slate-100 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">All systems ranked</h3>
          <p className="text-xs text-slate-400">
            Best primer chosen for each finish · {rec.candidatesEvaluated} combinations scored · click a row for details
          </p>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">#</th>
              <th className="px-2 py-2">System</th>
              <th className="px-2 py-2">Hold</th>
              <th className="px-2 py-2">Finish $/gal</th>
              <th className="px-4 py-2">Weak point</th>
            </tr>
          </thead>
          <tbody>
            {rec.systems.map((s, i) => (
              <FragmentRow key={s.id} s={s} i={i} open={openRow === s.id} onToggle={() => setOpenRow(openRow === s.id ? null : s.id)} />
            ))}
          </tbody>
        </table>
        </div>
      </section>

      {rec.excluded.length > 0 && (
        <section className="text-sm">
          <button type="button" className="text-xs font-medium text-slate-500 hover:text-slate-700" onClick={() => setShowExcluded((v) => !v)}>
            {showExcluded ? '▾' : '▸'} {rec.excluded.length} products not considered
          </button>
          {showExcluded && (
            <ul className="mt-2 grid gap-1 text-xs text-slate-500 sm:grid-cols-2">
              {rec.excluded.map((e) => (
                <li key={e.productId}>
                  <span className="text-slate-700">{e.productName}</span>: {e.reason}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer font-medium">How is the hold score calculated?</summary>
        <div className="mt-2 space-y-1.5 leading-relaxed">
          <p>
            The hold score estimates how well a primer + finish system will perform on this job compared with an ideal
            system. It is <b>not a lab adhesion measurement</b>: it is computed from your compatibility rules and each
            product&apos;s datasheet ratings, so every number can be traced and tuned.
          </p>
          <p>
            <b>Gating factors</b> (adhesion to the surface or old paint, primer ↔ finish compatibility, application
            temperature, heat on vinyl): if one is weak, the whole system is capped near it, because a system is only as
            strong as its weakest link.
          </p>
          <p>
            <b>Performance factors</b> compare what the job needs (from substrate movement, temperature swing, sun,
            moisture, traffic and humidity) with the product&apos;s 1–5 ratings. Each level short costs about 22 points
            on that factor, and factors that matter more for the job weigh more.
          </p>
          <p>
            Edit the rules on the <Link className="text-brand-600 underline" href="/rules">Compatibility rules</Link> page and the
            product ratings on each product page.
          </p>
        </div>
      </details>
    </div>
  );
}

function weakPoint(s: SystemEvaluation): string {
  if (s.limitedBy) return FACTOR_SHORT[s.limitedBy];
  const weakest = s.factors.reduce((a, b) => (b.score < a.score ? b : a), s.factors[0]);
  return weakest && weakest.score < 100 ? `${FACTOR_SHORT[weakest.key]} (${weakest.score})` : '–';
}

function FragmentRow({ s, i, open, onToggle }: { s: SystemEvaluation; i: number; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={onToggle}>
        <td className="px-4 py-2 text-slate-400">{i + 1}</td>
        <td className="px-2 py-2">
          {s.primer && <span className="text-slate-500">{s.primer.name} → </span>}
          <span className="font-medium text-slate-800">{s.finish.name}</span>
          {(s.finish.isSample || s.primer?.isSample) && (
            <span className="ml-1.5">
              <Badge tone="amber">DEMO</Badge>
            </span>
          )}
          {s.space && s.space.verdict !== 'ok' && (
            <span className="ml-1.5">
              <Badge tone="amber">{s.space.verdict === 'after_hours_only' ? 'after hours' : 'verify'}</Badge>
            </span>
          )}
          {s.space && s.space.preferredCerts.length > 0 && (
            <span className="ml-1.5">
              <Badge tone="brand">{certLabel(s.space.preferredCerts[0])}</Badge>
            </span>
          )}
        </td>
        <td className="px-2 py-2">
          <ScorePill score={s.score} />
        </td>
        <td className="px-2 py-2 text-slate-600">{money(s.finish.pricePerGallon)}</td>
        <td className="px-4 py-2 text-xs text-slate-500">{weakPoint(s)}</td>
      </tr>
      {open && (
        <tr className="bg-slate-50/60">
          <td />
          <td colSpan={4} className="px-2 pb-3 pt-1">
            <div className="max-w-xl">
              <FactorRows factors={s.factors} detailed />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
