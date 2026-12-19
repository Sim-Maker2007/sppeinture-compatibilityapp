'use client';

import { useEffect, useState } from 'react';
import { CLIMATE_PRESETS, climatePreset, HUMIDITY_LABEL } from '@/lib/domain/catalog';
import { climateFromStation, MONTHS, stationLabel, type ClimateMonth, type ClimateStation } from '@/lib/domain/climate';
import { climateFromPreset } from '@/lib/domain/criteria';
import type { JobCriteria } from '@/lib/domain/types';
import { apiFetch, Spinner } from '../ui';

type StationHit = ClimateStation & { distanceKm?: number };

/**
 * Where and when: a quick-pick region or any Environment Canada station
 * (search by name or "use my location"), plus the painting month, which fills
 * the expected temperature from the normals.
 */
export function ClimatePicker({
  criteria: c,
  onChange,
  stationsAvailable,
}: {
  criteria: JobCriteria;
  onChange: (c: JobCriteria) => void;
  stationsAvailable: boolean;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<StationHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [station, setStation] = useState<{ station: ClimateStation; months: ClimateMonth[] } | null>(null);
  const exterior = c.location === 'exterior';

  // Load the selected station's monthly normals.
  const stationId = c.climate.stationId;
  useEffect(() => {
    if (!stationsAvailable || !stationId) return setStation(null);
    if (station?.station.id === stationId) return;
    apiFetch<{ station: ClimateStation; months: ClimateMonth[] }>(`/api/climate/${stationId}`)
      .then(setStation)
      .catch(() => setStation(null));
  }, [stationId, stationsAvailable, station?.station.id]);

  useEffect(() => {
    if (q.trim().length < 2) return setHits([]);
    const t = setTimeout(() => {
      apiFetch<StationHit[]>(`/api/climate?q=${encodeURIComponent(q)}`).then(setHits).catch(() => setHits([]));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  /** Switch climate, then refresh the month temperature from the new station's normals. */
  async function applyClimate(climate: JobCriteria['climate']) {
    let detail: { station: ClimateStation; months: ClimateMonth[] } | null = null;
    if (stationsAvailable && climate.stationId) {
      detail = await apiFetch<{ station: ClimateStation; months: ClimateMonth[] }>(`/api/climate/${climate.stationId}`).catch(() => null);
      setStation(detail);
    }
    onChange({ ...c, climate, ...monthTemp(c.applicationMonth, detail?.months ?? null) });
  }

  function pickStation(s: ClimateStation) {
    setQ('');
    setHits([]);
    void applyClimate(climateFromStation(s));
  }

  function monthTemp(month: number | null, months: ClimateMonth[] | null): Partial<JobCriteria> {
    const m = months?.find((x) => x.month === month);
    return m?.meanMaxC != null ? { applicationTempC: Math.round(m.meanMaxC) } : {};
  }

  function useMyLocation() {
    setGeoError(null);
    if (!navigator.geolocation) return setGeoError('Location is not available in this browser.');
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const near = await apiFetch<StationHit[]>(`/api/climate?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`);
          if (near[0]) pickStation(near[0]);
        } finally {
          setBusy(false);
        }
      },
      () => {
        setBusy(false);
        setGeoError('Location permission was refused.');
      },
      { timeout: 10_000 },
    );
  }

  const month = station?.months.find((m) => m.month === c.applicationMonth);
  const presetValue = c.climate.presetId ?? (c.climate.stationId ? 'station' : 'custom');

  return (
    <div className="space-y-2">
      <span className="label">{exterior ? 'Location' : 'Climate'}</span>
      <select
        className="input"
        value={presetValue}
        onChange={(e) => {
          const p = climatePreset(e.target.value);
          if (p) void applyClimate(climateFromPreset(p));
        }}
      >
        {presetValue === 'station' && station && <option value="station">{stationLabel(station.station)}</option>}
        {presetValue === 'custom' && <option value="custom">Custom</option>}
        {CLIMATE_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>

      {stationsAvailable && exterior && (
        <div className="relative">
          <div className="flex gap-2">
            <input className="input" placeholder="…or find a town (e.g. Granby, Joliette)" value={q} onChange={(e) => setQ(e.target.value)} />
            <button type="button" className="btn shrink-0 px-2.5" title="Use my location (nearest weather station)" onClick={useMyLocation} disabled={busy}>
              {busy ? <Spinner /> : '📍'}
            </button>
          </div>
          {hits.length > 0 && (
            <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white text-sm shadow-lg">
              {hits.map((s) => (
                <li key={s.id}>
                  <button type="button" className="w-full px-3 py-1.5 text-left hover:bg-slate-50" onClick={() => pickStation(s)}>
                    {stationLabel(s)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {geoError && <p className="mt-1 text-xs text-amber-700">{geoError}</p>}
        </div>
      )}

      <div className="text-xs text-slate-500">
        Avg low {c.climate.minTempC} °C (coldest month) · avg high {c.climate.maxTempC} °C (warmest) ·{' '}
        {c.climate.freezeThaw ? `freeze-thaw${station?.station.freezeThawDays ? ` (~${Math.round(station.station.freezeThawDays)} days/yr)` : ''}` : 'no freeze-thaw'} ·
        humidity {HUMIDITY_LABEL[c.climate.humidity].toLowerCase()}
        {station?.station.humidityFrom && c.climate.stationId === station.station.id && (
          <span className="text-slate-400"> (humidity from {station.station.humidityFrom.toLowerCase()})</span>
        )}
      </div>

      {exterior && (
        <label className="block">
          <span className="label">Painting month</span>
          <select
            className="input"
            value={c.applicationMonth ?? ''}
            onChange={(e) => {
              const applicationMonth = e.target.value ? Number(e.target.value) : null;
              onChange({ ...c, applicationMonth, ...monthTemp(applicationMonth, station?.months ?? null) });
            }}
          >
            <option value="">Not decided</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
                {station?.station.latexSeasonMonths.includes(i + 1) ? ' · latex season' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {month && (
        <div className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
          {MONTHS[month.month - 1]}: avg high {Math.round(month.meanMaxC ?? 0)} °C, low {Math.round(month.meanMinC ?? 0)} °C
          {month.paintDaysLatex !== null && ` · ~${Math.round(month.paintDaysLatex)} days warm enough for standard latex`}
          {month.dawnMarginC !== null && month.dawnMarginC <= 0.5 && ' · morning dew likely'}
          <span className="block text-slate-400">Application temperature set from these normals; adjust it if you know better.</span>
        </div>
      )}
    </div>
  );
}
