import { CHEMISTRY_INFO, FEATURE_INFO, MOISTURE_LABEL, SUBSTRATE_INFO, SUN_LABEL, TRAFFIC_LABEL } from '../domain/catalog';
import {
  DEFAULT_EXISTING_RULES,
  DEFAULT_SUBSTRATE_RULES,
  FEATURE_BOOSTS,
  INCOMPATIBLE_BELOW,
  type RuleCell,
} from '../domain/rules-seed';
import type {
  Chemistry,
  ExistingCoating,
  ExistingRuleTarget,
  JobCriteria,
  ManufacturerSystem,
  Product,
  Ratings,
  Sheen,
  Substrate,
} from '../domain/types';
import { RATING_KEYS } from '../domain/types';
import { finishPurpose, productPurpose, purposeFits } from '../domain/purpose';

/**
 * HOLD SCORE
 * ----------
 * A 0–100 estimate of how well a coating SYSTEM (optional primer + finish)
 * will perform for a given job, relative to an ideal system. It combines:
 *   - gating factors (adhesion, primer↔finish compatibility, application
 *     temperature, heat on vinyl): if one of these is bad the system fails
 *     no matter how good the rest is, so it caps the score;
 *   - performance factors (flexibility, UV, moisture, wear, mildew,
 *     breathability): job requirement (1–5) vs product rating (1–5).
 * Everything is deterministic and explainable: the AI layer never invents
 * these numbers, it only explains them.
 */

export type FactorKey =
  | 'adhesion'
  | 'intercoat'
  | 'flexibility'
  | 'uv'
  | 'moisture'
  | 'abrasion'
  | 'mildew'
  | 'breathability'
  | 'application'
  | 'heat'
  | 'purpose';

export const FACTOR_LABEL: Record<FactorKey, string> = {
  adhesion: 'Adhesion',
  intercoat: 'Primer ↔ finish',
  flexibility: 'Flexibility vs movement',
  uv: 'UV / sun',
  moisture: 'Moisture',
  abrasion: 'Wear / traffic',
  mildew: 'Mildew',
  breathability: 'Breathability',
  application: 'Application temp.',
  heat: 'Heat on vinyl',
  purpose: 'Made for this surface',
};

/** How each factor is phrased when explaining a difference between two systems. */
export const FACTOR_REASON: Record<FactorKey, string> = {
  adhesion: 'adhesion to the surface',
  intercoat: 'primer/finish compatibility',
  flexibility: 'substrate expansion & movement (flexibility)',
  uv: 'sun exposure (UV resistance)',
  moisture: 'moisture exposure',
  abrasion: 'wear & traffic',
  mildew: 'mildew / humidity',
  breathability: 'breathability (trapped moisture)',
  application: 'application temperature',
  heat: 'heat build-up on vinyl',
  purpose: 'a finish made for another kind of surface',
};

const BASE_WEIGHT: Record<FactorKey, number> = {
  adhesion: 28,
  intercoat: 10,
  flexibility: 14,
  uv: 16,
  moisture: 12,
  abrasion: 8,
  mildew: 6,
  breathability: 6,
  application: 8,
  heat: 8,
  purpose: 10,
};

/** A finish made for another kind of surface (wood stain on steel, masonry coating on wood). */
const FINISH_PURPOSE_SCORE = 55;

/** Points lost per rating level below what the job requires. */
export const POINTS_PER_LEVEL = 22;
/** Gating factor below this caps the overall score at factor + GATING_MARGIN. */
const GATING_THRESHOLD = 75;
const GATING_MARGIN = 10;
/** Performance factor below this caps the overall score at factor + PERF_MARGIN. */
const PERF_THRESHOLD = 50;
const PERF_MARGIN = 25;
const PEELING_CAP = 80;
/** Seasonal temperature swing (°C, monthly means) for the "more movement" adjustments. */
const SWING_HIGH = 38;
const SWING_MID = 32;

/** Dark / heat-absorbing colour: from the chosen colour's LRV when there is one, else the checkbox. */
export function isDarkColor(c: JobCriteria): boolean {
  return c.color ? c.color.vinylRisk !== 'low' : c.darkColor;
}

/** Assumed minimum application temperature when a datasheet value is missing. */
const DEFAULT_MIN_APP_TEMP = 10;

export interface RuleSet {
  substrate: Record<Substrate, Record<Chemistry, RuleCell>>;
  existing: Record<ExistingRuleTarget, Record<Chemistry, RuleCell>>;
}

export const DEFAULT_RULES: RuleSet = {
  substrate: DEFAULT_SUBSTRATE_RULES,
  existing: DEFAULT_EXISTING_RULES,
};

export interface Factor {
  key: FactorKey;
  label: string;
  score: number;
  weight: number;
  gating: boolean;
  /** For performance factors: job requirement and system rating on the 1–5 scale. */
  required?: number;
  actual?: number;
  note: string | null;
  /** Where the finish's rating comes from (published test, tier estimate…). */
  evidence?: string;
}

export interface Requirements {
  flexibility: number;
  uv: number | null;
  moisture: number;
  abrasion: number;
  mildew: number;
  breathability: number | null;
  tempSwing: number;
}

export interface SystemEvaluation {
  id: string;
  finish: Product;
  primer: Product | null;
  /** Final hold score 0–100. */
  score: number;
  /** Weighted average before weakest-link caps. */
  weightedScore: number;
  limitedBy: FactorKey | null;
  limitReason: string | null;
  /** What the finish's datasheet says to prime this substrate with. */
  manufacturerAdvice: string | null;
  /** Sheens offered by other datasheets of the same product (grouped in the results). */
  otherSheens?: Sheen[];
  /** Occupied-space check, when the job names a space. */
  space?: SystemSpace;
  factors: Factor[];
  notes: string[];
  warnings: string[];
}

export interface SystemSpace {
  /** Worst verdict of the system's coats (not-suitable products are already removed). */
  verdict: 'ok' | 'after_hours_only' | 'verify';
  notes: string[];
  /** Certifications the finish holds that this kind of space prefers. */
  preferredCerts: string[];
  /** Longest estimated ventilation time before re-occupancy, in hours. */
  reoccupancyHours: number | null;
}

/**
 * Material cost per gallon of finish, counting one coat of primer for two
 * coats of finish. Null when the finish price is unknown.
 */
export function systemCost(s: Pick<SystemEvaluation, 'finish' | 'primer'>): number | null {
  if (s.finish.pricePerGallon === null) return null;
  const primer = s.primer?.pricePerGallon ?? 0;
  return Math.round((s.finish.pricePerGallon + primer / 2) * 100) / 100;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

export function resolveRatings(p: Product): Ratings {
  const base = CHEMISTRY_INFO[p.chemistry].baseline;
  const out = { ...base };
  for (const k of RATING_KEYS) {
    const v = p.ratings?.[k];
    if (typeof v === 'number' && v >= 1 && v <= 5) out[k] = v;
  }
  return out;
}

export function computeRequirements(c: JobCriteria): Requirements {
  const sub = SUBSTRATE_INFO[c.substrate];
  const exterior = c.location === 'exterior';
  const tempSwing = exterior ? c.climate.maxTempC - c.climate.minTempC : 10;

  let flex = sub.movement;
  if (exterior) {
    // Swing = warmest month's average high − coldest month's average low
    // (Montréal ≈ 40 °C, Toronto ≈ 36, Halifax ≈ 34, St. John's ≈ 29).
    if (tempSwing >= SWING_HIGH) flex += 1;
    else if (tempSwing >= SWING_MID) flex += 0.5;
    if (isDarkColor(c)) flex += 0.5;
  } else {
    flex -= 0.5;
  }

  const uv = exterior ? { shade: 2, partial: 3.5, full: 4.5 }[c.sun] : null;

  let moisture = { dry: 1, occasional: 2.5, frequent: 4, immersion: 5 }[c.moisture];
  if (exterior && c.climate.freezeThaw) moisture += 0.5;
  moisture = Math.max(moisture, sub.moistureFloor ?? 0);

  const abrasion = Math.max({ low: 1.5, moderate: 3, high: 4.5 }[c.traffic], sub.abrasionFloor ?? 0);

  let mildew = { low: 2, moderate: 3, high: 4 }[c.climate.humidity];
  if ((exterior && c.sun === 'shade') || c.moisture === 'frequent') mildew += 0.5;

  let breathability: number | null = null;
  if (exterior && sub.masonry) breathability = c.climate.freezeThaw ? 4 : 3;
  else if (exterior && sub.wood) breathability = 3;

  return {
    flexibility: clamp(flex, 1, 5),
    uv,
    moisture: clamp(moisture, 1, 5),
    abrasion: clamp(abrasion, 1, 5),
    mildew: clamp(mildew, 1, 5),
    breathability,
    tempSwing,
  };
}

export function lookupSubstrate(rules: RuleSet, substrate: Substrate, chem: Chemistry): RuleCell {
  return rules.substrate[substrate]?.[chem] ?? DEFAULT_SUBSTRATE_RULES[substrate][chem];
}

export function lookupExisting(rules: RuleSet, existing: Exclude<ExistingCoating, 'none'>, chem: Chemistry): RuleCell {
  if (existing === 'unknown') {
    const latex = lookupExisting(rules, 'acrylic_latex', chem);
    const oil = lookupExisting(rules, 'alkyd', chem);
    const worst = latex.score <= oil.score ? latex : oil;
    return {
      score: worst.score,
      note: 'Unknown old paint: scored as the worse of latex or oil. Identify it with the alcohol test.',
    };
  }
  return rules.existing[existing]?.[chem] ?? DEFAULT_EXISTING_RULES[existing][chem];
}

function substrateAdhesion(c: JobCriteria, layer: Product, rules: RuleSet): { score: number; notes: string[] } {
  const cell = lookupSubstrate(rules, c.substrate, layer.chemistry);
  let score = cell.score;
  const notes: string[] = cell.note ? [cell.note] : [];

  if (score >= INCOMPATIBLE_BELOW) {
    const boosts = FEATURE_BOOSTS[c.substrate] ?? {};
    for (const f of layer.features) {
      const b = boosts[f];
      if (b !== undefined && b > score) {
        score = b;
        notes.push(`${FEATURE_INFO[f].label} formula suits ${SUBSTRATE_INFO[c.substrate].label.toLowerCase()}.`);
      }
    }
  }

  return { score, notes };
}

/**
 * A substrate the datasheet lists as recommended earns a small bonus.
 * Not being listed is neutral: lists parsed from datasheets are often partial.
 * Explicit "do not use on" exclusions are handled in evaluateSystem.
 */
function datasheetFit(c: JobCriteria, layer: Product, score: number): number {
  return layer.approvedSubstrates.includes(c.substrate) ? Math.min(98, score + 3) : score;
}

/** Points off when a first coat named for metal / masonry / wood goes on another kind of surface. */
const PURPOSE_PENALTY = 20;

/** Hard ceiling when a datasheet says "do not use on" the job's substrate. */
const EXCLUDED_CAP = 15;

/**
 * The finish datasheet's own system for this substrate.
 * - `binding`: a system the engine may reward: one written for this substrate,
 *   a general one when the datasheet lists the substrate, or "self-priming" on
 *   a listed substrate.
 * - `advice`: what to tell the painter (may come from a general instruction).
 */
export function manufacturerSystem(finish: Product, substrate: Substrate): { binding: ManufacturerSystem | null; advice: ManufacturerSystem | null } {
  const exact = finish.systems.find((s) => s.substrate === substrate) ?? null;
  const general = finish.systems.find((s) => s.substrate === 'any') ?? null;
  const listed = finish.approvedSubstrates.includes(substrate);
  let binding = exact ?? (listed ? general : null);
  if (!binding && listed && finish.features.includes('self_priming')) {
    binding = { substrate, primerId: null, primerText: null, selfPriming: true };
  }
  return { binding, advice: exact ?? general };
}

/** How well a product holds as the first coat for this job (used to shortlist primers). */
export function firstCoatScore(c: JobCriteria, product: Product, rules: RuleSet = DEFAULT_RULES): number {
  if (product.excludedSubstrates.includes(c.substrate)) return 0;
  return adhesionFactor(c, product, rules).score;
}

function adhesionFactor(c: JobCriteria, first: Product, rules: RuleSet): Factor {
  if (c.existingCoating === 'none') {
    const { score: base, notes } = substrateAdhesion(c, first, rules);
    const score = datasheetFit(c, first, base);
    return {
      key: 'adhesion',
      label: 'Adhesion to substrate',
      score: clamp(Math.round(score), 0, 100),
      weight: BASE_WEIGHT.adhesion,
      gating: true,
      note: notes.join(' ') || null,
    };
  }

  const cell = lookupExisting(rules, c.existingCoating, first.chemistry);
  let score = cell.score;
  const notes: string[] = cell.note ? [cell.note] : [];
  const has = (f: Product['features'][number]) => first.features.includes(f);

  if (c.condition === 'glossy') {
    const bonds = has('bonding') || first.chemistry === 'bonding_acrylic' || first.chemistry === 'shellac';
    if (!bonds) {
      score -= 20;
      notes.push('Glossy surface: even after scuff-sanding, a bonding primer is the safer route.');
    }
  } else if (c.condition === 'chalking') {
    const binds = has('chalk_binding') || first.chemistry === 'alkyd' || first.chemistry === 'waterborne_alkyd';
    score -= binds ? 5 : 20;
    if (!binds) notes.push('Residual chalk weakens adhesion: use a chalk-binding or oil-based primer.');
  } else if (c.condition === 'peeling') {
    score -= 10;
    const bare = substrateAdhesion(c, first, rules);
    if (bare.score < score) {
      score = bare.score;
      notes.push('Scraped areas expose bare substrate:', ...bare.notes);
    }
  }
  const lift = first.features.includes('strong_solvents') ? liftCap(c.existingCoating) : null;
  if (lift !== null && score > lift) {
    score = lift;
    notes.push(
      `${first.name} contains strong solvents (safety data sheet) that can lift or wrinkle old ${c.existingCoating === 'unknown' ? 'latex or oil' : CHEMISTRY_INFO[c.existingCoating as Chemistry].label.toLowerCase()} paint: test a hidden spot first (solvent rub).`,
    );
  }
  score = datasheetFit(c, first, score);

  return {
    key: 'adhesion',
    label: 'Adhesion over existing coat',
    score: clamp(Math.round(score), 0, 100),
    weight: BASE_WEIGHT.adhesion,
    gating: true,
    note: notes.join(' ') || null,
  };
}

/** One-part films that strong solvents (xylene, ketones) can soften, lift or wrinkle. */
const SOLVENT_SENSITIVE: ReadonlySet<Chemistry> = new Set<Chemistry>([
  'acrylic_latex',
  'vinyl_acrylic',
  'bonding_acrylic',
  'elastomeric',
  'acrylic_stain',
  'oil_stain',
  'alkyd',
  'waterborne_alkyd',
]);
const LIFT_OVER_LATEX = 50;
const LIFT_OVER_ALKYD = 65;
const LIFT_OVER_PRIMER = 55;

function liftCap(existing: ExistingCoating): number | null {
  if (existing === 'none' || existing === 'factory_finish') return null;
  if (existing === 'unknown') return LIFT_OVER_LATEX;
  if (!SOLVENT_SENSITIVE.has(existing)) return null;
  return existing === 'alkyd' || existing === 'waterborne_alkyd' || existing === 'oil_stain' ? LIFT_OVER_ALKYD : LIFT_OVER_LATEX;
}

/** Compatibility of the finish coat over the primer of the system. */
export function topcoatOverPrimer(primer: Product, finish: Product): RuleCell {
  const p = primer.chemistry;
  const f = finish.chemistry;
  const twoK = (x: Chemistry) => x === 'epoxy_2k' || x === 'polyurethane_2k';
  let cell: RuleCell;

  if (f === 'oil_stain') cell = { score: 15, note: 'Penetrating stains must go on bare wood, not over a primer.' };
  else if (f === 'silicate')
    cell =
      p === 'silicate'
        ? { score: 92, note: null }
        : { score: 25, note: 'Silicate paints need bare mineral substrate or a silicate primer.' };
  else if (twoK(f) && !twoK(p))
    cell = { score: 40, note: '2-part solvent topcoats can lift 1-part primers: use the primer from the same system.' };
  else if (f === 'alkyd' && p === 'elastomeric') cell = { score: 25, note: null };
  else if (f === 'elastomeric' && (p === 'alkyd' || p === 'waterborne_alkyd'))
    cell = { score: 70, note: 'Elastomerics usually call for a masonry/acrylic primer, not an alkyd.' };
  else if (f === 'alkyd' && (p === 'acrylic_latex' || p === 'vinyl_acrylic' || p === 'bonding_acrylic'))
    cell = { score: 82, note: 'Alkyd over an acrylic primer works, but the stiffer alkyd may check with time.' };
  else cell = { score: 92, note: null };

  // Strong solvents in the finish (safety data sheet) over a 1-part primer that isn't
  // from the same solvent system: lifting / wrinkling risk unless the datasheet pairs them.
  const paired = finish.systems.some((s) => s.primerId === primer.id);
  if (
    finish.features.includes('strong_solvents') &&
    !primer.features.includes('strong_solvents') &&
    SOLVENT_SENSITIVE.has(p) &&
    !paired &&
    cell.score > LIFT_OVER_PRIMER
  ) {
    cell = {
      score: LIFT_OVER_PRIMER,
      note: `${finish.name} contains strong solvents (safety data sheet) that can lift or wrinkle a ${CHEMISTRY_INFO[p].label.toLowerCase()} primer: use a primer from the same solvent system, or the one its datasheet names.`,
    };
  }

  if (cell.score >= 80 && primer.brand.trim().toLowerCase() === finish.brand.trim().toLowerCase()) {
    cell = { score: Math.min(95, cell.score + 2), note: cell.note ?? 'Same-brand system.' };
  }
  return cell;
}

function perfFactor(key: FactorKey, required: number, actual: number, note: string | null): Factor {
  const deficit = Math.max(0, required - actual);
  const score = clamp(Math.round(100 - deficit * POINTS_PER_LEVEL), 5, 100);
  return {
    key,
    label: FACTOR_LABEL[key],
    score,
    weight: round1(BASE_WEIGHT[key] * clamp(required / 3, 0.4, 1.6)),
    gating: false,
    required: round1(required),
    actual: round1(actual),
    note: deficit > 0 ? note : null,
  };
}

function applicationFactor(c: JobCriteria, layers: Product[]): Factor | null {
  if (c.applicationTempC === null) return null;
  const t = c.applicationTempC;
  let minApp = -Infinity;
  let minBy: Product | null = null;
  let assumed = false;
  for (const l of layers) {
    const m = l.minAppTempC ?? DEFAULT_MIN_APP_TEMP;
    if (l.minAppTempC === null) assumed = true;
    if (m > minApp) {
      minApp = m;
      minBy = l;
    }
  }
  const maxApps = layers.map((l) => l.maxAppTempC).filter((v): v is number => v !== null);
  const maxApp = maxApps.length ? Math.min(...maxApps) : null;

  let score = 100;
  let note: string | null = null;
  const src = assumed ? ' (typical value assumed: not on file)' : '';
  if (t < minApp) {
    score = 20;
    note = `${t} °C is below the ${minApp} °C minimum of ${minBy?.name}${src}: the film won't form properly.`;
  } else if (t < minApp + 3) {
    score = 70;
    note = `Within 3 °C of the ${minApp} °C minimum of ${minBy?.name}${src}: watch overnight lows and dew point.`;
  } else if (maxApp !== null && t > maxApp) {
    score = 60;
    note = `Above the ${maxApp} °C maximum application temperature.`;
  }
  return { key: 'application', label: FACTOR_LABEL.application, score, weight: BASE_WEIGHT.application, gating: true, note };
}

/**
 * Heat build-up on vinyl / PVC. Rigid PVC starts to distort around 65–71 °C;
 * dark colours in full sun get there. A vinyl-safe product only helps if the
 * colour is in the manufacturer's vinyl-safe palette.
 */
function heatFactor(c: JobCriteria, finish: Product): Factor {
  const safe = finish.features.includes('vinyl_safe');
  let score: number;
  let note: string | null;
  if (c.color) {
    const k = c.color;
    const temp = k.peakWallTempC !== null ? `, about ${Math.round(k.peakWallTempC)} °C on the surface in full sun on a 32 °C day` : '';
    const what = `${k.number} ${k.name} (LRV ${k.lrv}${temp})`;
    if (k.vinylRisk === 'low') {
      score = 100;
      note = null;
    } else if (safe) {
      score = k.vinylRisk === 'high' ? 80 : 95;
      note = `${what}: only if this colour is in ${finish.brand}'s vinyl-safe palette.`;
    } else {
      score = k.vinylRisk === 'high' ? 30 : 60;
      note = `${what}: ${k.vinylRisk} risk of warping vinyl without a vinyl-safe formula. Pick a lighter colour or a vinyl-safe product.`;
    }
  } else if (c.darkColor) {
    score = safe ? 85 : 35;
    note = safe
      ? "Dark colour: use a colour from the manufacturer's vinyl-safe palette."
      : 'Dark colour without a vinyl-safe formula: heat build-up can warp the siding.';
  } else {
    score = safe ? 100 : 85;
    note = safe ? null : 'Not flagged vinyl-safe: stay as light as or lighter than the original colour.';
  }
  return { key: 'heat', label: FACTOR_LABEL.heat, score, weight: BASE_WEIGHT.heat, gating: true, note };
}

export function evaluateSystem(
  c: JobCriteria,
  finish: Product,
  primer: Product | null,
  rules: RuleSet = DEFAULT_RULES,
  req: Requirements = computeRequirements(c),
): SystemEvaluation {
  const factors: Factor[] = [];
  const warnings: string[] = [];
  const caps: { key: FactorKey; cap: number; reason: string }[] = [];
  const first = primer ?? finish;
  const fR = resolveRatings(finish);
  const pR = primer ? resolveRatings(primer) : null;
  const exterior = c.location === 'exterior';

  // 1. Adhesion of the first coat (to the substrate or the old paint)
  const adhesion = adhesionFactor(c, first, rules);
  const addNote = (f: Factor, note: string) => (f.note = [f.note, note].filter(Boolean).join(' '));

  // The finish manufacturer's own system for this substrate (new work only).
  const ms = c.existingCoating === 'none' ? manufacturerSystem(finish, c.substrate) : null;
  const system = ms?.binding ?? null;
  const manufacturerAdvice = ms?.advice
    ? ms.advice.selfPriming
      ? `Self-priming${ms.advice.substrate === 'any' ? '' : ' on this substrate'} (no separate primer needed).`
      : ms.advice.primerText
    : null;
  if (system) {
    const specified = primer ? !!system.primerId && system.primerId === primer.id : system.selfPriming;
    // The manufacturer's word raises confidence (up to +15, max 88) but doesn't erase a known failure pattern.
    if (specified && adhesion.score >= INCOMPATIBLE_BELOW && adhesion.score < 88) {
      adhesion.score = Math.min(88, adhesion.score + 15);
      addNote(adhesion, primer ? `${finish.brand} specifies this primer for this substrate.` : `${finish.brand}: self-priming on this substrate.`);
    }
  }

  // A specialist first coat ("metal primer", "masonry primer") on another kind of surface.
  const purpose = productPurpose(first);
  const firstMisfit = !!purpose && !purposeFits(purpose, c.substrate) && c.existingCoating === 'none';
  if (firstMisfit) {
    adhesion.score = Math.max(0, adhesion.score - PURPOSE_PENALTY);
    addNote(adhesion, `${first.name} is made for ${purpose} (by its name or datasheet), not for ${SUBSTRATE_INFO[c.substrate].label.toLowerCase()}.`);
  }

  // Datasheet exclusions ("not for floors or decks") apply to every coat of the system.
  for (const layer of primer ? [primer, finish] : [finish]) {
    if (layer.excludedSubstrates.includes(c.substrate)) {
      adhesion.score = Math.min(adhesion.score, EXCLUDED_CAP);
      addNote(adhesion, `${layer.name}'s datasheet says not to use it on ${SUBSTRATE_INFO[c.substrate].label.toLowerCase()}.`);
    }
  }
  factors.push(adhesion);
  if (c.existingCoating !== 'none' && c.condition === 'peeling') {
    caps.push({
      key: 'adhesion',
      cap: PEELING_CAP,
      reason: 'Old peeling paint stays under the new system: it can only hold as well as what is left underneath.',
    });
  }

  // 2. Finish over primer
  if (primer) {
    let ic = topcoatOverPrimer(primer, finish);
    if (system?.primerId === primer.id && ic.score >= INCOMPATIBLE_BELOW) {
      ic = { score: Math.max(ic.score, 96), note: 'Manufacturer-specified system (finish datasheet).' };
    }
    factors.push({
      key: 'intercoat',
      label: FACTOR_LABEL.intercoat,
      score: ic.score,
      weight: BASE_WEIGHT.intercoat,
      gating: true,
      note: ic.note,
    });
  }

  // 2b. The finish itself made for another kind of surface (its datasheet listing the surface wins).
  const fPurpose = finishPurpose(finish);
  if (
    fPurpose &&
    !purposeFits(fPurpose, c.substrate) &&
    !finish.approvedSubstrates.includes(c.substrate) &&
    !(firstMisfit && first === finish)
  ) {
    factors.push({
      key: 'purpose',
      label: FACTOR_LABEL.purpose,
      score: FINISH_PURPOSE_SCORE,
      weight: BASE_WEIGHT.purpose,
      gating: true,
      note: `${finish.name} is a ${fPurpose === 'wood' ? 'wood' : fPurpose} finish (by its name or type), not made for ${SUBSTRATE_INFO[c.substrate].label.toLowerCase()}.`,
    });
  }

  // 3. Flexibility vs substrate movement and temperature swing (a brittle primer drags the stack down)
  const flexActual = pR ? fR.flexibility * 0.7 + pR.flexibility * 0.3 : fR.flexibility;
  factors.push(
    perfFactor(
      'flexibility',
      req.flexibility,
      flexActual,
      exterior
        ? `${SUBSTRATE_INFO[c.substrate].label} with a ${req.tempSwing} °C seasonal swing needs a more flexible film.`
        : 'Film may be too rigid for this substrate.',
    ),
  );

  // 4. UV (exterior only)
  if (req.uv !== null) {
    factors.push(
      perfFactor('uv', req.uv, fR.uv, `${SUN_LABEL[c.sun]}: expect earlier fading, chalking and embrittlement.`),
    );
  }

  // 5. Moisture
  const moisture = perfFactor('moisture', req.moisture, fR.moisture, `${MOISTURE_LABEL[c.moisture]}: water resistance is short of the need.`);
  if (c.moisture === 'immersion' && !finish.features.includes('immersion_rated')) {
    moisture.score = Math.min(moisture.score, 30);
    moisture.note = 'Not rated for immersion service.';
  }
  factors.push(moisture);

  // 6. Abrasion
  factors.push(perfFactor('abrasion', req.abrasion, fR.abrasion, `${TRAFFIC_LABEL[c.traffic]}: film will wear faster.`));

  // 7. Mildew
  const mildewActual = Math.max(fR.mildew, finish.features.includes('mildew_resistant') ? 4 : 0);
  factors.push(perfFactor('mildew', req.mildew, mildewActual, 'Humid / shaded conditions: mildew likely without a mildewcide.'));

  // 8. Breathability (exterior wood & masonry)
  if (req.breathability !== null) {
    const b = pR ? Math.min(fR.breathability, pR.breathability) : fR.breathability;
    factors.push(
      perfFactor(
        'breathability',
        req.breathability,
        b,
        SUBSTRATE_INFO[c.substrate].masonry && c.climate.freezeThaw
          ? 'Low-permeability film on masonry in a freeze-thaw climate: trapped moisture can blister the paint or spall the surface.'
          : 'Low-permeability film: moisture can get trapped and blister the paint.',
      ),
    );
  }

  // 9. Application temperature
  const app = applicationFactor(c, primer ? [primer, finish] : [finish]);
  if (app) factors.push(app);

  // 10. Heat build-up on vinyl / PVC
  if (exterior && (c.substrate === 'vinyl_siding' || c.substrate === 'pvc_trim')) {
    factors.push(heatFactor(c, finish));
  }

  for (const f of factors) {
    const ev = (finish.ratingEvidence as Record<string, string | undefined>)[f.key];
    if (f.actual !== undefined && ev) f.evidence = ev;
  }

  // Weighted average + weakest-link caps
  const totalW = factors.reduce((a, f) => a + f.weight, 0);
  const weighted = factors.reduce((a, f) => a + f.weight * f.score, 0) / totalW;

  for (const f of factors) {
    if (f.gating && f.score < GATING_THRESHOLD) {
      caps.push({ key: f.key, cap: f.score + GATING_MARGIN, reason: f.note ?? `${f.label} is the weak point.` });
    } else if (!f.gating && f.score < PERF_THRESHOLD) {
      caps.push({ key: f.key, cap: f.score + PERF_MARGIN, reason: f.note ?? `${f.label} is the weak point.` });
    }
    if (f.score < 55 && f.note) warnings.push(f.note);
  }

  let score = weighted;
  let limitedBy: FactorKey | null = null;
  let limitReason: string | null = null;
  for (const cap of caps) {
    if (cap.cap < score) {
      score = cap.cap;
      limitedBy = cap.key;
      limitReason = cap.reason;
    }
  }

  const notes = factors
    .filter((f) => f.note && f.score >= 55)
    .map((f) => f.note as string);

  return {
    id: `${primer?.id ?? 'none'}__${finish.id}`,
    finish,
    primer,
    score: clamp(Math.round(score), 0, 100),
    weightedScore: round1(weighted),
    limitedBy,
    limitReason,
    manufacturerAdvice,
    factors,
    notes: [...new Set(notes)],
    warnings: [...new Set(warnings)],
  };
}
