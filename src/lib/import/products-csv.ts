import { CATEGORY_LABEL, CHEMISTRY_INFO } from '../domain/catalog';
import { productInputSchema, type ProductInput } from '../domain/product-schema';
import { CATEGORIES, CHEMISTRIES, FEATURES, RATING_KEYS, SHEENS, SUBSTRATES, type Product, type RatingKey } from '../domain/types';
import { normalize } from '../search/text';
import { parseCsv, toCsv } from './csv';
import {
  fToC,
  headerKey,
  inferCategory,
  inferChemistry,
  isFahrenheit,
  mapFeatures,
  mapSheens,
  mapSubstrates,
  parseBool,
  parseNumber,
  parseRating,
  parseUse,
} from './normalize';

/**
 * PRODUCT CSV FORMAT (v1)
 * One row per product. Multi-value cells use "|". Blank = unknown (and, when
 * updating an existing product, "keep the current value").
 * The importer also accepts many English/French header variants and free-text
 * values, and reports how it interpreted them.
 */

export type ColumnKey =
  | 'brand'
  | 'name'
  | 'product_line'
  | 'code'
  | 'category'
  | 'chemistry'
  | 'interior'
  | 'exterior'
  | 'use'
  | 'sheens'
  | 'price_per_gallon'
  | 'coverage_sqft_per_gal'
  | 'coverage_m2_per_l'
  | 'volume_solids_pct'
  | 'voc_g_l'
  | 'min_app_temp_c'
  | 'max_app_temp_c'
  | 'recoat_hours'
  | 'features'
  | 'approved_substrates'
  | 'excluded_substrates'
  | `rating_${RatingKey}`
  | 'notes'
  | 'description'
  | 'datasheet_url'
  | 'active';

export interface ColumnSpec {
  key: ColumnKey;
  /** In the template/export. Columns without it are accepted on import only. */
  exported: boolean;
  aliases: string[];
  description: string;
  example: string;
}

const ids = (list: readonly string[]) => list.join(' | ');

export const COLUMNS: ColumnSpec[] = [
  { key: 'brand', exported: true, aliases: ['brand', 'marque', 'manufacturer', 'fabricant', 'mfr'], description: 'Manufacturer. Required.', example: 'Example Brand' },
  { key: 'name', exported: true, aliases: ['name', 'product', 'product_name', 'nom', 'nom_du_produit', 'produit', 'nom_produit'], description: 'Product name. Required.', example: 'Example Exterior Acrylic (fictional row: delete me)' },
  { key: 'product_line', exported: true, aliases: ['product_line', 'line', 'gamme', 'series', 'serie', 'collection', 'family', 'famille'], description: 'Line / family.', example: 'Example Line' },
  { key: 'code', exported: true, aliases: ['code', 'sku', 'product_code', 'product_number', 'product_no', 'item', 'item_number', 'numero', 'no_produit', 'code_produit', 'reference'], description: 'Manufacturer product number (used to match existing products on re-import).', example: 'EX-100' },
  { key: 'category', exported: true, aliases: ['category', 'categorie', 'type', 'product_type', 'role', 'type_de_produit'], description: `${ids(CATEGORIES)} (primer_finish = DTM or primer and finish in one system).`, example: 'finish' },
  { key: 'chemistry', exported: true, aliases: ['chemistry', 'resin', 'resin_type', 'binder', 'generic_type', 'chimie', 'resine', 'type_de_resine', 'liant', 'base', 'technology'], description: ids(CHEMISTRIES), example: 'acrylic_latex' },
  { key: 'interior', exported: true, aliases: ['interior', 'interieur', 'int'], description: 'yes / no', example: 'no' },
  { key: 'exterior', exported: true, aliases: ['exterior', 'exterieur', 'ext'], description: 'yes / no', example: 'yes' },
  { key: 'use', exported: false, aliases: ['use', 'usage', 'location', 'application', 'int_ext', 'interior_exterior'], description: '"Interior", "Exterior" or "Interior/Exterior" (alternative to the two columns above).', example: 'Exterior' },
  { key: 'sheens', exported: true, aliases: ['sheens', 'sheen', 'finish', 'finishes', 'sheen_levels', 'gloss_levels', 'lustre', 'lustres', 'fini', 'finis', 'brillance'], description: ids(SHEENS), example: 'flat | satin | semi_gloss' },
  { key: 'price_per_gallon', exported: true, aliases: ['price_per_gallon', 'price', 'prix', 'prix_gallon', 'prix_par_gallon', 'cost', 'cout', 'price_cad'], description: 'Your cost in CAD per gallon (3.78 L). Leave blank if unknown.', example: '89.99' },
  { key: 'coverage_sqft_per_gal', exported: true, aliases: ['coverage_sqft_per_gal', 'coverage', 'coverage_sq_ft', 'coverage_ft2', 'spread_rate', 'rendement', 'rendement_pi2'], description: 'ft² per US gallon.', example: '400' },
  { key: 'coverage_m2_per_l', exported: false, aliases: ['coverage_m2_per_l', 'coverage_m2', 'rendement_m2', 'rendement_m2_l'], description: 'm² per litre (converted).', example: '9.8' },
  { key: 'volume_solids_pct', exported: true, aliases: ['volume_solids_pct', 'volume_solids', 'solids_by_volume', 'solids_volume', 'solides_volume', 'matieres_solides_volume', 'solides_par_volume'], description: '%', example: '40' },
  { key: 'voc_g_l', exported: true, aliases: ['voc_g_l', 'voc', 'cov', 'cov_g_l', 'voc_gl'], description: 'g/L', example: '50' },
  { key: 'min_app_temp_c', exported: true, aliases: ['min_app_temp_c', 'min_application_temp', 'min_application_temperature', 'min_app_temp', 'min_temp', 'temp_min', 'temperature_min', 'temperature_minimale', 'temperature_min_application', 'min_app_temp_f', 'min_temp_f'], description: '°C (°F is converted when the header or value says F).', example: '2' },
  { key: 'max_app_temp_c', exported: true, aliases: ['max_app_temp_c', 'max_application_temp', 'max_application_temperature', 'max_app_temp', 'max_temp', 'temp_max', 'temperature_max', 'temperature_maximale', 'max_app_temp_f', 'max_temp_f'], description: '°C', example: '32' },
  { key: 'recoat_hours', exported: true, aliases: ['recoat_hours', 'recoat', 'recoat_time', 'recouvrement', 'delai_de_recouvrement', 'delai_recouvrement', 'temps_de_recouvrement'], description: 'Hours before recoat at ~23 °C / 50 % RH.', example: '4' },
  { key: 'features', exported: true, aliases: ['features', 'caracteristiques', 'properties', 'proprietes', 'benefits', 'avantages'], description: ids(FEATURES), example: 'mildew_resistant | low_temp' },
  { key: 'approved_substrates', exported: true, aliases: ['approved_substrates', 'substrates', 'surfaces', 'recommended_surfaces', 'recommended_for', 'recommended_uses', 'subjectiles', 'supports', 'surfaces_recommandees', 'recommande_pour'], description: ids(SUBSTRATES), example: 'wood_softwood | fiber_cement | vinyl_siding' },
  { key: 'excluded_substrates', exported: true, aliases: ['excluded_substrates', 'not_for', 'do_not_use_on', 'excluded', 'ne_pas_utiliser_sur', 'non_recommande'], description: 'Surfaces the datasheet says NOT to use it on (same ids).', example: 'wood_deck | concrete_floor' },
  ...RATING_KEYS.map(
    (k): ColumnSpec => ({
      key: `rating_${k}`,
      exported: true,
      aliases: [`rating_${k}`, `${k}_rating`, k === 'uv' ? 'uv_resistance' : `${k}_resistance`],
      description: `1–5 (or Excellent / Very good / Good / Fair / Poor). Blank = typical for its chemistry. Only fill when the datasheet supports it.`,
      example: k === 'uv' ? '5' : '',
    }),
  ),
  { key: 'notes', exported: true, aliases: ['notes', 'note', 'remarks', 'remarques', 'limitations', 'restrictions', 'comments', 'commentaires'], description: 'Key limitations (e.g. "Not for horizontal surfaces").', example: 'Not for floors or decks.' },
  { key: 'description', exported: false, aliases: ['description', 'product_description', 'description_du_produit'], description: 'Added to notes.', example: '' },
  { key: 'datasheet_url', exported: true, aliases: ['datasheet_url', 'tds_url', 'tds', 'datasheet', 'data_sheet', 'technical_data_sheet', 'url', 'link', 'lien', 'fiche_technique', 'url_fiche_technique', 'pdf'], description: 'Direct link to the technical data sheet PDF (not the safety data sheet).', example: 'https://example.com/EX-100_TDS.pdf' },
  { key: 'active', exported: true, aliases: ['active', 'actif', 'enabled', 'in_use'], description: 'yes / no: whether the advisor recommends it. Default yes.', example: 'yes' },
];

const ALIAS_TO_KEY = new Map<string, ColumnKey>();
for (const c of COLUMNS) for (const a of c.aliases) ALIAS_TO_KEY.set(a, c.key);

/** Header patterns for names that aren't exact aliases ("Température minimale (°F)", "UV Resistance Rating"…). */
const HEADER_PATTERNS: [RegExp, ColumnKey][] = [
  [/datasheet|data_sheet|fiche_tech|\btds\b|^tds|_tds/, 'datasheet_url'],
  [/(^|_)(url|link|lien|pdf)(_|$)/, 'datasheet_url'],
  [/(uv|sun|soleil|fade|decolor)/, 'rating_uv'],
  [/flex|elong|crack/, 'rating_flexibility'],
  [/scrub|abras|lavab|wear|usure/, 'rating_abrasion'],
  [/mildew|moisiss|mold|mould/, 'rating_mildew'],
  [/breath|respir|permea|perm_rating/, 'rating_breathability'],
  [/(moisture|water|humid|eau)_?(resist|rating)|(resist|rating)_?(moisture|water|humid|eau)/, 'rating_moisture'],
  [/(min|minimum|minimale?).*temp|temp.*(min|minimum|minimale?)/, 'min_app_temp_c'],
  [/(max|maximum|maximale?).*temp|temp.*(max|maximum|maximale?)/, 'max_app_temp_c'],
  [/(application|app).*temp|temp.*application/, 'min_app_temp_c'],
  [/(coverage|rendement|spread).*(m2|m_2|metre|meter)/, 'coverage_m2_per_l'],
  [/coverage|rendement|spread/, 'coverage_sqft_per_gal'],
  [/(solid|solide).*vol|vol.*(solid|solide)/, 'volume_solids_pct'],
  [/(^|_)(voc|cov)(_|$)/, 'voc_g_l'],
  [/recoat|recouvr/, 'recoat_hours'],
  [/price|prix|cost|cout/, 'price_per_gallon'],
  [/sheen|lustre|gloss|brillance|(^|_)finis?(_|$)/, 'sheens'],
  [/exclu|not_for|not_recommended|do_not|ne_pas|non_recommand|a_eviter|avoid/, 'excluded_substrates'],
  [/substrat|surface|subjectile|support|recommended_for|recommande/, 'approved_substrates'],
  [/feature|caracteristique|propriet|avantage|benefit/, 'features'],
  [/chemi|resin|binder|liant|generic|technolog/, 'chemistry'],
  [/categor|product_type|type_de_produit/, 'category'],
  [/(interior|interieur|int).*(exterior|exterieur|ext)|(exterior|exterieur).*(interior|interieur)/, 'use'],
  [/interior|interieur/, 'interior'],
  [/exterior|exterieur/, 'exterior'],
  [/brand|marque|manufacturer|fabricant/, 'brand'],
  [/descr/, 'description'],
  [/note|remarq|limit|restrict|comment|caution|precaution/, 'notes'],
  [/(^|_)(code|sku|item|numero|ref)(_|$)|product_(no|num|number)|^(no|num|number)$/, 'code'],
  [/(^|_)(line|gamme|serie|series|famil|collection)(_|$)/, 'product_line'],
  [/(^|_)(name|nom|produit|product)(_|$)/, 'name'],
  [/actif|active|enabled/, 'active'],
];

/** Headers about other topics that would otherwise trip the patterns above. */
const IGNORED_HEADERS = /prep|mix|ratio|thinn|dilu|clean|nettoy|method|methode|storage|entrepos|shelf|coats|couches|dry|sech|cure|mil|thickness|epaisseur|weight|poids|flash|colou?r|couleur|size|format|sds|fds|msds|safety/;

export function columnFor(header: string): ColumnKey | null {
  const key = headerKey(header);
  if (!key) return null;
  const exact = ALIAS_TO_KEY.get(key);
  if (exact) return exact;
  if (IGNORED_HEADERS.test(key)) return null;
  return HEADER_PATTERNS.find(([re]) => re.test(key))?.[1] ?? null;
}

export interface ImportRow {
  /** Line number in the file (header = line 1). */
  line: number;
  brand: string;
  name: string;
  code: string | null;
  /** Values found in the row, already validated. Missing = not in the file. */
  fields: Partial<ProductInput>;
  /** Needs a human before it can be used by the advisor (imported as inactive). */
  needsReview: string[];
  errors: string[];
  warnings: string[];
  interpreted: string[];
}

export interface ParsedFile {
  rows: ImportRow[];
  columns: { header: string; key: ColumnKey | null }[];
  ignoredColumns: string[];
  errors: string[];
}

const MAX_ROWS = 5000;

export function parseProductCsv(text: string): ParsedFile {
  const table = parseCsv(text);
  if (table.length === 0) return { rows: [], columns: [], ignoredColumns: [], errors: ['The file is empty.'] };

  const headers = table[0];
  const columns = headers.map((h) => ({ header: h, key: columnFor(h) }));
  const ignoredColumns = columns.filter((c) => !c.key && c.header.trim()).map((c) => c.header);
  const has = (key: ColumnKey) => columns.some((c) => c.key === key);
  const errors: string[] = [];
  if (!has('brand')) errors.push('No "brand" column found.');
  if (!has('name')) errors.push('No "name" column found.');
  if (table.length - 1 > MAX_ROWS) errors.push(`Too many rows (max ${MAX_ROWS} per file).`);
  if (errors.length) return { rows: [], columns, ignoredColumns, errors };

  const rows = table.slice(1).map((cells, i) => convertRow(i + 2, cells, columns));
  return { rows, columns, ignoredColumns, errors };
}

function convertRow(line: number, cells: string[], columns: ParsedFile['columns']): ImportRow {
  const raw = new Map<ColumnKey, { value: string; header: string }>();
  columns.forEach((c, i) => {
    const v = (cells[i] ?? '').trim();
    if (c.key && v && !raw.has(c.key)) raw.set(c.key, { value: v, header: headerKey(c.header) });
  });
  const get = (k: ColumnKey) => raw.get(k)?.value ?? '';

  const row: ImportRow = {
    line,
    brand: get('brand'),
    name: get('name'),
    code: get('code') || null,
    fields: {},
    needsReview: [],
    errors: [],
    warnings: [],
    interpreted: [],
  };
  const f = row.fields;
  if (!row.brand) row.errors.push('Missing brand.');
  if (!row.name) row.errors.push('Missing name.');
  if (row.errors.length) return row;

  f.brand = row.brand;
  f.name = row.name;
  if (get('product_line')) f.productLine = get('product_line');
  if (row.code) f.code = row.code;

  const context = [row.name, get('product_line'), get('description')].join(' ');

  // Category
  const catCell = get('category');
  if (catCell) {
    const cat = inferCategory(catCell);
    if (cat) {
      f.category = cat;
      if (cat !== catCell) row.interpreted.push(`category "${catCell}" → ${CATEGORY_LABEL[cat]}`);
    } else row.warnings.push(`Unrecognised category "${catCell}".`);
  }
  if (!f.category) {
    const guess = inferCategory(row.name);
    if (guess && guess !== 'finish') {
      f.category = guess;
      row.interpreted.push(`category guessed from the name → ${CATEGORY_LABEL[guess]}`);
    }
  }

  // Chemistry
  const chemCell = get('chemistry');
  if (chemCell) {
    const chem = inferChemistry(chemCell);
    if (chem) {
      f.chemistry = chem;
      if (chem !== chemCell) row.interpreted.push(`chemistry "${chemCell}" → ${CHEMISTRY_INFO[chem].label}`);
    } else row.warnings.push(`Unrecognised chemistry "${chemCell}".`);
  }
  if (!f.chemistry) {
    const guess = inferChemistry(context);
    if (guess) {
      f.chemistry = guess;
      row.interpreted.push(`chemistry guessed from the name/description → ${CHEMISTRY_INFO[guess].label}`);
    } else row.needsReview.push('chemistry');
  }

  // Interior / exterior
  const int = get('interior') ? parseBool(get('interior')) : null;
  const ext = get('exterior') ? parseBool(get('exterior')) : null;
  if (int !== null) f.interior = int;
  if (ext !== null) f.exterior = ext;
  if (get('interior') && int === null) row.warnings.push(`"interior" should be yes/no, got "${get('interior')}".`);
  if (get('exterior') && ext === null) row.warnings.push(`"exterior" should be yes/no, got "${get('exterior')}".`);
  if (int === null && ext === null) {
    const use = get('use') ? parseUse(get('use')) : parseUse(context, true);
    if (use) {
      f.interior = use.interior;
      f.exterior = use.exterior;
      if (!get('use')) row.interpreted.push(`use guessed from the name → ${[use.interior && 'interior', use.exterior && 'exterior'].filter(Boolean).join(' + ')}`);
    } else if (get('use')) row.warnings.push(`Unrecognised use "${get('use')}".`);
  }
  if (f.interior === undefined && f.exterior === undefined) row.needsReview.push('interior/exterior');
  if (f.interior === false && f.exterior === false) {
    row.needsReview.push('interior/exterior');
    delete f.interior;
    delete f.exterior;
  }

  // Lists
  const lists = [
    ['sheens', mapSheens, 'sheens'],
    ['features', mapFeatures, 'features'],
    ['approved_substrates', mapSubstrates, 'approvedSubstrates'],
    ['excluded_substrates', mapSubstrates, 'excludedSubstrates'],
  ] as const;
  for (const [col, mapper, field] of lists) {
    const cell = get(col);
    if (!cell) continue;
    const { ok, unknown } = mapper(cell);
    (f as Record<string, unknown>)[field] = ok;
    if (unknown.length) row.warnings.push(`${col}: ignored ${unknown.map((u) => `"${u}"`).join(', ')}.`);
  }

  // Numbers
  const num = (col: ColumnKey) => {
    const r = raw.get(col);
    if (!r) return undefined;
    const n = parseNumber(r.value);
    if (n === null) row.warnings.push(`${col}: "${r.value}" is not a number.`);
    return n ?? undefined;
  };
  const setNum = (field: keyof ProductInput, value: number | undefined, col: string) => {
    if (value === undefined) return;
    const ok = productInputSchema.shape[field].safeParse(value);
    if (ok.success) (f as Record<string, unknown>)[field] = ok.data;
    else row.warnings.push(`${col}: ${value} is out of range.`);
  };
  setNum('pricePerGallon', num('price_per_gallon'), 'price_per_gallon');
  const cov = num('coverage_sqft_per_gal');
  const covM2 = num('coverage_m2_per_l');
  if (cov !== undefined) setNum('coverageSqftPerGal', cov, 'coverage');
  else if (covM2 !== undefined) {
    setNum('coverageSqftPerGal', Math.round(covM2 * 40.74), 'coverage');
    row.interpreted.push(`coverage ${covM2} m²/L → ${Math.round(covM2 * 40.74)} ft²/gal`);
  }
  setNum('volumeSolidsPct', num('volume_solids_pct'), 'volume_solids_pct');
  setNum('vocGL', num('voc_g_l'), 'voc_g_l');
  for (const [col, field] of [
    ['min_app_temp_c', 'minAppTempC'],
    ['max_app_temp_c', 'maxAppTempC'],
  ] as const) {
    const r = raw.get(col);
    let t = num(col);
    if (r && t !== undefined && isFahrenheit(r.header, r.value)) {
      row.interpreted.push(`${col}: ${t} °F → ${fToC(t)} °C`);
      t = fToC(t);
    }
    setNum(field, t, col);
  }
  setNum('recoatHours', num('recoat_hours'), 'recoat_hours');

  // Ratings
  const ratings: Partial<Record<RatingKey, number>> = {};
  for (const k of RATING_KEYS) {
    const cell = get(`rating_${k}`);
    if (!cell) continue;
    const v = parseRating(cell);
    if (v === null) row.warnings.push(`rating_${k}: "${cell}" is not a 1–5 rating.`);
    else ratings[k] = v;
  }
  if (Object.keys(ratings).length) f.ratings = ratings;

  // Text
  const notes = [get('description'), get('notes')].filter(Boolean).join(' — ');
  if (notes) f.notes = notes.slice(0, 5000);
  const url = get('datasheet_url');
  if (url) {
    if (/^https?:\/\//i.test(url)) f.datasheetUrl = url;
    else row.warnings.push(`datasheet_url "${url}" is not a web link.`);
    if (/(^|[^a-z])(sds|fds|msds)([^a-z]|$)/i.test(url.split('/').pop() ?? '')) {
      row.warnings.push('datasheet_url looks like a safety data sheet (SDS/FDS), not the technical data sheet.');
    }
  }
  const active = get('active');
  if (active) {
    const b = parseBool(active);
    if (b === null) row.warnings.push(`active should be yes/no, got "${active}".`);
    else f.active = b;
  }
  return row;
}

// ---------------------------------------------------------------------------
// Matching rows to existing products
// ---------------------------------------------------------------------------

export interface ExistingKey {
  id: string;
  brand: string;
  name: string;
  code: string | null;
}

export type PlannedAction = 'create' | 'update' | 'skip';

export interface PlannedRow extends ImportRow {
  action: PlannedAction;
  targetId: string | null;
  targetName: string | null;
  /** Fields that will change on an existing product. */
  changes: string[];
}

const k = (s: string) => normalize(s).replace(/[^a-z0-9]+/g, ' ').trim();

/** Would writing `value` to `field` change the product? (Lists compare as sets; ratings are merged per key.) */
function sameValue(field: keyof ProductInput, current: ProductInput, value: unknown): boolean {
  const cur = current[field];
  if (field === 'ratings') {
    return Object.entries(value as Record<string, number>).every(([rk, v]) => current.ratings[rk as RatingKey] === v);
  }
  if (Array.isArray(cur) && Array.isArray(value)) {
    return cur.length === value.length && [...cur].sort().join('|') === [...value].sort().join('|');
  }
  return cur === value;
}

/** Same brand + same product code, or same brand + same name → update instead of duplicate. */
export function planImport(rows: ImportRow[], existing: (ExistingKey & { input?: ProductInput })[]): PlannedRow[] {
  const byCode = new Map<string, ExistingKey>();
  const byName = new Map<string, ExistingKey>();
  for (const e of existing) {
    if (e.code) byCode.set(`${k(e.brand)}|${k(e.code)}`, e);
    byName.set(`${k(e.brand)}|${k(e.name)}`, e);
  }
  const seen = new Map<string, number>();

  return rows.map((row) => {
    let r = row;
    if (r.errors.length) return { ...r, action: 'skip', targetId: null, targetName: null, changes: [] };
    const codeKey = r.code ? `${k(r.brand)}|${k(r.code)}` : null;
    const nameKey = `${k(r.brand)}|${k(r.name)}`;
    const dupOf = (codeKey && seen.get(codeKey)) || seen.get(nameKey);
    if (dupOf) {
      return { ...r, action: 'skip', targetId: null, targetName: null, changes: [], errors: [...r.errors, `Duplicate of line ${dupOf}.`] };
    }
    if (codeKey) seen.set(codeKey, r.line);
    seen.set(nameKey, r.line);

    const match = (codeKey && byCode.get(codeKey)) || byName.get(nameKey);
    if (!match) {
      const interpreted = r.fields.category ? r.interpreted : [...r.interpreted, 'no category given → finish'];
      return { ...r, interpreted, action: 'create', targetId: null, targetName: null, changes: Object.keys(r.fields) };
    }
    // Existing product: missing values are simply kept, nothing to review.
    r = { ...r, needsReview: [] };
    const current = existing.find((e) => e.id === match.id)?.input;
    const changes = Object.entries(r.fields)
      .filter(([field, v]) => !current || !sameValue(field as keyof ProductInput, current, v))
      .map(([field]) => field);
    return { ...r, action: 'update', targetId: match.id, targetName: `${match.brand} ${match.name}`, changes };
  });
}

// ---------------------------------------------------------------------------
// Export (same format, so a catalogue can be edited in Excel and re-imported)
// ---------------------------------------------------------------------------

const EXPORTED = COLUMNS.filter((c) => c.exported);

function productCells(p: Product): Record<string, unknown> {
  const yn = (b: boolean) => (b ? 'yes' : 'no');
  const out: Record<string, unknown> = {
    brand: p.brand,
    name: p.name,
    product_line: p.productLine,
    code: p.code,
    category: p.category,
    chemistry: p.chemistry,
    interior: yn(p.interior),
    exterior: yn(p.exterior),
    sheens: p.sheens.join(' | '),
    price_per_gallon: p.pricePerGallon,
    coverage_sqft_per_gal: p.coverageSqftPerGal,
    volume_solids_pct: p.volumeSolidsPct,
    voc_g_l: p.vocGL,
    min_app_temp_c: p.minAppTempC,
    max_app_temp_c: p.maxAppTempC,
    recoat_hours: p.recoatHours,
    features: p.features.join(' | '),
    approved_substrates: p.approvedSubstrates.join(' | '),
    excluded_substrates: p.excludedSubstrates.join(' | '),
    notes: p.notes,
    datasheet_url: p.datasheetUrl,
    active: yn(p.active),
  };
  for (const r of RATING_KEYS) out[`rating_${r}`] = p.ratings[r] ?? '';
  return out;
}

export function productsToCsv(products: Product[]): string {
  return toCsv([EXPORTED.map((c) => c.key), ...products.map((p) => EXPORTED.map((c) => productCells(p)[c.key] ?? ''))]);
}

export function templateCsv(): string {
  return toCsv([EXPORTED.map((c) => c.key), EXPORTED.map((c) => c.example)]);
}
