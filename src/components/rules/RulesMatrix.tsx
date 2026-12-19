'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { CHEMISTRY_INFO, existingLabel, SUBSTRATE_INFO } from '@/lib/domain/catalog';
import type { RuleRow } from '@/lib/db/queries';
import { CHEMISTRIES, EXISTING_RULE_TARGETS, SUBSTRATES, type Chemistry, type ExistingCoating, type Substrate } from '@/lib/domain/types';
import { Alert, apiFetch, Segmented, Spinner } from '../ui';

type Kind = 'substrate' | 'existing';

function cellClass(score: number) {
  if (score >= 88) return 'bg-emerald-200 text-emerald-950';
  if (score >= 75) return 'bg-emerald-100 text-emerald-900';
  if (score >= 55) return 'bg-amber-100 text-amber-900';
  if (score >= 30) return 'bg-orange-200 text-orange-950';
  return 'bg-red-300 text-red-950';
}

const LEGEND: [string, string][] = [
  ['90+', 'proven / standard practice'],
  ['75–89', 'good, minor caveats'],
  ['55–74', 'workable with care'],
  ['30–54', 'poor, not recommended'],
  ['< 30', 'known failure: incompatible'],
];

export function RulesMatrix({ rules }: { rules: RuleRow[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>('substrate');
  const [sel, setSel] = useState<{ target: string; chemistry: Chemistry } | null>(null);
  const [score, setScore] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const map = useMemo(() => new Map(rules.map((r) => [`${r.kind}|${r.target}|${r.chemistry}`, r])), [rules]);
  const targets: readonly string[] = kind === 'substrate' ? SUBSTRATES : EXISTING_RULE_TARGETS;
  const targetLabel = (t: string) => (kind === 'substrate' ? SUBSTRATE_INFO[t as Substrate].label : existingLabel(t as ExistingCoating).replace(/^Old /, ''));
  const selected = sel ? map.get(`${kind}|${sel.target}|${sel.chemistry}`) : undefined;
  const customCount = rules.filter((r) => r.isCustom).length;

  function open(target: string, chemistry: Chemistry) {
    const r = map.get(`${kind}|${target}|${chemistry}`);
    setSel({ target, chemistry });
    setScore(r?.score ?? 50);
    setNote(r?.note ?? '');
    setError(null);
  }

  async function send(method: 'PUT' | 'DELETE') {
    if (!sel) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/rules', { method, json: { kind, target: sel.target, chemistry: sel.chemistry, score, note: note || null } });
      router.refresh();
      if (method === 'DELETE' && selected) {
        setScore(selected.defaultScore);
        setNote(selected.defaultNote ?? '');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Compatibility rules</h1>
        <p className="max-w-3xl text-sm text-slate-500">
          How well each coating type holds as the first coat on a surface. These are the advisor&apos;s core knowledge: the
          defaults are general industry rules of thumb, so adjust them to match what you see on your jobs. Click a cell to edit it.
          {customCount > 0 && ` ${customCount} cell${customCount > 1 ? 's' : ''} customised.`}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="w-96 max-w-full">
          <Segmented<Kind>
            value={kind}
            onChange={(k) => {
              setKind(k);
              setSel(null);
            }}
            options={[
              { value: 'substrate', label: 'On bare substrate' },
              { value: 'existing', label: 'Over existing coating' },
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] text-slate-500">
          {LEGEND.map(([range, label], i) => (
            <span key={range} className="flex items-center gap-1">
              <span className={`inline-block rounded px-1.5 py-0.5 font-semibold ${cellClass([95, 80, 65, 40, 10][i])}`}>{range}</span>
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="card overflow-x-auto">
          <table className="text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-48 bg-white px-3 py-2 text-left text-[11px] font-semibold text-slate-500">
                  {kind === 'substrate' ? 'Substrate ↓ / first coat →' : 'Existing ↓ / new coat →'}
                </th>
                {CHEMISTRIES.map((c) => (
                  <th key={c} className="px-0.5 py-2 align-bottom" title={CHEMISTRY_INFO[c].label}>
                    <div className="mx-auto w-10 text-center text-[10px] font-semibold leading-tight text-slate-600">{CHEMISTRY_INFO[c].short}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {targets.map((t) => (
                <tr key={t} className="border-t border-slate-100">
                  <th className="sticky left-0 z-10 bg-white px-3 py-1 text-left text-[11px] font-medium leading-tight text-slate-700">{targetLabel(t)}</th>
                  {CHEMISTRIES.map((c) => {
                    const r = map.get(`${kind}|${t}|${c}`);
                    const isSel = sel?.target === t && sel.chemistry === c;
                    return (
                      <td key={c} className="p-0.5">
                        <button
                          type="button"
                          onClick={() => open(t, c)}
                          title={r?.note ?? undefined}
                          className={`relative h-7 w-10 rounded text-[11px] font-semibold ${cellClass(r?.score ?? 0)} ${
                            isSel ? 'ring-2 ring-brand-600 ring-offset-1' : 'hover:ring-1 hover:ring-slate-400'
                          }`}
                        >
                          {r?.score ?? '–'}
                          {r?.note && <span className="absolute top-0.5 right-0.5 h-1 w-1 rounded-full bg-current opacity-50" />}
                          {r?.isCustom && <span className="absolute bottom-0.5 left-0.5 h-1.5 w-1.5 rounded-full bg-brand-600" />}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-2 text-[11px] text-slate-400">Small dot = has a note · blue dot = customised by you</p>
        </div>

        <aside className="xl:sticky xl:top-4 xl:self-start">
          {sel && selected ? (
            <div className="card space-y-3 p-4">
              <div>
                <div className="label">Edit rule</div>
                <div className="text-sm font-semibold text-slate-900">
                  {CHEMISTRY_INFO[sel.chemistry].label}
                  <span className="font-normal text-slate-500"> {kind === 'substrate' ? 'directly on' : 'over old'} </span>
                  {targetLabel(sel.target)}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <input type="range" min={0} max={100} value={score} onChange={(e) => setScore(Number(e.target.value))} className="flex-1" />
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="input w-20"
                  value={score}
                  onChange={(e) => setScore(Math.max(0, Math.min(100, Math.round(Number(e.target.value)))))}
                />
              </div>
              <textarea className="input min-h-24" placeholder="Why? (shown to estimators)" value={note} onChange={(e) => setNote(e.target.value)} />
              <p className="text-xs text-slate-400">
                Default: {selected.defaultScore}
                {selected.defaultNote ? ` · “${selected.defaultNote}”` : ''}
              </p>
              {error && <Alert tone="error">{error}</Alert>}
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary flex-1" disabled={busy} onClick={() => send('PUT')}>
                  {busy && <Spinner />} Save
                </button>
                {selected.isCustom && (
                  <button type="button" className="btn" disabled={busy} onClick={() => send('DELETE')}>
                    Reset to default
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="card space-y-2 p-4 text-xs leading-relaxed text-slate-500">
              <p className="font-semibold text-slate-700">How the advisor uses this</p>
              <p>
                <b>On bare substrate:</b> score of the first coat (primer, or the finish if there is no primer) touching the surface.
                Product features can lift it (e.g. a tannin-blocking primer on cedar), except when the chemistry is incompatible (&lt; 30).
              </p>
              <p>
                <b>Over existing coating:</b> new coat over old, sound, dull paint. Glossy, chalking or peeling conditions lower it further.
              </p>
              <p>A weak first coat caps the whole system&apos;s hold score.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
