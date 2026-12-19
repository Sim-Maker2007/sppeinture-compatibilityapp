import { z } from 'zod';
import { climatePreset } from './catalog';
import {
  CONDITIONS,
  EXISTING_COATINGS,
  HUMIDITY_LEVELS,
  LOCATIONS,
  MOISTURE_LEVELS,
  SHEENS,
  SUBSTRATES,
  SUN_LEVELS,
  TRAFFIC_LEVELS,
  type JobCriteria,
} from './types';

export const climateSchema = z.object({
  presetId: z.string().nullable(),
  minTempC: z.number().min(-60).max(40),
  maxTempC: z.number().min(-20).max(60),
  freezeThaw: z.boolean(),
  humidity: z.enum(HUMIDITY_LEVELS),
});

export const criteriaSchema = z.object({
  location: z.enum(LOCATIONS),
  substrate: z.enum(SUBSTRATES),
  existingCoating: z.enum(EXISTING_COATINGS),
  condition: z.enum(CONDITIONS),
  climate: climateSchema,
  sun: z.enum(SUN_LEVELS),
  moisture: z.enum(MOISTURE_LEVELS),
  traffic: z.enum(TRAFFIC_LEVELS),
  darkColor: z.boolean(),
  applicationTempC: z.number().min(-30).max(50).nullable(),
  budgetMaxPerGallon: z.number().positive().max(10000).nullable(),
  sheen: z.enum(SHEENS).nullable(),
  notes: z.string().max(4000),
}) satisfies z.ZodType<JobCriteria>;

const qc = climatePreset('qc_south')!;

export const DEFAULT_CRITERIA: JobCriteria = {
  location: 'exterior',
  substrate: 'wood_cedar',
  existingCoating: 'none',
  condition: 'sound',
  climate: {
    presetId: qc.id,
    minTempC: qc.minTempC,
    maxTempC: qc.maxTempC,
    freezeThaw: qc.freezeThaw,
    humidity: qc.humidity,
  },
  sun: 'full',
  moisture: 'occasional',
  traffic: 'low',
  darkColor: false,
  applicationTempC: 15,
  budgetMaxPerGallon: null,
  sheen: null,
  notes: '',
};

/**
 * Merge a partial (e.g. from the AI job parser) onto a base, field by field,
 * keeping only values that validate. Returns the merged criteria and the
 * list of field paths that were rejected.
 */
export function mergeCriteria(base: JobCriteria, partial: unknown): { criteria: JobCriteria; rejected: string[] } {
  const out: JobCriteria = structuredClone(base);
  const rejected: string[] = [];
  if (!partial || typeof partial !== 'object') return { criteria: out, rejected };
  const p = partial as Record<string, unknown>;
  const shape = criteriaSchema.shape;

  for (const key of Object.keys(shape) as (keyof JobCriteria)[]) {
    if (!(key in p) || key === 'climate') continue;
    const parsed = shape[key].safeParse(p[key]);
    if (parsed.success) (out as unknown as Record<string, unknown>)[key] = parsed.data;
    else rejected.push(key);
  }

  if (p.climate && typeof p.climate === 'object') {
    const c = p.climate as Record<string, unknown>;
    const preset = typeof c.presetId === 'string' ? climatePreset(c.presetId) : undefined;
    if (preset) {
      out.climate = {
        presetId: preset.id,
        minTempC: preset.minTempC,
        maxTempC: preset.maxTempC,
        freezeThaw: preset.freezeThaw,
        humidity: preset.humidity,
      };
    }
    const cs = climateSchema.shape;
    for (const key of ['minTempC', 'maxTempC', 'freezeThaw', 'humidity'] as const) {
      if (!(key in c)) continue;
      const parsed = cs[key].safeParse(c[key]);
      if (parsed.success) {
        (out.climate as unknown as Record<string, unknown>)[key] = parsed.data;
        if (preset && parsed.data !== preset[key]) out.climate.presetId = null;
      } else rejected.push(`climate.${key}`);
    }
  }

  if (out.existingCoating === 'none') out.condition = 'sound';
  return { criteria: out, rejected };
}
