import { unzipSync } from 'fflate';
import { CHEMISTRY_INFO } from '../domain/catalog';
import { distanceKm, type ClimateMonth, type ClimateStation } from '../domain/climate';
import type {
  Category,
  Chemistry,
  Feature,
  ManufacturerSystem,
  OdourInfo,
  Product,
  RatingKey,
  Ratings,
  Sheen,
  SiteLimits,
  SpaceType,
  SpaceVerdict,
  Substrate,
  TestResult,
} from '../domain/types';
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
  // v2 extensions (empty when the package doesn't have them)
  specsExt?: Row[];
  testResults?: Row[];
  colors?: Row[];
  climateStations?: Row[];
  climateMonthly?: Row[];
  failureModes?: Row[];
  // v4 extensions
  spaceTypes?: Row[];
  spaceSuitability?: Row[];
  odour?: Row[];
  certifications?: Row[];
  chemistryFlags?: Row[];
  fieldTests?: Row[];
  glossary?: Row[];
  tdsDecoder?: Row[];
}

export interface ConvertedColor {
  brand: string;
  number: string;
  name: string;
  hex: string | null;
  lrv: number;
  lrvSource: string | null;
  peakWallTempC: number | null;
  vinylRisk: 'low' | 'moderate' | 'high';
  exterior: boolean;
}

export interface ConvertedFailureMode {
  id: string;
  nameEn: string;
  nameFr: string | null;
  symptoms: string | null;
  causes: string | null;
  prevention: string | null;
  repair: string | null;
}

/** Reference text for search and answers (field tests, datasheet decoder, glossary). */
export interface ConvertedGuide {
  id: string;
  kind: 'field_test' | 'tds_field' | 'glossary';
  title: string;
  body: string;
}

export interface ConvertedPackage {
  products: ConvertedProduct[];
  colors: ConvertedColor[];
  stations: { station: ClimateStation; months: ClimateMonth[] }[];
  failureModes: ConvertedFailureMode[];
  spaceTypes: SpaceType[];
  guides: ConvertedGuide[];
  report: PackageReport;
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
  /** Products with at least one rating backed by a published test result. */
  measuredRatings: number;
  maxAppTempFilled: number;
  colors: number;
  stations: number;
  failureModes: number;
  /** Products with an odour / emissions profile. */
  odourProfiles: number;
  /** Products flagged for strong solvents that can lift paint underneath. */
  strongSolvents: number;
  spaceTypes: number;
  guides: number;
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
    specsExt: tableFromCsv(find('csv/product_specs_ext.csv') ?? ''),
    testResults: tableFromCsv(find('csv/product_test_results.csv') ?? ''),
    colors: tableFromCsv(find('csv/colors.csv') ?? ''),
    climateStations: tableFromCsv(find('csv/climate_stations.csv') ?? ''),
    climateMonthly: tableFromCsv(find('csv/climate_monthly.csv') ?? ''),
    failureModes: tableFromCsv(find('csv/failure_modes.csv') ?? ''),
    spaceTypes: tableFromCsv(find('csv/space_types.csv') ?? ''),
    spaceSuitability: tableFromCsv(find('csv/product_space_suitability.csv') ?? ''),
    odour: tableFromCsv(find('csv/product_odour_emissions.csv') ?? ''),
    certifications: tableFromCsv(find('csv/product_certifications.csv') ?? ''),
    chemistryFlags: tableFromCsv(find('csv/product_chemistry_flags.csv') ?? ''),
    fieldTests: tableFromCsv(find('csv/field_tests.csv') ?? ''),
    glossary: tableFromCsv(find('csv/glossary_en_fr.csv') ?? ''),
    tdsDecoder: tableFromCsv(find('csv/tds_decoder.csv') ?? ''),
  };
}

export const PACKAGE_FILES = [
  'csv/products.csv',
  'csv/product_substrates.csv',
  'csv/product_systems.csv',
  'csv/product_mpi.csv',
  'csv/mpi_categories.csv',
  'csv/product_specs_ext.csv',
  'csv/product_test_results.csv',
  'csv/colors.csv',
  'csv/climate_stations.csv',
  'csv/climate_monthly.csv',
  'csv/failure_modes.csv',
  'csv/space_types.csv',
  'csv/product_space_suitability.csv',
  'csv/product_odour_emissions.csv',
  'csv/product_certifications.csv',
  'csv/product_chemistry_flags.csv',
  'csv/field_tests.csv',
  'csv/glossary_en_fr.csv',
  'csv/tds_decoder.csv',
  'tds_fulltext.jsonl',
];
const WANTED = PACKAGE_FILES;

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

const PRIMER_NAME = /\b(primers?|primaire|appr[eê]t|sealer|scellant|undercoater|sous-couche|surfacer|block filler|bouche-pores)\b/i;
const CLEAR_NAME = /\bclear\b|polycrylic|varnish|vernis|spar urethane|lacquer|laque|stays clear|incolore|minwax/i;
const ROOF_NAME = /\broof|toiture|\btoit\b|uniflex/i;
/** Products for one special job (heat, flashing, fire protection): only on request, never as a general pick. */
const SPECIALTY_NAME = /hi-?temp|high[- ]temp|heat[- ]?(flex|resist)|hautes? temp[eé]rature|liquid flashing|intumesc/i;
const CLEAR_FINISH = 'Clear finish (natural-wood finishing is not modelled yet)';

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
  const kept = (cut >= 0 ? text.slice(0, cut) : text).replace(/\s+/g, ' ').replace(/^[•·\s]+/, '').trim();
  const bullets = (kept.match(/•/g) ?? []).length;
  const digits = (kept.match(/\d/g) ?? []).length;
  if (kept.length < 12 || bullets > 2 || digits > kept.length * 0.15) return '';
  return kept.length > 400 ? `${kept.slice(0, 400).replace(/\s+\S*$/, '')}…` : kept;
}

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------

export function convertPackage(t: PackageTables): ConvertedPackage {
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
    measuredRatings: 0,
    maxAppTempFilled: 0,
    colors: 0,
    stations: 0,
    failureModes: 0,
    odourProfiles: 0,
    strongSolvents: 0,
    spaceTypes: 0,
    guides: 0,
  };
  const specsById = new Map((t.specsExt ?? []).map((s) => [s.product_id, s]));
  const testsById = new Map<string, Row[]>();
  for (const tr of t.testResults ?? []) testsById.set(tr.product_id, [...(testsById.get(tr.product_id) ?? []), tr]);
  const ids = new Set(t.products.map((p) => p.product_id));
  const odourById = new Map((t.odour ?? []).map((o) => [o.product_id, o]));
  const flagsById = new Map((t.chemistryFlags ?? []).map((f) => [f.product_id, f]));
  const certsById = new Map<string, Set<string>>();
  for (const c of t.certifications ?? []) {
    if (!c.product_id || !c.certification) continue;
    certsById.set(c.product_id, (certsById.get(c.product_id) ?? new Set()).add(c.certification));
  }
  const spaceById = new Map<string, Record<string, SpaceVerdict>>();
  for (const s of t.spaceSuitability ?? []) {
    const v = toSpaceVerdict(s);
    if (!v) continue;
    spaceById.set(s.product_id, { ...(spaceById.get(s.product_id) ?? {}), [s.space_id]: v });
  }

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
    // "Stain blocking" primers and paints are not stains.
    if (chemistry === 'acrylic_stain' && /stain[- ]?block/i.test(name)) chemistry = /shellac/i.test(name) ? 'shellac' : 'acrylic_latex';

    // Category
    const paintAndPrimer = /paint\s*(&|and|\+)\s*primer|peinture\s*(et|&)\s*appr[eê]t/i.test(name);
    // The name is a better guide than the extracted role for primers, clear finishes and roof products.
    const namedPrimer = PRIMER_NAME.test(name) && !paintAndPrimer;
    const namedPrimerFinish = /primer\s*(\/|&|and|\+|-)\s*finish|appr[eê]t\s*(et|&|\/)\s*fini/i.test(name);
    let category: Category = 'finish';
    if (namedPrimerFinish || r.role === 'primer_finish') category = 'primer_finish';
    else if ((r.role === 'primer' || r.role === 'block_filler' || namedPrimer) && !paintAndPrimer) category = 'primer';
    else if (yes(r.dtm)) category = 'primer_finish';
    if (/discontinu/i.test(r.product_name)) inactive.push('Discontinued');
    if (/remover|stripper|brightener|cleaner|\bwash\b|d[ée]capant|nettoyant/i.test(name) && r.role !== 'cleaner_prep') {
      inactive.push(INACTIVE_ROLES.cleaner_prep);
    } else if (ROOF_NAME.test(name) && r.role !== 'roof_coating') {
      inactive.push(INACTIVE_ROLES.roof_coating);
    } else if (SPECIALTY_NAME.test(name) && r.role !== 'specialty') {
      inactive.push('Specialty product (high-heat, flashing or fire protection)');
    } else if ((r.role === 'clear_finish' || CLEAR_NAME.test(name)) && r.role !== 'stain' && !/primer|appr[eê]t|undercoater/i.test(name)) {
      inactive.push(CLEAR_FINISH);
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

    // Extended datasheet fields (v2 packages)
    const spec = specsById.get(id);
    const saysNoImmersion = /not (?:be )?(?:recommended|suitable|intended|for)[^.]{0,80}immersion|immersion[^.]{0,20}not recommended/i.test(
      `${r.limitations} ${r.usage_text} ${t.fulltext.get(id) ?? ''}`,
    );
    if (spec?.immersion_rated === '1' && spec.not_for_immersion !== '1' && !saysNoImmersion) features.add('immersion_rated');
    if (spec?.cold_weather_product === '1' && (num(r.min_app_temp_c) ?? 99) <= 5) features.add('low_temp');
    const siteLimits = spec ? toSiteLimits(spec) : null;

    // Emissions / odour and solvents (v4 packages: safety data sheets + datasheet claims)
    const od = odourById.get(id);
    const waterborne = od?.carrier === 'water' || /water[- ]?based|waterborne|[aà] base d'eau/i.test(name);
    if (flagsById.get(id)?.strong_solvent_lift_risk === '1' && !waterborne) features.add('strong_solvents');
    const odour = od ? toOdour(od, chemistry) : null;
    const vocGL = num(r.voc_g_l);
    const certifications = [...new Set([...(certsById.get(id) ?? []), ...(od?.certifications ?? '').split('|').filter(Boolean)])]
      // Drop claims the product's own numbers contradict (text-mined from another product on the sheet).
      .filter((c) => !(c === 'zero_voc_claim' && vocGL !== null && vocGL > 5))
      .filter((c) => !(/low_odour|odourless/.test(c) && odour !== null && odour.score >= 3))
      .sort();
    const maxAppTempC = num(spec?.max_app_temp_c);
    if (maxAppTempC !== null) report.maxAppTempFilled++;

    // Published test results
    const testResults: TestResult[] = [];
    for (const tr of testsById.get(id) ?? []) {
      const value = num(tr.value);
      if (value !== null && tr.test) testResults.push({ test: tr.test, value, unit: tr.unit || '', method: tr.method || null });
    }

    // Ratings: measured where the datasheet publishes a test, otherwise tier estimates.
    const ratings: Partial<Ratings> = {};
    const ratingEvidence: Partial<Record<RatingKey, string>> = {};
    const baseline = chemistry ? CHEMISTRY_INFO[chemistry].baseline : null;
    const tierNote: string[] = [];
    if (baseline) {
      const measured = measuredRatings(testResults, baseline);
      if (Object.keys(measured).length) report.measuredRatings++;
      const fam = FAMILY_RATINGS[r.coating_family] ?? {};
      const tier = TIER_OFFSETS[r.tier] ?? {};
      let tierUsed = false;
      for (const k of RATING_KEYS) {
        let v: number;
        if (measured[k]) {
          v = measured[k]!.rating;
          ratingEvidence[k] = measured[k]!.evidence;
        } else {
          v = fam[k] ?? baseline[k];
          if (tier[k]) {
            v += tier[k]!;
            tierUsed = true;
            ratingEvidence[k] = `${r.tier} tier (estimate)`;
          }
          if (k === 'abrasion' && yes(r.scrub_resistant) && v < 4) {
            v = 4;
            ratingEvidence[k] = 'datasheet says scrub resistant';
          }
        }
        if (clampRating(v) !== baseline[k]) ratings[k] = clampRating(v);
        else delete ratingEvidence[k];
      }
      if (tierUsed) tierNote.push(`Some ratings adjusted for the ${r.tier} tier (estimate).`);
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
      maxAppTempC,
      recoatHours: num(r.recoat_hr),
      features: [...features],
      ratings,
      approvedSubstrates: [...listedSet],
      excludedSubstrates: [...excludedSet],
      systems,
      tier: r.tier || null,
      testResults,
      ratingEvidence,
      siteLimits,
      odour,
      certifications,
      spaceLimits: spaceById.get(id) ?? {},
      notes: [notes, inactive.length ? `Inactive: ${inactive.join('; ')}.` : ''].filter(Boolean).join(' ') || null,
      datasheetUrl: r.tds_url || null,
      isSample: false,
      active: inactive.length === 0,
    };
    products.push({ product, datasheetText });

    report.total++;
    report.byBrand[r.brand] = (report.byBrand[r.brand] ?? 0) + 1;
    if (product.active) report.active++;
    if (odour) report.odourProfiles++;
    if (features.has('strong_solvents')) report.strongSolvents++;
    for (const reason of inactive) report.inactive[reason] = (report.inactive[reason] ?? 0) + 1;
  }
  const colors = (t.colors ?? []).map(toColor).filter((c): c is ConvertedColor => !!c);
  const stations = convertStations(t.climateStations ?? [], t.climateMonthly ?? []);
  const failureModes: ConvertedFailureMode[] = (t.failureModes ?? [])
    .filter((f) => f.failure_id && f.name_en)
    .map((f) => ({
      id: f.failure_id,
      nameEn: f.name_en,
      nameFr: f.name_fr || null,
      symptoms: f.symptoms || null,
      causes: f.causes || null,
      prevention: f.prevention || null,
      repair: f.repair || null,
    }));
  const spaceTypes = (t.spaceTypes ?? []).map(toSpaceType).filter((s): s is SpaceType => !!s);
  const guides = toGuides(t);
  report.colors = colors.length;
  report.stations = stations.length;
  report.failureModes = failureModes.length;
  report.spaceTypes = spaceTypes.length;
  report.guides = guides.length;
  return { products, colors, stations, failureModes, spaceTypes, guides, report };
}

// ---------------------------------------------------------------------------
// v2 helpers
// ---------------------------------------------------------------------------

/**
 * Published test results → 1–5 ratings. A measured value is trusted, but kept
 * within one level of the chemistry's typical value so a mis-parsed number
 * can't swing a recommendation. Mandrel bend and accelerated-weathering hours
 * are shown but not used: they're reported too inconsistently across sheets.
 */
const TEST_RATINGS: { test: string; key: RatingKey; label: string; level: (v: number) => number }[] = [
  { test: 'elongation_pct', key: 'flexibility', label: 'elongation', level: (v) => (v >= 300 ? 5 : v >= 150 ? 4.5 : v >= 75 ? 4 : v >= 30 ? 3 : v >= 10 ? 2 : 1) },
  { test: 'perm_rating', key: 'breathability', label: 'vapour permeability', level: (v) => (v >= 20 ? 5 : v >= 10 ? 4 : v >= 5 ? 3 : v >= 1 ? 2 : 1) },
  { test: 'scrub_cycles', key: 'abrasion', label: 'scrub resistance', level: (v) => (v >= 2000 ? 5 : v >= 1000 ? 4.5 : v >= 600 ? 4 : v >= 300 ? 3 : 2) },
  { test: 'abrasion_taber_mg', key: 'abrasion', label: 'Taber abrasion loss', level: (v) => (v <= 40 ? 5 : v <= 70 ? 4.5 : v <= 100 ? 4 : v <= 130 ? 3.5 : 3) },
  { test: 'humidity_resistance', key: 'moisture', label: 'humidity resistance', level: (v) => (v >= 1000 ? 5 : v >= 500 ? 4.5 : v >= 250 ? 4 : 3) },
  { test: 'salt_spray', key: 'moisture', label: 'salt spray', level: (v) => (v >= 1000 ? 5 : v >= 500 ? 4.5 : v >= 250 ? 4 : 3.5) },
];

export function measuredRatings(tests: TestResult[], baseline: Ratings): Partial<Record<RatingKey, { rating: number; evidence: string }>> {
  const out: Partial<Record<RatingKey, { rating: number; evidence: string; raw: number }>> = {};
  for (const t of tests) {
    const rule = TEST_RATINGS.find((x) => x.test === t.test);
    if (!rule) continue;
    const raw = rule.level(t.value);
    if (out[rule.key] && out[rule.key]!.raw >= raw) continue;
    const bounded = Math.min(baseline[rule.key] + 1, Math.max(baseline[rule.key] - 1, raw));
    const method = t.method ? `, ${t.method}` : '';
    const limited = bounded !== raw ? ' (kept within 1 level of the typical value)' : '';
    out[rule.key] = { rating: bounded, raw, evidence: `Measured: ${rule.label} ${t.value} ${t.unit}${method}${limited}` };
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { rating: v!.rating, evidence: v!.evidence }]));
}

function toSiteLimits(s: Row): SiteLimits | null {
  const limits: SiteLimits = {
    maxRhPct: num(s.max_rh_pct),
    dewPointMarginC: num(s.dew_point_margin_c),
    substrateMoistureMaxPct: num(s.substrate_moisture_max_pct),
    substratePhMax: num(s.substrate_ph_max),
    masonryCureDaysMin: num(s.masonry_cure_days_min),
    maxRecoatHours: num(s.max_recoat_hr),
    freezeSensitive: yes(s.freeze_sensitive) && !yes(s.freeze_thaw_stable),
  };
  const any = Object.entries(limits).some(([k, v]) => (k === 'freezeSensitive' ? v : v !== null));
  return any ? limits : null;
}

function toColor(c: Row): ConvertedColor | null {
  const lrv = num(c.lrv);
  if (!c.brand || !c.color_number || lrv === null) return null;
  const risk = c.vinyl_distortion_risk_est === 'high' || c.vinyl_distortion_risk_est === 'moderate' ? c.vinyl_distortion_risk_est : 'low';
  return {
    brand: c.brand,
    number: c.color_number,
    name: c.color_name || c.color_number,
    hex: /^[0-9a-f]{6}$/i.test(c.hex ?? '') ? `#${c.hex}` : null,
    lrv: Math.round(lrv * 10) / 10,
    lrvSource: c.lrv_source || null,
    peakWallTempC: num(c.peak_wall_temp_c_at_32c_est),
    vinylRisk: risk,
    exterior: c.exterior_available !== '0',
  };
}

function convertStations(stations: Row[], monthly: Row[]): { station: ClimateStation; months: ClimateMonth[] }[] {
  const byStation = new Map<string, Row[]>();
  for (const m of monthly) byStation.set(m.climate_id, [...(byStation.get(m.climate_id) ?? []), m]);
  const out: { station: ClimateStation; months: ClimateMonth[] }[] = [];
  for (const s of stations) {
    const lat = num(s.lat);
    const lon = num(s.lon);
    if (!s.climate_id || !s.station_name || lat === null || lon === null) continue;
    const months: ClimateMonth[] = (byStation.get(s.climate_id) ?? [])
      .map((m) => ({
        month: Number(m.month),
        meanMaxC: num(m.mean_max_c),
        meanMinC: num(m.mean_min_c),
        rh0600Pct: num(m.rh_0600_pct),
        rh1500Pct: num(m.rh_1500_pct),
        dawnMarginC: num(m.dawn_condensation_margin_c),
        freezeThawDays: num(m.freeze_thaw_days_est),
        paintDaysLatex: num(m.paint_days_latex_est),
        paintDaysLowTempLatex: num(m.paint_days_low_temp_latex_est),
        rainDays: num(m.days_rain_ge_0_2mm),
      }))
      .filter((m) => m.month >= 1 && m.month <= 12)
      .sort((a, b) => a.month - b.month);
    const season = months.filter((m) => m.month >= 5 && m.month <= 10 && m.rh0600Pct !== null && m.rh1500Pct !== null);
    const rh = season.length ? season.reduce((a, m) => a + (m.rh0600Pct! + m.rh1500Pct!) / 2, 0) / season.length : null;
    out.push({
      station: {
        id: s.climate_id,
        name: s.station_name,
        province: s.province,
        lat,
        lon,
        coldestMonthMeanMinC: num(s.coldest_month_mean_min_c),
        warmestMonthMeanMaxC: num(s.warmest_month_mean_max_c),
        tempSwingC: num(s.annual_temp_swing_c),
        freezeThawDays: num(s.annual_freeze_thaw_days_est),
        latexPaintDays: num(s.annual_paint_days_latex_est),
        latexSeasonMonths: (s.exterior_latex_season_months || '').split('|').map(Number).filter((n) => n >= 1 && n <= 12),
        paintingSeasonRhPct: rh === null ? null : Math.round(rh * 10) / 10,
        lastSpringFrostDoy: num(s.last_spring_frost),
        firstFallFrostDoy: num(s.first_fall_frost),
      },
      months,
    });
  }
  borrowHumidity(out);
  return out;
}

/** Max distance to borrow humidity / dew-point normals from another station. */
const HUMIDITY_BORROW_KM = 150;

/**
 * Only some stations (mostly airports) measure humidity. For the others, take
 * the humidity and morning-dew figures from the nearest station that has them.
 */
function borrowHumidity(all: { station: ClimateStation; months: ClimateMonth[] }[]) {
  const donors = all.filter((s) => s.station.paintingSeasonRhPct !== null);
  for (const s of all) {
    if (s.station.paintingSeasonRhPct !== null) continue;
    let best: (typeof donors)[number] | null = null;
    let bestKm = Infinity;
    for (const d of donors) {
      const km = distanceKm(s.station.lat, s.station.lon, d.station.lat, d.station.lon);
      if (km < bestKm) {
        best = d;
        bestKm = km;
      }
    }
    if (!best || bestKm > HUMIDITY_BORROW_KM) continue;
    s.station.paintingSeasonRhPct = best.station.paintingSeasonRhPct;
    s.station.humidityFrom = `${best.station.name} (${Math.round(bestKm)} km)`;
    for (const m of s.months) {
      const dm = best.months.find((x) => x.month === m.month);
      if (!dm) continue;
      m.rh0600Pct ??= dm.rh0600Pct;
      m.rh1500Pct ??= dm.rh1500Pct;
      m.dawnMarginC ??= dm.dawnMarginC;
    }
  }
}

// ---------------------------------------------------------------------------
// v4 helpers
// ---------------------------------------------------------------------------

const TWO_PART: ReadonlySet<Chemistry> = new Set<Chemistry>(['epoxy_2k', 'polyurethane_2k']);

function toOdour(o: Row, chemistry: Chemistry | null): OdourInfo | null {
  const score = num(o.odour_score_0_5);
  if (score === null) return null;
  const healthFlags = (o.health_flags || '')
    .split(';')
    .map((f) => f.trim())
    .filter(Boolean)
    // The package sometimes tags 1-part products as two-component; trust the chemistry.
    .filter((f) => !/^two-component/i.test(f) || (chemistry !== null && TWO_PART.has(chemistry)));
  return { score, level: o.odour_level || '', reoccupancyHours: num(o.reoccupancy_hours_est), healthFlags };
}

/** "product not rated for interior/exterior" is already handled by the interior/exterior filter. */
const LOCATION_REASON = /^product not rated for (interior|exterior)$/i;

function toSpaceVerdict(s: Row): SpaceVerdict | null {
  const verdict = s.verdict;
  if (verdict !== 'not_suitable' && verdict !== 'after_hours_only' && verdict !== 'verify') return null;
  const reasons = (s.reasons || '')
    .split(';')
    .map((r) => r.trim())
    .filter((r) => r && !LOCATION_REASON.test(r));
  if (verdict === 'not_suitable' && reasons.length === 0) return null;
  return { verdict, reasons: reasons.join('; ') || null };
}

function toSpaceType(s: Row): SpaceType | null {
  if (!s.space_id || !s.name_en) return null;
  return {
    id: s.space_id,
    nameEn: s.name_en,
    nameFr: s.name_fr || null,
    notes: s.notes || null,
    preferredCertifications: (s.preferred_certifications || '').split('|').filter(Boolean),
    maxOdourScore: num(s.max_odour_score),
    maxVocGL: num(s.max_voc_g_l),
    waterborneOnly: yes(s.waterborne_only),
  };
}

const slug = (v: string) =>
  v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

function toGuides(t: PackageTables): ConvertedGuide[] {
  const out: ConvertedGuide[] = [];
  const line = (label: string, v: string | undefined) => (v ? `${label}: ${v}` : '');
  for (const f of t.fieldTests ?? []) {
    if (!f.test_id || !f.name) continue;
    out.push({
      id: `field_test:${f.test_id}`,
      kind: 'field_test',
      title: f.name,
      body: [
        line('Tells you', f.tells_you),
        line('Tools', f.tools),
        line('Procedure', f.procedure),
        line('Interpretation', f.interpretation),
        line('Standard', f.standard),
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }
  for (const d of t.tdsDecoder ?? []) {
    if (!d.field) continue;
    out.push({
      id: `tds_field:${slug(d.db_column || d.field)}`,
      kind: 'tds_field',
      title: `Datasheet: ${d.field}${d.unit ? ` (${d.unit})` : ''}`,
      body: [
        d.what_it_means,
        line('How to use it', d.how_to_use),
        line('Better', d.better && d.better !== 'n/a' ? d.better : ''),
        line('Typical range', d.typical_range),
        line('Red flags', d.red_flags),
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }
  const seen = new Set<string>();
  for (const g of t.glossary ?? []) {
    if (!g.term_en || !g.term_fr) continue;
    const id = `glossary:${slug(g.term_en)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, kind: 'glossary', title: g.term_en, body: g.term_fr });
  }
  return out;
}
