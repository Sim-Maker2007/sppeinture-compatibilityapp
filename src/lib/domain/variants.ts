import { normalize } from '../search/text';
import type { Product } from './types';

/**
 * Manufacturers publish one datasheet per sheen ("Duration Exterior Flat",
 * "… Satin"). This key groups those variants so the advisor shows the product
 * once, with its other sheens listed.
 */
const SHEEN_WORDS =
  /\b(flat|matte?|mat|velvet|velours|eg-?shel+|eggshell|coquille|pearl|perle|satin|satine|semi|gloss|lustre|lustree?|brillant|low|sheen|soft|high|finish|fini|n\/?a)\b/g;
/** Product codes: tokens mixing letters and digits (F526, K244, HP3310, LX13-50). Pure numbers (ProMar 200) are kept. */
const CODE_TOKENS = /\b(?=[a-z0-9-]*\d)(?=[a-z0-9-]*[a-z])[a-z0-9-]+\b/g;

export function variantKey(p: Pick<Product, 'brand' | 'name' | 'productLine'>): string {
  const base = p.productLine?.trim() || p.name;
  const cleaned = normalize(base)
    .replace(CODE_TOKENS, ' ')
    .replace(SHEEN_WORDS, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${normalize(p.brand)}|${cleaned || normalize(p.name)}`;
}
