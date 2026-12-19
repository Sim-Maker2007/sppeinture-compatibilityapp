'use client';

import { useState } from 'react';
import {
  CHEMISTRY_INFO,
  CLIMATE_PRESETS,
  CONDITION_LABEL,
  existingLabel,
  HUMIDITY_LABEL,
  MOISTURE_LABEL,
  SHEEN_LABEL,
  SUBSTRATE_GROUPS,
  SUBSTRATE_INFO,
  SUN_LABEL,
  TRAFFIC_LABEL,
  climatePreset,
} from '@/lib/domain/catalog';
import {
  CHEMISTRIES,
  CONDITIONS,
  HUMIDITY_LEVELS,
  MOISTURE_LEVELS,
  SHEENS,
  SUBSTRATES,
  SUN_LEVELS,
  TRAFFIC_LEVELS,
  type ClimateInput,
  type ExistingCoating,
  type JobCriteria,
  type Location,
  type Substrate,
} from '@/lib/domain/types';
import { Alert, apiFetch, Field, Segmented, Spinner } from '../ui';

const COMMON_EXISTING: ExistingCoating[] = ['acrylic_latex', 'alkyd', 'elastomeric', 'acrylic_stain', 'oil_stain', 'factory_finish', 'unknown'];

function NumberInput({
  value,
  onChange,
  placeholder,
  step = 1,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  step?: number;
}) {
  return (
    <input
      type="number"
      className="input"
      step={step}
      value={value ?? ''}
      placeholder={placeholder}
      onChange={(e) => {
        const v = e.target.value;
        onChange(v === '' || Number.isNaN(Number(v)) ? null : Number(v));
      }}
    />
  );
}

function presetClimate(id: string): ClimateInput {
  const p = climatePreset(id)!;
  return { presetId: p.id, minTempC: p.minTempC, maxTempC: p.maxTempC, freezeThaw: p.freezeThaw, humidity: p.humidity };
}

export function JobForm({
  criteria: c,
  onChange,
  aiEnabled,
  onReset,
}: {
  criteria: JobCriteria;
  onChange: (c: JobCriteria) => void;
  aiEnabled: boolean;
  onReset: () => void;
}) {
  const [description, setDescription] = useState('');
  const [parsing, setParsing] = useState(false);
  const [assumptions, setAssumptions] = useState<string[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showClimate, setShowClimate] = useState(false);

  const upd = (patch: Partial<JobCriteria>) => onChange({ ...c, ...patch });
  const updClimate = (patch: Partial<ClimateInput>) => onChange({ ...c, climate: { ...c.climate, ...patch, presetId: null } });

  const setLocation = (location: Location) => {
    const next: JobCriteria = { ...c, location };
    if (!SUBSTRATE_INFO[c.substrate][location]) next.substrate = location === 'interior' ? 'drywall' : 'wood_softwood';
    if (location === 'interior' && c.climate.presetId !== 'interior') next.climate = presetClimate('interior');
    if (location === 'exterior' && c.climate.presetId === 'interior') next.climate = presetClimate('qc_south');
    onChange(next);
  };

  async function parse() {
    setParsing(true);
    setAiError(null);
    try {
      const res = await apiFetch<{ criteria: JobCriteria; assumptions: string[]; rejected: string[] }>('/api/ai/parse-job', {
        method: 'POST',
        json: { description, current: c },
      });
      onChange(res.criteria);
      setAssumptions(res.assumptions);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : String(e));
    } finally {
      setParsing(false);
    }
  }

  const substrates = SUBSTRATES.filter((s) => SUBSTRATE_INFO[s][c.location]);

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Describe the job</h2>
          <span className="text-[11px] text-slate-400">AI fills the form · EN / FR</span>
        </div>
        <textarea
          className="input min-h-24 resize-y"
          placeholder="e.g. Repeindre le revêtement de cèdre côté sud à Laval, vieille peinture à l'huile qui pèle, gris foncé, fin octobre, budget 55 $/gal"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!aiEnabled || parsing || description.trim().length < 5}
            onClick={parse}
          >
            {parsing && <Spinner />} Fill the form with AI
          </button>
          {!aiEnabled && <span className="text-xs text-slate-400">Set OPENROUTER_API_KEY to enable</span>}
        </div>
        {aiError && (
          <div className="mt-2">
            <Alert tone="error">{aiError}</Alert>
          </div>
        )}
        {assumptions.length > 0 && (
          <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600">
            <div className="mb-1 font-semibold text-slate-700">AI assumptions (check them):</div>
            <ul className="list-disc space-y-0.5 pl-4">
              {assumptions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Surface</h2>
          <button type="button" className="text-xs text-slate-400 hover:text-slate-600" onClick={onReset}>
            Reset
          </button>
        </div>
        <Segmented<Location>
          value={c.location}
          onChange={setLocation}
          options={[
            { value: 'exterior', label: 'Exterior' },
            { value: 'interior', label: 'Interior' },
          ]}
        />
        <Field label="Substrate">
          <select className="input" value={c.substrate} onChange={(e) => upd({ substrate: e.target.value as Substrate })}>
            {SUBSTRATE_GROUPS.map((g) => {
              const items = substrates.filter((s) => SUBSTRATE_INFO[s].group === g);
              if (!items.length) return null;
              return (
                <optgroup key={g} label={g}>
                  {items.map((s) => (
                    <option key={s} value={s}>
                      {SUBSTRATE_INFO[s].label}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </Field>
        <Field label="Existing coating">
          <select
            className="input"
            value={c.existingCoating}
            onChange={(e) => {
              const existingCoating = e.target.value as ExistingCoating;
              upd({ existingCoating, condition: existingCoating === 'none' ? 'sound' : c.condition });
            }}
          >
            <option value="none">{existingLabel('none')}</option>
            <optgroup label="Common">
              {COMMON_EXISTING.map((x) => (
                <option key={x} value={x}>
                  {existingLabel(x)}
                </option>
              ))}
            </optgroup>
            <optgroup label="Other">
              {CHEMISTRIES.filter((x) => !COMMON_EXISTING.includes(x)).map((x) => (
                <option key={x} value={x}>
                  Old {CHEMISTRY_INFO[x].label}
                </option>
              ))}
            </optgroup>
          </select>
        </Field>
        {c.existingCoating !== 'none' && (
          <Field label="Condition of existing coating">
            <select className="input" value={c.condition} onChange={(e) => upd({ condition: e.target.value as JobCriteria['condition'] })}>
              {CONDITIONS.map((x) => (
                <option key={x} value={x}>
                  {CONDITION_LABEL[x]}
                </option>
              ))}
            </select>
          </Field>
        )}
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="text-sm font-semibold text-slate-900">Conditions</h2>
        <Field label="Climate">
          <select
            className="input"
            value={c.climate.presetId ?? 'custom'}
            onChange={(e) => (e.target.value === 'custom' ? setShowClimate(true) : upd({ climate: presetClimate(e.target.value) }))}
          >
            {CLIMATE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            <option value="custom">Custom…</option>
          </select>
        </Field>
        <div className="text-xs text-slate-500">
          {c.climate.minTempC} °C to {c.climate.maxTempC} °C · {c.climate.freezeThaw ? 'freeze-thaw' : 'no freeze-thaw'} · humidity{' '}
          {HUMIDITY_LABEL[c.climate.humidity].toLowerCase()} ·{' '}
          <button type="button" className="text-brand-600 hover:underline" onClick={() => setShowClimate((v) => !v)}>
            {showClimate ? 'hide' : 'edit'}
          </button>
        </div>
        {showClimate && (
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5">
            <Field label="Min °C">
              <NumberInput value={c.climate.minTempC} onChange={(v) => updClimate({ minTempC: v ?? 0 })} />
            </Field>
            <Field label="Max °C">
              <NumberInput value={c.climate.maxTempC} onChange={(v) => updClimate({ maxTempC: v ?? 0 })} />
            </Field>
            <Field label="Humidity">
              <select className="input" value={c.climate.humidity} onChange={(e) => updClimate({ humidity: e.target.value as ClimateInput['humidity'] })}>
                {HUMIDITY_LEVELS.map((h) => (
                  <option key={h} value={h}>
                    {HUMIDITY_LABEL[h]}
                  </option>
                ))}
              </select>
            </Field>
            <label className="mt-5 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={c.climate.freezeThaw} onChange={(e) => updClimate({ freezeThaw: e.target.checked })} />
              Freeze-thaw
            </label>
          </div>
        )}
        {c.location === 'exterior' && (
          <Field label="Sun exposure">
            <Segmented
              value={c.sun}
              onChange={(sun) => upd({ sun })}
              options={SUN_LEVELS.map((s) => ({ value: s, label: SUN_LABEL[s].split(' (')[0] }))}
            />
          </Field>
        )}
        <Field label="Moisture">
          <select className="input" value={c.moisture} onChange={(e) => upd({ moisture: e.target.value as JobCriteria['moisture'] })}>
            {MOISTURE_LEVELS.map((m) => (
              <option key={m} value={m}>
                {MOISTURE_LABEL[m]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Wear / traffic">
          <select className="input" value={c.traffic} onChange={(e) => upd({ traffic: e.target.value as JobCriteria['traffic'] })}>
            {TRAFFIC_LEVELS.map((t) => (
              <option key={t} value={t}>
                {TRAFFIC_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={c.darkColor} onChange={(e) => upd({ darkColor: e.target.checked })} />
          Dark / high-heat colour
        </label>
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="text-sm font-semibold text-slate-900">Constraints</h2>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Application temp. °C" hint="On the day of the job">
            <NumberInput value={c.applicationTempC} onChange={(v) => upd({ applicationTempC: v })} placeholder="any" />
          </Field>
          <Field label="Max $ / gal" hint="Finish coat budget">
            <NumberInput value={c.budgetMaxPerGallon} onChange={(v) => upd({ budgetMaxPerGallon: v && v > 0 ? v : null })} placeholder="none" />
          </Field>
        </div>
        <Field label="Sheen">
          <select className="input" value={c.sheen ?? ''} onChange={(e) => upd({ sheen: (e.target.value || null) as JobCriteria['sheen'] })}>
            <option value="">Any</option>
            {SHEENS.map((s) => (
              <option key={s} value={s}>
                {SHEEN_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
      </section>
    </div>
  );
}
