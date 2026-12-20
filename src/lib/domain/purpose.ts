import { SUBSTRATE_INFO } from './catalog';
import type { Product, Substrate } from './types';

/**
 * What a product is made for, read from its name ("Universal Metal Primer",
 * "Concrete & Masonry Primer", "Exterior Wood Primer"). Used to stop a
 * specialist first coat from being picked for another kind of surface.
 */
export type Purpose = 'metal' | 'masonry' | 'wood' | 'floor';

const METAL = /\bm[eé]tal|\brust|rouille|galvani|ferrous|\bdtm\b|direct.to.metal/i;
const MASONRY = /masonry|ma[cç]onnerie|concrete|b[eé]ton|\bblock\b|\bbloc\b|stucco|loxon|parging/i;
const WOOD = /\bwood\b|\bbois\b|\bdeck\b|terrasse|siding|lumber/i;
/** Floor / porch / garage / court coatings. Deck stains also suit siding, so "deck" alone is wood. */
const FLOOR = /floor|plancher|porch|patio|garage|terrain de jeux|anti.?slip|\bdock\b/i;
const NOT_FLOOR = /siding|log home|\bwalls?\b|\bmurs?\b/i;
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
  if (listed.includes('concrete_floor') && listed.every((s) => purposeFits('floor', s))) return 'floor';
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
  if (FLOOR.test(name) && !NOT_FLOOR.test(name)) return 'floor';
  if (METAL.test(name)) return 'metal';
  if (MULTI.test(name)) return null;
  const masonry = MASONRY.test(name);
  const wood = WOOD.test(name);
  if (masonry && !wood) return 'masonry';
  if (wood && !masonry) return 'wood';
  return null;
}

/** Stains for wood; stain-blocking primers and concrete stains are not. */
const STAIN = /\bstains?\b|teinture/i;
const NOT_WOOD_STAIN = /stain[- ]?block|blocking|bloque|concrete|b[eé]ton|masonry|ma[cç]onnerie|vertical|driveway|knockdown/i;

/**
 * What a finish coat is made for, from its name and type. Metal is left out on
 * purpose: industrial enamels are used over primed wood and masonry too.
 */
export function finishPurpose(p: Pick<Product, 'name' | 'productLine' | 'chemistry'>): Purpose | null {
  const named = namedPurpose(p);
  if (named && named !== 'metal') return named;
  const name = `${p.name} ${p.productLine ?? ''}`;
  if (NOT_WOOD_STAIN.test(name)) return null;
  if (STAIN.test(name) || p.chemistry === 'acrylic_stain' || p.chemistry === 'oil_stain') return 'wood';
  return null;
}

export function purposeFits(purpose: Purpose, substrate: Substrate): boolean {
  const info = SUBSTRATE_INFO[substrate];
  if (purpose === 'floor') return substrate === 'concrete_floor' || substrate === 'wood_deck';
  if (purpose === 'metal') return info.group === 'Metal';
  if (purpose === 'masonry') return info.masonry || substrate === 'fiber_cement';
  return info.wood;
}
