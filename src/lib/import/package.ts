import { unzipSync } from 'fflate';
import { CHEMISTRY_INFO } from '../domain/catalog';
import type { Category, Chemistry, Feature, ManufacturerSystem, Product, Ratings, Sheen, Substrate } from '../domain/types';
import { RATING_KEYS } from '../domain/types';
import { parseCsv } from './csv';
import { inferChemistry, mapSheens, parseUse } from './normalize';

/**
 * DATA PACKAGE IMPORT ("paint_compat_db")
 *
 * Converts the datasheet extraction package (products.csv, product_substrates.csv,
 * product_systems.csv, product_mpi.csv, mpi_categories.csv, tds_fulltext.jsonl)
 * into the app's product model. Only facts from the datasheets are used; the
 * package's own rule-estimate tables are not imported (the app has its own,
 * editable on the Compatibility rules page).
 */

export type Row = Record<string, string>;

export interface PackageTables {
  products: Row[];
  productSubstrates: Row[];
  productSystems: Row[];
  productMpi: Row[];
  mpiCategories: Row[];
  /** product_id → datasheet text */
  fulltext: Map<string, string>;
}

export interface ConvertedProduct {
  product: Product;
  datasheetText: string | null;
}

export interface PackageReport {
  total: number;
  active: number;
  inactive: Record<string, number>;
  byBrand: Record<string, number>;
  withDatasheetText: number;
  systemsLinked: number;
  systemsTextOnly: number;
  selfPriming: number;
  exclusions: number;
  /** Package substrates that have no equivalent in the app (and how often they appeared). */
  unmappedSubstrates: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Reading the files
// ---------------------------------------------------------------------------

function tableFromCsv(text: string): Row[] {
  const rows = parseCsv(text, ',');
  if (rows.length === 0) return [];
  const header = rows[0];
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

function parseJsonl(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const d = JSON.parse(line) as { product_id?: string; raw_text?: string; layout_text?: string };
      const t = d.raw_text || d.layout_text;
      if (d.product_id && t) out.set(d.product_id, t);
    } catch {
      /* skip malformed line */
    }
  }
  return out;
}

/** Files keyed by their path inside the package; folder prefixes are ignored. */
export function readPackage(files: Record<string, string>): PackageTables {
  const find = (suffix: string) => {
    const key = Object.keys(files).find((k) => k === suffix || k.endsWith(`/${suffix}`));
    return key ? files[key] : null;
  };
  const products = find('csv/products.csv');
  if (!products) throw new Error('This is not a paint_compat_db package: csv/products.csv is missing.');
  return {
    products: tableFromCsv(products),
    productSubstrates: tableFromCsv(find('csv/product_substrates.csv') ?? ''),
    productSystems: tableFromCsv(find('csv/product_systems.csv') ?? ''),
    productMpi: tableFromCsv(find('csv/product_mpi.csv') ?? ''),
    mpiCategories: tableFromCsv(find('csv/mpi_categories.csv') ?? ''),
    fulltext: parseJsonl(find('tds_fulltext.jsonl') ?? ''),
  };
}

const WANTED = ['csv/products.csv', 'csv/product_substrates.csv', 'csv/product_systems.csv', 'csv/product_mpi.csv', 'csv/mpi_categories.csv', 'tds_fulltext.jsonl'];

export function unzipPackage(zip: Uint8Array): PackageTables {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip, { filter: (f) => WANTED.some((w) => f.name === w || f.name.endsWith(`/${w}`)) });
  } catch {
    throw new Error('Could not open the zip file.');
  }
  const decoder = new TextDecoder('utf-8');
  return readPackage(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, decoder.decode(v)])));
}

// ---------------------------------------------------------------------------
// Vocabulary mapping
// ---------------------------------------------------------------------------

const FAMILY: Record<string, Chemistry | null> = {
  acrylic_latex: 'acrylic_latex',
  vinyl_acrylic: 'vinyl_acrylic',
  styrene_acrylic: 'vinyl_acrylic',
  alkyd_solvent: 'alkyd',
  oil_modified_urethane: 'alkyd',
  silicone_alkyd: 'alkyd',
  waterborne_alkyd: 'waterborne_alkyd',
  acrylic_stain: 'acrylic_stain',
  epoxy_2k: 'epoxy_2k',
  epoxy_wb: 'epoxy_2k',
  coal_tar_epoxy: 'epoxy_2k',
  polyurethane_2k: 'polyurethane_2k',
  polyaspartic: 'polyurethane_2k',
  polyurethane_moisture_cure: 'polyurethane_2k',
  urethane_acrylic_wb: 'urethane_acrylic',
  elastomeric_acrylic: 'elastomeric',
  silicone_elastomeric: 'elastomeric',
  silane_siloxane: 'silicone',
  shellac: 'shellac',
  intumescent: 'acrylic_latex',
  lacquer: null,
};

/** Family-specific rating differences from the app's chemistry baseline (estimates). */
const FAMILY_RATINGS: Record<string, Partial<Ratings>> = {
  oil_modified_urethane: { abrasion: 4.5 },
  silicone_alkyd: { uv: 3 },
};

export const SUBSTRATE_MAP: Record<string, Substrate[]> = {
  wood: ['wood_softwood'],
  cedar_redwood: ['wood_cedar'],
  wood_deck: ['wood_deck'],
  engineered_wood: ['engineered_wood'],
  fiber_cement: ['fiber_cement'],
  vinyl_siding: ['vinyl_siding'],
  pvc_plastic: ['pvc_trim'],
  aluminum: ['aluminum'],
  non_ferrous: ['aluminum'],
  galvanized: ['galvanized'],
  ferrous_metal: ['steel'],
  concrete: ['concrete_cured'],
  concrete_block: ['concrete_cured'],
  masonry: ['concrete_cured', 'brick'],
  brick: ['brick'],
  stucco: ['stucco'],
  concrete_floor: ['concrete_floor'],
  drywall: ['drywall'],
  plaster: ['plaster'],
  laminate: ['laminate'],
};

const FINISH_ROLES = new Set(['topcoat', 'stain', 'floor_coating', 'clear_finish', 'dryfall']);
const INACTIVE_ROLES: Record<string, string> = {
  thinner_additive: 'Hardener / thinner / additive',
  cleaner_prep: 'Cleaner / surface prep product',
  marking_paint: 'Line marking paint',
  specialty: 'Specialty product',
  roof_coating: 'Roof coating (roofs are not modelled yet)',
  waterproofer: 'Waterproofer / water repellent',
};

/** Tier → rating offsets from the chemistry baseline (estimates, editable per product). */
const TIER_OFFSETS: Record<string, Partial<Ratings>> = {
  premium: { uv: 0.5, abrasion: 0.5 },
  contractor: { uv: -0.5 },
  builder: { uv: -1, abrasion: -0.5, moisture: -0.5 },
};

const yes = (v: string | undefined) => v === '1' || v?.toLowerCase() === 'true';
const num = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const clampRating = (v: number) => Math.min(5, Math.max(1, Math.round(v * 2) / 2));

function mapSubstrateIds(ids: Iterable<string>, unmapped: Record<string, number>): Set<Substrate> {
  const out = new Set<Substrate>();
  for (const id of ids) {
    const mapped = SUBSTRATE_MAP[id];
    if (mapped) mapped.forEach((s) => out.add(s));
    else if (id) unmapped[id] = (unmapped[id] ?? 0) + 1;
  }
  return out;
}

/** Keep the useful start of a "limitations" section; drop safety boilerplate and table debris. */
export function cleanLimitations(text: string): string {
  const cut = text.search(/CRYSTALLINE SILICA|Before using,? carefully read|\bCAUTIONS?\b|\bWARNING\b|AVERTISSEMENT|Non-?photochemically reactive|\blead\b.*\bdust\b/i);
  const kept = (cut >= 0 ? text.slice(0, cut) : text).replace(/\s+/g, ' ').trim();
  const bullets = (kept.match(/•/g) ?? []).length;
  const digits = (kept.match(/\d/g) ?? []).length;
  if (kept.length < 12 || bullets > 2 || digits > kept.length * 0.15) return '';
  return kept.length > 400 ? `${kept.slice(0, 400).replace(/\s+\S*$/, '')}…` : kept;
}

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------

export function convertPackage(t: PackageTables): { products: ConvertedProduct[]; report: PackageReport } {
  const report: PackageReport = {
    total: 0,
    active: 0,
    inactive: {},
    byBrand: {},
    withDatasheetText: 0,
    systemsLinked: 0,
    systemsTextOnly: 0,
    selfPriming: 0,
    exclusions: 0,
    unmappedSubstrates: {},
  };
  const ids = new Set(t.products.map((p) => p.product_id));

  const listed = new Map<string, string[]>();
  const excluded = new Map<string, string[]>();
  for (const r of t.productSubstrates) {
    const target = r.relation === 'excluded' ? excluded : listed;
    target.set(r.product_id, [...(target.get(r.product_id) ?? []), r.substrate_id]);
  }

  const mpiCat = new Map(t.mpiCategories.map((c) => [c.mpi_number, c]));
  const mpiByProduct = new Map<string, Row[]>();
  for (const m of t.productMpi) mpiByProduct.set(m.product_id, [...(mpiByProduct.get(m.product_id) ?? []), m]);

  const systemsByProduct = new Map<string, Map<string, Row[]>>();
  for (const s of t.productSystems) {
    const bySystem = systemsByProduct.get(s.product_id) ?? new Map<string, Row[]>();
    const key = `${s.system_no}|${s.substrate_id}`;
    bySystem.set(key, [...(bySystem.get(key) ?? []), s]);
    systemsByProduct.set(s.product_id, bySystem);
  }

  const products: ConvertedProduct[] = [];
  for (const r of t.products) {
    const id = r.product_id;
    if (!id || !r.brand || !r.product_name) continue;
    const name = r.product_name.replace(/\s+N\/A$/i, '').trim();
    const text = [name, r.product_line, r.resin_vehicle_tds].join(' ');
    const prose = [r.description, r.features, r.usage_text].join(' ').toLowerCase();
    const inactive: string[] = [];

    // Chemistry
    let chemistry: Chemistry | null = r.coating_family ? (FAMILY[r.coating_family] ?? null) : null;
    if (!chemistry) chemistry = inferChemistry(r.resin_vehicle_tds || '') ?? inferChemistry(text);
    if (chemistry && r.role === 'stain') chemistry = chemistry === 'alkyd' ? 'oil_stain' : chemistry === 'acrylic_latex' ? 'acrylic_stain' : chemistry;
    if (chemistry === 'acrylic_latex' && yes(r.dtm)) chemistry = 'dtm_acrylic';
    if (chemistry === 'acrylic_latex' && r.role === 'primer' && /bonding|adhesion/i.test(name)) chemistry = 'bonding_acrylic';
    if (chemistry === 'acrylic_latex' && /elastomeric/i.test(name)) chemistry = 'elastomeric';

    // Category
    const paintAndPrimer = /paint\s*(&|and|\+)\s*primer|peinture\s*(et|&)\s*appr[eê]t/i.test(name);
    let category: Category = 'finish';
    if (yes(r.dtm) || r.role === 'primer_finish') category = 'primer_finish';
    else if ((r.role === 'primer' || r.role === 'block_filler') && !paintAndPrimer) category = 'primer';
    if (/discontinu/i.test(r.product_name)) inactive.push('Discontinued');
    if (/remover|stripper|brightener|cleaner|\bwash\b|d[ée]capant|nettoyant/i.test(name) && r.role !== 'cleaner_prep') {
      inactive.push(INACTIVE_ROLES.cleaner_prep);
    } else if (INACTIVE_ROLES[r.role]) inactive.push(INACTIVE_ROLES[r.role]);
    else if (!FINISH_ROLES.has(r.role) && !['primer', 'primer_finish', 'block_filler'].includes(r.role)) {
      inactive.push(`Unknown product role "${r.role || '?'}"`);
    }
    if (!chemistry) inactive.push('Chemistry not recognised');

    // Interior / exterior: datasheet, then MPI categories, then the name.
    let interior = yes(r.interior);
    let exterior = yes(r.exterior);
    if (!interior && !exterior) {
      for (const m of mpiByProduct.get(id) ?? []) {
        const cat = mpiCat.get(m.mpi_number);
        if (cat) {
          interior ||= yes(cat.interior);
          exterior ||= yes(cat.exterior);
        }
      }
    }
    if (!interior && !exterior) {
      const use = parseUse(name, true);
      interior = !!use?.interior;
      exterior = !!use?.exterior;
    }
    if (!interior && !exterior) {
      inactive.push('Interior/exterior use not stated');
      exterior = true; // placeholder; the product stays inactive until reviewed
    }

    // Sheens
    const sheens = new Set<Sheen>(mapSheens([r.sheen, r.sheens_covered].filter(Boolean).join('|')).ok);

    // Features
    const features = new Set<Feature>();
    if (yes(r.mildew_resistant)) features.add('mildew_resistant');
    if (yes(r.self_priming) || paintAndPrimer) features.add('self_priming');
    if (yes(r.stain_blocking)) features.add('stain_blocking');
    if (yes(r.rust_inhibitive)) features.add('rust_inhibitive');
    if (yes(r.low_temp_application)) features.add('low_temp');
    if (/tannin/.test(prose) || /tannin/i.test(name)) features.add('tannin_blocking');
    if (/alkali/.test(prose)) features.add('alkali_resistant');
    if (/vinyl\s*-?\s*safe/.test(prose) || /vinyl\s*-?\s*safe/i.test(name)) features.add('vinyl_safe');
    if (/bonding/i.test(name)) features.add('bonding');
    if (/chalk/.test(prose)) features.add('chalk_binding');
    if (/breathab|vapou?r[- ]permeable/.test(prose)) features.add('breathable');
    if (/high[- ]build/.test(prose) || /high[- ]build/i.test(name)) features.add('high_build');

    // Ratings: estimates from tier and family, stored as editable overrides.
    const ratings: Partial<Ratings> = {};
    const baseline = chemistry ? CHEMISTRY_INFO[chemistry].baseline : null;
    const tierNote: string[] = [];
    if (baseline) {
      const fam = FAMILY_RATINGS[r.coating_family] ?? {};
      const tier = TIER_OFFSETS[r.tier] ?? {};
      for (const k of RATING_KEYS) {
        let v = fam[k] ?? baseline[k];
        if (tier[k]) v += tier[k]!;
        if (k === 'abrasion' && yes(r.scrub_resistant)) v = Math.max(v, 4);
        if (clampRating(v) !== baseline[k]) ratings[k] = clampRating(v);
      }
      if (TIER_OFFSETS[r.tier]) tierNote.push(`Ratings adjusted for the ${r.tier} tier (estimate).`);
    }

    // Substrates
    const listedSet = mapSubstrateIds(listed.get(id) ?? [], report.unmappedSubstrates);
    const excludedSet = mapSubstrateIds(excluded.get(id) ?? [], report.unmappedSubstrates);
    for (const s of [...excludedSet]) {
      // A substrate both listed and excluded is a parsing conflict: keep neither.
      if (listedSet.has(s)) {
        listedSet.delete(s);
        excludedSet.delete(s);
      }
    }
    // Text-mined "deck" / "floor" mentions are often primer names ("Deck & Siding Primer") or
    // other products cited on the sheet. Only trust them for products made for those surfaces.
    const horizontal = /deck|porch|patio|floor|plancher|galerie|terrasse|garage/i.test(name) || ['stain', 'floor_coating'].includes(r.role);
    if (!horizontal) {
      listedSet.delete('wood_deck');
      listedSet.delete('concrete_floor');
    }
    report.exclusions += excludedSet.size;

    // Manufacturer systems
    const systems: ManufacturerSystem[] = [];
    for (const steps of systemsByProduct.get(id)?.values() ?? []) {
      steps.sort((a, b) => Number(a.step_no) - Number(b.step_no));
      const sub = steps[0].substrate_id;
      const targets: (Substrate | 'any')[] = sub === 'general' ? ['any'] : (SUBSTRATE_MAP[sub] ?? []);
      if (targets.length === 0) continue;
      const first = steps[0];
      const firstText = (first.step_product_text || '').trim();
      let entry: Omit<ManufacturerSystem, 'substrate'> | null = null;
      if (/^SELF-PRIMING/i.test(firstText) || (steps.length > 1 && yes(first.step_is_this_product))) {
        entry = { primerId: null, primerText: firstText.replace(/^SELF-PRIMING:\s*/i, '').slice(0, 300) || null, selfPriming: true };
      } else if (!yes(first.step_is_this_product) && firstText) {
        const linked = first.linked_product_id && ids.has(first.linked_product_id) && first.linked_product_id !== id ? first.linked_product_id : null;
        const coats = first.coats && /^\d+$/.test(first.coats) ? `${first.coats} coat${first.coats === '1' ? '' : 's'} ` : '';
        entry = { primerId: linked, primerText: `${coats}${firstText}`.slice(0, 300), selfPriming: false };
      }
      if (!entry) continue;
      for (const s of targets) {
        const existing = systems.findIndex((x) => x.substrate === s);
        // Keep one entry per substrate, preferring one that names a catalogue primer.
        if (existing === -1) systems.push({ substrate: s, ...entry });
        else if (!systems[existing].primerId && entry.primerId) systems[existing] = { substrate: s, ...entry };
      }
    }
    for (const s of systems) {
      if (s.selfPriming) report.selfPriming++;
      else if (s.primerId) report.systemsLinked++;
      else report.systemsTextOnly++;
    }

    // Notes
    const mpi = [...new Set((mpiByProduct.get(id) ?? []).map((m) => m.mpi_number).filter(Boolean))];
    const notes = [
      r.limitations ? cleanLimitations(r.limitations) : '',
      ...tierNote,
      mpi.length ? `MPI #${mpi.join(', #')}.` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const datasheetText =
      t.fulltext.get(id) ??
      ([r.description, r.features, r.usage_text, r.limitations, r.surface_prep, r.application_tips].filter(Boolean).join('\n\n') || null);
    if (t.fulltext.has(id)) report.withDatasheetText++;

    const product: Product = {
      id,
      brand: r.brand,
      name,
      productLine: r.product_line && r.product_line !== name ? r.product_line : null,
      code: r.product_code || null,
      category,
      chemistry: chemistry ?? 'acrylic_latex',
      interior,
      exterior,
      sheens: [...sheens],
      pricePerGallon: null,
      coverageSqftPerGal: num(r.spread_sqft_gal_min) ?? num(r.spread_sqft_gal_max),
      volumeSolidsPct: num(r.volume_solids_pct),
      vocGL: num(r.voc_g_l),
      minAppTempC: num(r.min_app_temp_c),
      maxAppTempC: null,
      recoatHours: num(r.recoat_hr),
      features: [...features],
      ratings,
      approvedSubstrates: [...listedSet],
      excludedSubstrates: [...excludedSet],
      systems,
      tier: r.tier || null,
      notes: [notes, inactive.length ? `Inactive: ${inactive.join('; ')}.` : ''].filter(Boolean).join(' ') || null,
      datasheetUrl: r.tds_url || null,
      isSample: false,
      active: inactive.length === 0,
    };
    products.push({ product, datasheetText });

    report.total++;
    report.byBrand[r.brand] = (report.byBrand[r.brand] ?? 0) + 1;
    if (product.active) report.active++;
    for (const reason of inactive) report.inactive[reason] = (report.inactive[reason] ?? 0) + 1;
  }
  return { products, report };
}
