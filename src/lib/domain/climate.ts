import type { ClimateInput, Humidity } from './types';

/**
 * Environment and Climate Change Canada climate normals (1981–2010), per
 * station, as delivered in the data package. Temperatures are monthly means:
 * the climate's "min" is the coldest month's average low and its "max" the
 * warmest month's average high (not record extremes).
 */

export interface ClimateStation {
  id: string;
  name: string;
  province: string;
  lat: number;
  lon: number;
  coldestMonthMeanMinC: number | null;
  warmestMonthMeanMaxC: number | null;
  tempSwingC: number | null;
  freezeThawDays: number | null;
  latexPaintDays: number | null;
  /** Months (1–12) when exterior latex painting is normally possible. */
  latexSeasonMonths: number[];
  /** Average of the 06:00 and 15:00 relative humidity, May–October. */
  paintingSeasonRhPct: number | null;
  lastSpringFrostDoy: number | null;
  firstFallFrostDoy: number | null;
  /** When this station doesn't measure humidity: the nearby station it was borrowed from. */
  humidityFrom?: string | null;
}

export interface ClimateMonth {
  month: number;
  meanMaxC: number | null;
  meanMinC: number | null;
  rh0600Pct: number | null;
  rh1500Pct: number | null;
  /** Mean minimum minus mean dew point: negative = morning dew is normal. */
  dawnMarginC: number | null;
  freezeThawDays: number | null;
  paintDaysLatex: number | null;
  paintDaysLowTempLatex: number | null;
  rainDays: number | null;
}

/** Freeze-thaw days per year above which the climate counts as freeze-thaw. */
const FREEZE_THAW_DAYS = 20;

export function humidityClass(rhPct: number | null | undefined): Humidity {
  if (rhPct === null || rhPct === undefined) return 'moderate';
  if (rhPct >= 72) return 'high';
  if (rhPct >= 65) return 'moderate';
  return 'low';
}

export function climateFromStation(s: ClimateStation): ClimateInput {
  return {
    presetId: null,
    stationId: s.id,
    minTempC: Math.round(s.coldestMonthMeanMinC ?? -15),
    maxTempC: Math.round(s.warmestMonthMeanMaxC ?? 26),
    freezeThaw: (s.freezeThawDays ?? 0) >= FREEZE_THAW_DAYS,
    humidity: humidityClass(s.paintingSeasonRhPct),
  };
}

/** Title-case an ECCC station name ("MONTREAL/PIERRE ELLIOTT TRUDEAU INTL A"). */
export function stationLabel(s: Pick<ClimateStation, 'name' | 'province'>): string {
  const name = s.name
    .toLowerCase()
    .replace(/\b([a-zà-ÿ])/g, (m) => m.toUpperCase())
    .replace(/\bIntl\b/g, 'Int’l')
    .replace(/\b(A|Cda)$/g, (m) => m.toUpperCase());
  return `${name}, ${s.province}`;
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Great-circle distance in km. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}
