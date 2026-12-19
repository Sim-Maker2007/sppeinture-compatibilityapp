'use client';

import { useEffect, useState } from 'react';
import type { ColorChoice } from '@/lib/domain/types';
import { apiFetch } from '../ui';

interface ColorHit extends ColorChoice {
  lrvSource: string | null;
}

const RISK_STYLE: Record<ColorChoice['vinylRisk'], string> = {
  low: 'bg-emerald-50 text-emerald-700',
  moderate: 'bg-amber-50 text-amber-800',
  high: 'bg-red-50 text-red-700',
};

function Swatch({ hex }: { hex: string | null }) {
  return <span className="inline-block h-5 w-5 shrink-0 rounded border border-slate-300" style={{ background: hex ?? 'transparent' }} />;
}

/** Pick the actual colour: its LRV drives heat build-up (dark colours on vinyl). */
export function ColorPicker({ value, onChange }: { value: ColorChoice | null; onChange: (c: ColorChoice | null) => void }) {
  const [q, setQ] = useState('');
  const [brand, setBrand] = useState('');
  const [hits, setHits] = useState<ColorHit[]>([]);

  useEffect(() => {
    if (q.trim().length < 2) return setHits([]);
    const t = setTimeout(() => {
      apiFetch<ColorHit[]>(`/api/colors?q=${encodeURIComponent(q)}${brand ? `&brand=${encodeURIComponent(brand)}` : ''}`)
        .then(setHits)
        .catch(() => setHits([]));
    }, 200);
    return () => clearTimeout(t);
  }, [q, brand]);

  if (value) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 text-sm">
        <Swatch hex={value.hex} />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate font-medium text-slate-800">
            {value.number} {value.name}
          </div>
          <div className="text-xs text-slate-500">
            {value.brand} · LRV {value.lrv}
            {value.peakWallTempC !== null && ` · ~${Math.round(value.peakWallTempC)} °C in full sun`}
          </div>
        </div>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${RISK_STYLE[value.vinylRisk]}`} title="Risk of warping vinyl siding">
          vinyl {value.vinylRisk}
        </span>
        <button type="button" className="text-slate-400 hover:text-slate-700" title="Remove colour" onClick={() => onChange(null)}>
          ✕
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="flex gap-2">
        <input className="input" placeholder="Colour name or number (e.g. SW 7015, OC-17)" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-24 shrink-0 px-2" value={brand} onChange={(e) => setBrand(e.target.value)} title="Brand">
          <option value="">All</option>
          <option value="Sherwin-Williams">SW</option>
          <option value="Benjamin Moore">BM</option>
          <option value="MF Paints">MF</option>
        </select>
      </div>
      {hits.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-slate-200 bg-white text-sm shadow-lg">
          {hits.map((h) => (
            <li key={`${h.brand}-${h.number}`}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-50"
                onClick={() => {
                  setQ('');
                  setHits([]);
                  onChange({ brand: h.brand, number: h.number, name: h.name, hex: h.hex, lrv: h.lrv, peakWallTempC: h.peakWallTempC, vinylRisk: h.vinylRisk });
                }}
              >
                <Swatch hex={h.hex} />
                <span className="min-w-0 flex-1 truncate">
                  {h.number} {h.name} <span className="text-xs text-slate-400">· {h.brand}</span>
                </span>
                <span className="text-xs text-slate-500">LRV {h.lrv}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
