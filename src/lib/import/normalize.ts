import { normalize } from '../search/text';
import {
  CATEGORIES,
  CHEMISTRIES,
  FEATURES,
  SHEENS,
  SUBSTRATES,
  type Category,
  type Chemistry,
  type Feature,
  type Sheen,
  type Substrate,
} from '../domain/types';

/**
 * Turn free text found in spreadsheets and datasheets (English or French)
 * into the app's ids. Every function returns null / skips what it can't
 * recognise so the importer can report it instead of guessing silently.
 */

/** "Min. App. Temp (°F)" → "min_app_temp_f" */
export function headerKey(h: string): string {
  return normalize(h.replace(/#|nº|n°/gi, ' no '))
    .replace(/°/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Split a multi-value cell: "satin | semi-gloss", "satin; gloss", "satin, gloss". */
export function splitList(v: string): string[] {
  return v
    .split(/[|;,/\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const YES = new Set(['yes', 'y', 'oui', 'o', 'true', 'vrai', '1', 'x', '✓', '✔', 'si']);
const NO = new Set(['no', 'n', 'non', 'false', 'faux', '0', '-', '–']);

export function parseBool(v: string): boolean | null {
  const s = normalize(v.trim());
  if (!s) return null;
  if (YES.has(s)) return true;
  if (NO.has(s)) return false;
  return null;
}

/** First number in the cell. Accepts "4,5", "$52.99", "10 °C", "350–400" (→ 350). */
export function parseNumber(v: string): number | null {
  const s = v.replace(/\u00a0/g, ' ').trim();
  if (!s) return null;
  const m = s.match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function isFahrenheit(header: string, value: string): boolean {
  return /(^|_)f($|_)|fahrenheit/.test(header) || /°\s*f\b|\bf\b(?!\w)/i.test(value.replace(/°\s*c.*$/i, ''));
}

export const fToC = (f: number) => Math.round(((f - 32) * 5) / 9);

/** Interior / exterior from a single "use" cell: "Interior/Exterior", "Ext.", "Intérieur et extérieur". */
export function parseUse(v: string, strict = false): { interior: boolean; exterior: boolean } | null {
  const s = normalize(v);
  if (!s.trim()) return null;
  const both = /\bboth\b|les deux/.test(s);
  // strict: full words only (used when guessing from a product name like "Integrity").
  const interior = both || (strict ? /\binterieure?s?\b|\binteriors?\b/ : /\bint/).test(s);
  const exterior = both || (strict ? /\bexterieure?s?\b|\bexteriors?\b/ : /\bext/).test(s);
  return interior || exterior ? { interior, exterior } : null;
}

type Rule<T> = [RegExp, T];

function firstMatch<T>(text: string, rules: Rule<T>[]): T | null {
  const s = normalize(text);
  for (const [re, v] of rules) if (re.test(s)) return v;
  return null;
}

const asId = <T extends string>(ids: readonly T[], v: string): T | null => {
  const k = headerKey(v);
  return (ids as readonly string[]).includes(k) ? (k as T) : null;
};

// Order matters: specific before generic.
const CHEMISTRY_RULES: Rule<Chemistry>[] = [
  [/shellac|gomme.?laque/, 'shellac'],
  [/silicate|mineral/, 'silicate'],
  [/silicone|siloxane/, 'silicone'],
  [/elastomer/, 'elastomeric'],
  [/polyaspartic|(2|two|deux).?(k|part|comp|composant).*(urethane|polyurethane)|(urethane|polyurethane).*(2|two|deux).?(k|part|comp|composant)|aliphatic|acrylic urethane/, 'polyurethane_2k'],
  [/epox/, 'epoxy_2k'],
  [/\bdtm\b|direct.?to.?metal|direct.?sur.?metal|direct.?au.?metal/, 'dtm_acrylic'],
  [/bonding|adhesion|adherence|liaison|accrochage/, 'bonding_acrylic'],
  [/(water|eau|hybrid|hybride|waterborne|aqueuse?).*alkyd|alkyd.*(water|eau|hybrid|hybride|waterborne)|alkyde? (modifie|emulsion)|emulsion alkyd/, 'waterborne_alkyd'],
  [/(urethane|polyurethane).*(acryl|water|eau)|(acryl|water|eau).*(urethane|polyurethane)/, 'urethane_acrylic'],
  [/(oil|huile|alkyd).*(stain|teinture)|(stain|teinture).*(oil|huile|alkyd)|penetrat/, 'oil_stain'],
  [/stain|teinture/, 'acrylic_stain'],
  [/alkyd|\boil\b|huile|solvent|uralkyd|alkyd urethane/, 'alkyd'],
  [/vinyl|pva|styren|styrene/, 'vinyl_acrylic'],
  [/acryl|latex|water.?based|a l.?eau|waterborne/, 'acrylic_latex'],
];

export function inferChemistry(text: string): Chemistry | null {
  return asId(CHEMISTRIES, text) ?? firstMatch(text, CHEMISTRY_RULES);
}

const CATEGORY_RULES: Rule<Category>[] = [
  [/paint.?(and|&|\+).?primer|peinture.?(et|&).?appret|self.?prim/, 'finish'],
  [/primer.?(and|&|\+|et).?finish|primer.?finish|\bdtm\b|direct.?to.?metal|appret.?(et|&).?fini/, 'primer_finish'],
  [/primer|appret|impression|sealer|scellant|undercoat|sous.?couche|bonding/, 'primer'],
  [/finish|topcoat|paint|peinture|enamel|email|stain|teinture|coating|revetement|fini/, 'finish'],
];

export function inferCategory(text: string): Category | null {
  return asId(CATEGORIES, text) ?? firstMatch(text, CATEGORY_RULES);
}

const SHEEN_RULES: Rule<Sheen>[] = [
  [/semi.?(gloss|lustre|lustr|brillant)|semi.?glace/, 'semi_gloss'],
  [/high.?gloss|\bgloss|lustre|lustr|brillant|glace/, 'gloss'],
  [/satin/, 'satin'],
  [/egg?.?shel+|coquille|pearl|perle|low.?sheen|low.?lustre/, 'eggshell'],
  [/matte|velvet|velours|veloute|ultra.?flat/, 'matte'],
  [/flat|\bmat\b|plat/, 'flat'],
];

export function mapSheens(cell: string): { ok: Sheen[]; unknown: string[] } {
  const ok = new Set<Sheen>();
  const unknown: string[] = [];
  for (const item of splitList(cell)) {
    const v = asId(SHEENS, item) ?? firstMatch(item, SHEEN_RULES);
    if (v) ok.add(v);
    else unknown.push(item);
  }
  return { ok: [...ok], unknown };
}

const FEATURE_RULES: Rule<Feature>[] = [
  [/self.?prim|paint.?(and|&|\+).?primer|peinture.?(et|&).?appret|auto.?appret/, 'self_priming'],
  [/tannin|tanin/, 'tannin_blocking'],
  [/stain.?block|bloqu.*tache|anti.?tache|stain.?kill|stain.?resist|odou?r.?block/, 'stain_blocking'],
  [/rust|rouille|corrosion/, 'rust_inhibitive'],
  [/alkali|alcalin/, 'alkali_resistant'],
  [/bonding|adhesion|adherence|accrochage/, 'bonding'],
  [/chalk|farin/, 'chalk_binding'],
  [/mildew|mold|mould|moisissure|fungi|fongi/, 'mildew_resistant'],
  [/low.?temp|cold.?weather|basse.?temp|temps? froid|2\s*°?\s*c|35\s*°?\s*f/, 'low_temp'],
  [/vinyl.?safe|vinylsafe|vinyl safe|securitaire.?vinyle/, 'vinyl_safe'],
  [/breath|respir|vapou?r.?perm|permeable/, 'breathable'],
  [/high.?build|haute.?epaisseur|haut.?pouvoir.?garnissant/, 'high_build'],
  [/immersion/, 'immersion_rated'],
];

export function mapFeatures(cell: string): { ok: Feature[]; unknown: string[] } {
  const ok = new Set<Feature>();
  const unknown: string[] = [];
  for (const item of splitList(cell)) {
    const v = asId(FEATURES, item) ?? firstMatch(item, FEATURE_RULES);
    if (v) ok.add(v);
    else unknown.push(item);
  }
  return { ok: [...ok], unknown };
}

const SUBSTRATE_RULES: Rule<Substrate>[] = [
  [/(new|fresh|neuf|frais|green).*(concrete|beton|masonry|maconnerie)|(concrete|beton).*(new|neuf|<\s*28|uncured)/, 'concrete_new'],
  [/garage|dalle|slab|(floor|plancher).*(concrete|beton)|(concrete|beton).*(floor|plancher)/, 'concrete_floor'],
  [/cedar|cedre|redwood|sequoia/, 'wood_cedar'],
  [/weathered|grey wood|gray wood|bois.?(gris|vieilli|use)/, 'wood_weathered'],
  [/pressure.?treated|bois.?traite|treated wood|\bpt\b/, 'wood_pressure_treated'],
  [/deck|terrasse|patio|balcon|porch|galerie/, 'wood_deck'],
  [/hardboard|engineered|composite|\blp\b|smartside|osb|panneau.?de.?fibres/, 'engineered_wood'],
  [/fib(er|re).?cement|fibrociment|hardie/, 'fiber_cement'],
  [/pvc|azek|cellular/, 'pvc_trim'],
  [/vinyl/, 'vinyl_siding'],
  [/galvani/, 'galvanized'],
  [/alumin/, 'aluminum'],
  [/steel|acier|ferrous|ferreux|iron|\bfer\b|metal/, 'steel'],
  [/brick|brique/, 'brick'],
  [/stucco|stuc|crepi|eifs/, 'stucco'],
  [/concrete|beton|masonry|maconnerie|block|bloc|cmu|cement|ciment|parging|crepi/, 'concrete_cured'],
  [/drywall|gypse|gypsum|wallboard|placoplatre|plaque de platre|cloison seche/, 'drywall'],
  [/plaster|platre/, 'plaster'],
  [/laminate|melamine|stratifie|thermoplastique/, 'laminate'],
  [/wood|bois|pine|pin|spruce|epinette|trim|moulure|siding|clapboard|parement|lumber/, 'wood_softwood'],
];

export function mapSubstrates(cell: string): { ok: Substrate[]; unknown: string[] } {
  const ok = new Set<Substrate>();
  const unknown: string[] = [];
  for (const item of splitList(cell)) {
    const v = asId(SUBSTRATES, item) ?? firstMatch(item, SUBSTRATE_RULES);
    if (v) ok.add(v);
    else unknown.push(item);
  }
  return { ok: [...ok], unknown };
}

const WORD_RATINGS: Rule<number>[] = [
  [/exceptional|outstanding|best|exceptionnel|superieur/, 5],
  [/excellent/, 5],
  [/very good|tres bon|tres bonne/, 4],
  [/\bgood\b|\bbon\b|\bbonne\b/, 3],
  [/fair|average|moyen|moyenne|acceptable/, 2],
  [/poor|low|faible|mauvais/, 1],
];

/** 1–5 rating from a number or a word ("Excellent", "Très bon"). */
export function parseRating(v: string): number | null {
  if (!v.trim()) return null;
  const n = parseNumber(v);
  if (n !== null) {
    // "4/5", "8/10"
    const outOf = v.match(/\/\s*(\d+)/);
    const scaled = outOf ? (n / Number(outOf[1])) * 5 : n;
    return scaled >= 1 && scaled <= 5 ? Math.round(scaled * 2) / 2 : null;
  }
  return firstMatch(v, WORD_RATINGS);
}
