import { SHEEN_LABEL, SUBSTRATE_INFO } from '../domain/catalog';
import type { JobCriteria, Product } from '../domain/types';
import { variantKey } from '../domain/variants';
import { prepSteps, type PrepStep, type SiteClimate } from './prep';
import {
  computeRequirements,
  DEFAULT_RULES,
  evaluateSystem,
  FACTOR_REASON,
  firstCoatScore,
  type FactorKey,
  type Requirements,
  systemCost,
  type RuleSet,
  type SystemEvaluation,
} from './score';

export interface Exclusion {
  productId: string;
  productName: string;
  reason: string;
}

export interface DeltaDriver {
  key: FactorKey;
  reason: string;
  /** Approximate points of the gap explained by this factor. */
  impact: number;
}

export interface Delta {
  /** reference.score - alternative.score (positive = alternative is weaker). */
  scoreDiff: number;
  /** reference price - alternative price per gallon (positive = alternative is cheaper). */
  priceDiff: number | null;
  drivers: DeltaDriver[];
  sentence: string;
}

export interface Pick {
  system: SystemEvaluation;
  delta: Delta | null;
}

export interface Recommendation {
  requirements: Requirements;
  systems: SystemEvaluation[];
  best: SystemEvaluation | null;
  /** Best system whose finish is within budget (null when no budget is set). */
  budgetPick: Pick | null;
  /** Cheapest finish within 5 points of the best one. */
  valuePick: Pick | null;
  excluded: Exclusion[];
  prep: PrepStep[];
  warnings: string[];
  candidatesEvaluated: number;
}

const VALUE_TOLERANCE = 5;
const PRIMER_SHORTLIST = 15;

function joinReasons(drivers: DeltaDriver[]): string {
  const r = drivers.slice(0, 2).map((d) => d.reason);
  return r.length === 2 ? `${r[0]} and ${r[1]}` : r[0];
}

function money(v: number): string {
  return `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
}

/** Explain, in job terms, why `alt` scores differently from `ref`. */
export function explainDelta(ref: SystemEvaluation, alt: SystemEvaluation): Delta {
  const scoreDiff = ref.score - alt.score;
  const samePrimer = (ref.primer?.id ?? null) === (alt.primer?.id ?? null);
  const refPrice = systemCost(ref);
  const altPrice = systemCost(alt);
  const priceDiff = refPrice !== null && altPrice !== null ? Math.round((refPrice - altPrice) * 100) / 100 : null;

  const sumW = (s: SystemEvaluation) => s.factors.reduce((a, f) => a + f.weight, 0);
  const W = (sumW(ref) + sumW(alt)) / 2;
  const impacts = new Map<FactorKey, number>();
  // Only factors both systems share (a primer↔finish factor exists only in 2-coat systems).
  for (const a of ref.factors) {
    const b = alt.factors.find((f) => f.key === a.key);
    if (!b) continue;
    impacts.set(a.key, ((a.score - b.score) * ((a.weight + b.weight) / 2)) / W);
  }
  // Weakest-link caps move the score beyond the weighted average: attribute that to the capping factor.
  if (alt.limitedBy) impacts.set(alt.limitedBy, (impacts.get(alt.limitedBy) ?? 0) + (alt.weightedScore - alt.score));
  if (ref.limitedBy) impacts.set(ref.limitedBy, (impacts.get(ref.limitedBy) ?? 0) - (ref.weightedScore - ref.score));

  const drivers: DeltaDriver[] = [...impacts.entries()]
    .filter(([, v]) => v >= 0.5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key, impact]) => ({ key, reason: FACTOR_REASON[key], impact: Math.round(impact * 10) / 10 }));

  let sentence: string;
  if (scoreDiff > 0) {
    sentence = `Holds ${scoreDiff} pts less (${alt.score}% vs ${ref.score}%)`;
    if (drivers.length) sentence += `, mainly due to ${joinReasons(drivers)}`;
  } else if (scoreDiff === 0 && ref.limitedBy && ref.limitedBy === alt.limitedBy && ref.weightedScore - alt.weightedScore >= 2) {
    sentence = `Same hold score (${alt.score}%): both are capped by ${FACTOR_REASON[ref.limitedBy]}, so the pricier system's extra quality is mostly wasted on this job`;
  } else if (scoreDiff === 0) {
    sentence = `Same hold score (${alt.score}%)`;
  } else {
    sentence = `Holds ${-scoreDiff} pts more (${alt.score}% vs ${ref.score}%)`;
  }
  const approx = samePrimer ? '' : '~';
  const incl = samePrimer || (!ref.primer && !alt.primer) ? '' : ' (primer included)';
  if (priceDiff !== null && priceDiff > 0) sentence += `, and costs ${approx}${money(priceDiff)}/gal less${incl}`;
  else if (priceDiff !== null && priceDiff < 0) sentence += `, but costs ${approx}${money(-priceDiff)}/gal more${incl}`;
  sentence += '.';

  return { scoreDiff, priceDiff, drivers, sentence };
}

function locationExclusion(p: Product, c: JobCriteria): string | null {
  if (!p.active) return 'Marked inactive';
  if (c.location === 'exterior' && !p.exterior) return 'Interior-only product';
  if (c.location === 'interior' && !p.interior) return 'Exterior-only product';
  return null;
}

function compareSystems(a: SystemEvaluation, b: SystemEvaluation): number {
  if (b.score !== a.score) return b.score - a.score;
  // Same capped score (e.g. everything limited by peeling paint): the better product underneath still ranks first.
  if (b.weightedScore !== a.weightedScore) return b.weightedScore - a.weightedScore;
  const layers = (s: SystemEvaluation) => (s.primer ? 2 : 1);
  if (layers(a) !== layers(b)) return layers(a) - layers(b);
  const sameBrand = (s: SystemEvaluation) =>
    !s.primer || s.primer.brand.trim().toLowerCase() === s.finish.brand.trim().toLowerCase() ? 0 : 1;
  if (sameBrand(a) !== sameBrand(b)) return sameBrand(a) - sameBrand(b);
  const price = (s: SystemEvaluation) => (s.finish.pricePerGallon ?? Infinity) + (s.primer?.pricePerGallon ?? 0);
  const byPrice = price(a) - price(b);
  if (byPrice !== 0 && Number.isFinite(byPrice)) return byPrice;
  // Last resort: alphabetical, so equal systems rank the same whatever order the catalogue loads in.
  return `${a.finish.brand} ${a.finish.name}`.localeCompare(`${b.finish.brand} ${b.finish.name}`) || a.id.localeCompare(b.id);
}

export function recommend(
  c: JobCriteria,
  products: Product[],
  rules: RuleSet = DEFAULT_RULES,
  opts: { limit?: number; site?: SiteClimate } = {},
): Recommendation {
  const limit = opts.limit ?? 15;
  const req = computeRequirements(c);
  const excluded: Exclusion[] = [];
  const warnings: string[] = [];
  const sub = SUBSTRATE_INFO[c.substrate];

  if (c.location === 'exterior' && !sub.exterior) warnings.push(`${sub.label} is normally an interior substrate.`);
  if (c.location === 'interior' && !sub.interior) warnings.push(`${sub.label} is normally an exterior substrate.`);
  if (c.moisture === 'immersion') {
    warnings.push('Immersion service needs a system specifically rated for it: confirm the full spec with the manufacturer.');
  }

  const finishes: Product[] = [];
  const primers: Product[] = [];
  for (const p of products) {
    const why = locationExclusion(p, c);
    if (why) {
      excluded.push({ productId: p.id, productName: `${p.brand} ${p.name}`, reason: why });
      continue;
    }
    // Primer + finish products (DTM, industrial enamels) serve as the primer under
    // another finish only on metal, or on surfaces their datasheet lists.
    if (p.category === 'primer' || (p.category === 'primer_finish' && (sub.group === 'Metal' || p.approvedSubstrates.includes(c.substrate)))) {
      primers.push(p);
    }
    if (p.category === 'finish' || p.category === 'primer_finish') {
      if (c.sheen && p.sheens.length > 0 && !p.sheens.includes(c.sheen)) {
        excluded.push({ productId: p.id, productName: `${p.brand} ${p.name}`, reason: `Not available in ${SHEEN_LABEL[c.sheen].toLowerCase()}` });
        continue;
      }
      finishes.push(p);
    }
  }

  // Shortlist primers by how well they hold as the first coat on this job, so a
  // large catalogue stays fast. Each finish also tries the primers its own
  // datasheet specifies, even when they are not on the shortlist.
  const byId = new Map(primers.map((p) => [p.id, p]));
  const shortlist = primers
    .map((p) => ({ p, a: firstCoatScore(c, p, rules) }))
    .sort((x, y) => y.a - x.a || (x.p.pricePerGallon ?? Infinity) - (y.p.pricePerGallon ?? Infinity))
    .slice(0, PRIMER_SHORTLIST)
    .map(({ p }) => p);

  let evaluated = 0;
  const allSystems: SystemEvaluation[] = [];
  for (const finish of finishes) {
    const specified = finish.systems.map((s) => (s.primerId ? byId.get(s.primerId) : undefined)).filter((p): p is Product => !!p);
    const candidates = new Set<Product | null>([null, ...shortlist, ...specified]);
    let bestForFinish: SystemEvaluation | null = null;
    for (const primer of candidates) {
      if (primer?.id === finish.id) continue;
      const s = evaluateSystem(c, finish, primer, rules, req);
      evaluated++;
      if (!bestForFinish || compareSystems(s, bestForFinish) < 0) bestForFinish = s;
    }
    if (bestForFinish) allSystems.push(bestForFinish);
  }
  allSystems.sort(compareSystems);

  // One line per product: other sheens of the same product are folded into the best one.
  const byVariant = new Map<string, SystemEvaluation>();
  const systems: SystemEvaluation[] = [];
  for (const s of allSystems) {
    const key = variantKey(s.finish);
    const kept = byVariant.get(key);
    if (!kept) {
      byVariant.set(key, s);
      systems.push({ ...s, otherSheens: [] });
    } else {
      const shown = systems.find((x) => x.id === kept.id)!;
      for (const sh of s.finish.sheens) if (!shown.finish.sheens.includes(sh) && !shown.otherSheens!.includes(sh)) shown.otherSheens!.push(sh);
    }
  }

  const best = systems[0] ?? null;

  let budgetPick: Pick | null = null;
  if (best && c.budgetMaxPerGallon !== null) {
    const within = allSystems.filter((s) => s.finish.pricePerGallon !== null && s.finish.pricePerGallon <= c.budgetMaxPerGallon!);
    if (within.length === 0) {
      const anyPrice = allSystems.some((s) => s.finish.pricePerGallon !== null);
      warnings.push(
        anyPrice
          ? `No finish at or under $${c.budgetMaxPerGallon}/gal in the catalogue (with a known price).`
          : 'The budget filter needs prices, and no product has one yet. Import your price list (brand, code, price_per_gallon) on Products → Import CSV.',
      );
    } else if (within[0].id === best.id) {
      budgetPick = { system: best, delta: null };
    } else {
      budgetPick = { system: within[0], delta: explainDelta(best, within[0]) };
    }
  }

  let valuePick: Pick | null = null;
  const bestCost = best ? systemCost(best) : null;
  if (best && bestCost !== null) {
    const cheaper = systems
      .map((s) => ({ s, cost: systemCost(s) }))
      .filter(
        ({ s, cost }) => s.id !== best.id && cost !== null && cost < bestCost && s.score >= best.score - VALUE_TOLERANCE,
      )
      .sort((a, b) => a.cost! - b.cost! || b.s.score - a.s.score)
      .map(({ s }) => s);
    if (cheaper[0] && cheaper[0].id !== budgetPick?.system.id) {
      valuePick = { system: cheaper[0], delta: explainDelta(best, cheaper[0]) };
    }
  }

  if (best && best.score < 60) {
    warnings.push('No system in the catalogue scores well for this job. Consider adding products for this substrate or changing the approach (e.g. full removal, different finish type).');
  }

  return {
    requirements: req,
    systems: systems.slice(0, limit),
    best,
    budgetPick,
    valuePick,
    excluded,
    prep: prepSteps(c, best, opts.site),
    warnings,
    candidatesEvaluated: evaluated,
  };
}
