import { z } from 'zod';
import { CATEGORIES, CHEMISTRIES, FEATURES, RATING_KEYS, SHEENS, SUBSTRATES, type Product } from './types';

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => (v ? v : null));

const optNum = (min: number, max: number) => z.number().min(min).max(max).nullable();

const rating = z.number().min(1).max(5);

export const productInputSchema = z.object({
  brand: z.string().trim().min(1, 'Brand is required').max(100),
  name: z.string().trim().min(1, 'Name is required').max(200),
  productLine: optText(200),
  code: optText(100),
  category: z.enum(CATEGORIES),
  chemistry: z.enum(CHEMISTRIES),
  interior: z.boolean(),
  exterior: z.boolean(),
  sheens: z.array(z.enum(SHEENS)),
  pricePerGallon: optNum(0, 10000),
  coverageSqftPerGal: optNum(0, 5000),
  volumeSolidsPct: optNum(0, 100),
  vocGL: optNum(0, 1000),
  minAppTempC: optNum(-40, 40),
  maxAppTempC: optNum(0, 70),
  recoatHours: optNum(0, 1000),
  features: z.array(z.enum(FEATURES)),
  ratings: z.object(Object.fromEntries(RATING_KEYS.map((k) => [k, rating.optional()])) as Record<(typeof RATING_KEYS)[number], z.ZodOptional<typeof rating>>),
  approvedSubstrates: z.array(z.enum(SUBSTRATES)),
  excludedSubstrates: z.array(z.enum(SUBSTRATES)),
  notes: optText(5000),
  datasheetUrl: optText(2000),
  active: z.boolean(),
});

export type ProductInput = z.infer<typeof productInputSchema>;

export const EMPTY_PRODUCT_INPUT: ProductInput = {
  brand: '',
  name: '',
  productLine: null,
  code: null,
  category: 'finish',
  chemistry: 'acrylic_latex',
  interior: false,
  exterior: true,
  sheens: [],
  pricePerGallon: null,
  coverageSqftPerGal: null,
  volumeSolidsPct: null,
  vocGL: null,
  minAppTempC: null,
  maxAppTempC: null,
  recoatHours: null,
  features: [],
  ratings: {},
  approvedSubstrates: [],
  excludedSubstrates: [],
  notes: null,
  datasheetUrl: null,
  active: true,
};

export function productToInput(p: Product): ProductInput {
  return {
    brand: p.brand,
    name: p.name,
    productLine: p.productLine,
    code: p.code,
    category: p.category,
    chemistry: p.chemistry,
    interior: p.interior,
    exterior: p.exterior,
    sheens: p.sheens,
    pricePerGallon: p.pricePerGallon,
    coverageSqftPerGal: p.coverageSqftPerGal,
    volumeSolidsPct: p.volumeSolidsPct,
    vocGL: p.vocGL,
    minAppTempC: p.minAppTempC,
    maxAppTempC: p.maxAppTempC,
    recoatHours: p.recoatHours,
    features: p.features,
    ratings: p.ratings,
    approvedSubstrates: p.approvedSubstrates,
    excludedSubstrates: p.excludedSubstrates,
    notes: p.notes,
    datasheetUrl: p.datasheetUrl,
    active: p.active,
  };
}

/**
 * Leniently turn an AI-extracted draft into a valid ProductInput: every field
 * that validates is kept, the rest fall back to empty values and are listed
 * so the user knows to fill them in.
 */
export function sanitizeProductDraft(raw: unknown): { input: ProductInput; rejected: string[] } {
  const out: ProductInput = structuredClone(EMPTY_PRODUCT_INPUT);
  const rejected: string[] = [];
  if (!raw || typeof raw !== 'object') return { input: out, rejected: ['everything'] };
  const r = raw as Record<string, unknown>;
  const shape = productInputSchema.shape;

  for (const key of Object.keys(shape) as (keyof ProductInput)[]) {
    if (!(key in r) || r[key] === undefined) continue;
    let value = r[key];
    // Arrays: keep the valid members only.
    if (key === 'sheens' || key === 'features' || key === 'approvedSubstrates' || key === 'excludedSubstrates') {
      const allowed = new Set<string>(key === 'sheens' ? SHEENS : key === 'features' ? FEATURES : SUBSTRATES);
      if (Array.isArray(value)) {
        const ok = value.filter((v) => typeof v === 'string' && allowed.has(v));
        if (ok.length < value.length) rejected.push(`${key} (some values)`);
        value = ok;
      }
    }
    if (key === 'ratings' && value && typeof value === 'object') {
      const ratings: Record<string, number> = {};
      for (const k of RATING_KEYS) {
        const v = (value as Record<string, unknown>)[k];
        if (typeof v === 'number' && v >= 1 && v <= 5) ratings[k] = Math.round(v * 2) / 2;
      }
      value = ratings;
    }
    const parsed = shape[key].safeParse(value);
    if (parsed.success) (out as unknown as Record<string, unknown>)[key] = parsed.data;
    else rejected.push(key);
  }
  return { input: out, rejected };
}

/** Fill only the empty fields of `current` from `draft` (e.g. AI reading of a datasheet). */
export function fillEmptyFields(
  current: ProductInput,
  draft: ProductInput,
  opts: { identity?: boolean } = {},
): { input: ProductInput; filled: string[] } {
  const out: ProductInput = { ...current, ratings: { ...current.ratings } };
  const filled: string[] = [];
  // identity: also take category, chemistry and interior/exterior from the draft
  // (used for inactive products whose import lacked them; they stay inactive until reviewed).
  if (opts.identity) {
    for (const key of ['category', 'chemistry', 'interior', 'exterior'] as const) {
      if (draft[key] !== current[key]) {
        (out as Record<string, unknown>)[key] = draft[key];
        filled.push(key);
      }
    }
    if (!out.interior && !out.exterior) {
      out.interior = current.interior;
      out.exterior = current.exterior;
    }
  }
  const empty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
  const fillable: (keyof ProductInput)[] = [
    'productLine',
    'code',
    'sheens',
    'coverageSqftPerGal',
    'volumeSolidsPct',
    'vocGL',
    'minAppTempC',
    'maxAppTempC',
    'recoatHours',
    'features',
    'approvedSubstrates',
    'excludedSubstrates',
    'notes',
  ];
  for (const key of fillable) {
    if (empty(out[key]) && !empty(draft[key])) {
      (out as Record<string, unknown>)[key] = draft[key];
      filled.push(key);
    }
  }
  for (const k of RATING_KEYS) {
    if (out.ratings[k] === undefined && draft.ratings[k] !== undefined) {
      out.ratings[k] = draft.ratings[k];
      filled.push(`ratings.${k}`);
    }
  }
  return { input: out, filled };
}
