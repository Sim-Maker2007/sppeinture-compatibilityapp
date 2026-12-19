import { SUBSTRATE_INFO } from './catalog';
import type { Product, Substrate } from './types';

/**
 * What a product is made for, read from its name ("Universal Metal Primer",
 * "Concrete & Masonry Primer", "Exterior Wood Primer"). Used to stop a
 * specialist first coat from being picked for another kind of surface.
 */
export type Purpose = 'metal' | 'masonry' | 'wood';

const METAL = /\bm[eé]tal|\brust|rouille|galvani|ferrous|\bdtm\b|direct.to.metal/i;
const MASONRY = /masonry|ma[cç]onnerie|concrete|b[eé]ton|\bblock\b|\bbloc\b|stucco|loxon|parging/i;
const WOOD = /\bwood\b|\bbois\b|\bdeck\b|terrasse|siding|lumber/i;
const MULTI = /multi.?surface|all.?purpose|toutes.surfaces|multi.?usage|universal(?!.*metal)/i;

/**
 * Purpose from the name, else from the datasheet's surface list when every
 * listed surface (at least two) is of one kind: e.g. a "Shop Primer" listing
 * only steel, galvanized and aluminum is a metal product.
 */
export function productPurpose(p: Pick<Product, 'name' | 'productLine' | 'approvedSubstrates'>): Purpose | null {
  const named = namedPurpose(p);
  if (named) return named;
  const listed = p.approvedSubstrates;
  if (listed.length === 0) return null;
  // A metal-only list is a strong signal even with one entry; wood/masonry lists need two.
  if (listed.every((s) => purposeFits('metal', s))) return 'metal';
  if (listed.length < 2) return null;
  for (const purpose of ['masonry', 'wood'] as const) {
    if (listed.every((s) => purposeFits(purpose, s))) return purpose;
  }
  return null;
}

export function namedPurpose(p: Pick<Product, 'name' | 'productLine'>): Purpose | null {
  const name = `${p.name} ${p.productLine ?? ''}`;
  if (METAL.test(name)) return 'metal';
  if (MULTI.test(name)) return null;
  const masonry = MASONRY.test(name);
  const wood = WOOD.test(name);
  if (masonry && !wood) return 'masonry';
  if (wood && !masonry) return 'wood';
  return null;
}

export function purposeFits(purpose: Purpose, substrate: Substrate): boolean {
  const info = SUBSTRATE_INFO[substrate];
  if (purpose === 'metal') return info.group === 'Metal';
  if (purpose === 'masonry') return info.masonry || substrate === 'fiber_cement';
  return info.wood;
}
