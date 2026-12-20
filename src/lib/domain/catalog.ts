import type {
  Chemistry,
  Condition,
  ExistingCoating,
  Feature,
  Humidity,
  Moisture,
  Category,
  Ratings,
  Sheen,
  Substrate,
  Sun,
  Traffic,
} from './types';

/**
 * Generic coating-chemistry knowledge. Baseline ratings are what a typical
 * product of that chemistry achieves; individual products override them from
 * their datasheet (e.g. a premium acrylic gets uv: 5).
 */
export const CHEMISTRY_INFO: Record<
  Chemistry,
  { label: string; short: string; description: string; baseline: Ratings }
> = {
  acrylic_latex: {
    label: '100% acrylic latex',
    short: 'Acrylic',
    description: 'Waterborne 100% acrylic. Flexible, UV-stable, breathable. Default for most exterior work.',
    baseline: { flexibility: 4, uv: 4, moisture: 4, abrasion: 3, mildew: 3, breathability: 4 },
  },
  vinyl_acrylic: {
    label: 'Vinyl / styrene acrylic (economy latex)',
    short: 'Vinyl-acr.',
    description: 'Economy latex. Fine indoors on low-wear walls; weak UV and water resistance outside.',
    baseline: { flexibility: 3, uv: 2, moisture: 2, abrasion: 2, mildew: 2, breathability: 4 },
  },
  alkyd: {
    label: 'Alkyd / oil (solvent-borne)',
    short: 'Alkyd',
    description: 'Hard, good penetration and adhesion on wood and steel. Becomes brittle and chalks/yellows in sun.',
    baseline: { flexibility: 2, uv: 2, moisture: 4, abrasion: 4, mildew: 2, breathability: 2 },
  },
  waterborne_alkyd: {
    label: 'Waterborne alkyd (hybrid)',
    short: 'WB alkyd',
    description: 'Alkyd-like flow and hardness with water clean-up. Trim, doors, cabinets.',
    baseline: { flexibility: 3, uv: 3, moisture: 4, abrasion: 4, mildew: 3, breathability: 3 },
  },
  urethane_acrylic: {
    label: 'Urethane-modified acrylic',
    short: 'Ureth.-acr.',
    description: 'Acrylic toughened with urethane: block and abrasion resistance for doors, trim, floors.',
    baseline: { flexibility: 3, uv: 4, moisture: 4, abrasion: 5, mildew: 3, breathability: 3 },
  },
  elastomeric: {
    label: 'Elastomeric acrylic',
    short: 'Elastomeric',
    description: 'Very high-build, very flexible. Bridges hairline cracks in masonry and stucco. Low vapour permeability.',
    baseline: { flexibility: 5, uv: 4, moisture: 5, abrasion: 2, mildew: 3, breathability: 2 },
  },
  dtm_acrylic: {
    label: 'Direct-to-metal (DTM) acrylic',
    short: 'DTM',
    description: 'Waterborne acrylic with rust inhibitors, made to go directly on metal as primer and finish.',
    baseline: { flexibility: 3, uv: 4, moisture: 4, abrasion: 3, mildew: 3, breathability: 3 },
  },
  bonding_acrylic: {
    label: 'Acrylic bonding primer',
    short: 'Bonding',
    description: 'Adhesion-promoting primer for slick, glossy or hard-to-coat surfaces (vinyl, PVC, laminate, glossy paint).',
    baseline: { flexibility: 4, uv: 2, moisture: 3, abrasion: 2, mildew: 3, breathability: 3 },
  },
  epoxy_2k: {
    label: '2-component epoxy',
    short: 'Epoxy 2K',
    description: 'Excellent adhesion, chemical and abrasion resistance. Chalks heavily in sunlight; rigid.',
    baseline: { flexibility: 1, uv: 1, moisture: 5, abrasion: 5, mildew: 4, breathability: 1 },
  },
  polyurethane_2k: {
    label: '2-component polyurethane',
    short: 'PU 2K',
    description: 'High-performance topcoat with excellent gloss and UV retention, usually over epoxy.',
    baseline: { flexibility: 3, uv: 5, moisture: 5, abrasion: 5, mildew: 4, breathability: 1 },
  },
  shellac: {
    label: 'Shellac primer',
    short: 'Shellac',
    description: 'Fast-drying stain and odour blocker that sticks to almost anything. Interior and spot priming.',
    baseline: { flexibility: 1, uv: 1, moisture: 2, abrasion: 2, mildew: 2, breathability: 2 },
  },
  silicate: {
    label: 'Mineral silicate',
    short: 'Silicate',
    description: 'Mineral paint that bonds chemically with masonry. Highly breathable and UV-stable; needs a mineral substrate.',
    baseline: { flexibility: 2, uv: 5, moisture: 4, abrasion: 3, mildew: 4, breathability: 5 },
  },
  silicone: {
    label: 'Silicone resin',
    short: 'Silicone',
    description: 'Water-repellent yet breathable masonry finish, good dirt pick-up resistance.',
    baseline: { flexibility: 3, uv: 5, moisture: 5, abrasion: 3, mildew: 4, breathability: 5 },
  },
  acrylic_stain: {
    label: 'Acrylic solid / semi-solid stain',
    short: 'Acr. stain',
    description: 'Thin, flexible film stain for siding and decks.',
    baseline: { flexibility: 4, uv: 3, moisture: 4, abrasion: 2, mildew: 3, breathability: 4 },
  },
  oil_stain: {
    label: 'Penetrating oil stain',
    short: 'Oil stain',
    description: 'Soaks into bare wood without forming a film, so it can\'t peel. Needs periodic re-coating.',
    // UV 3: pigmented penetrating stains fade and need recoating, but they don't fail by peeling.
    baseline: { flexibility: 5, uv: 3, moisture: 3, abrasion: 3, mildew: 2, breathability: 5 },
  },
};

export type SubstrateGroup = 'Wood' | 'Siding & trim' | 'Metal' | 'Masonry & concrete' | 'Interior';

export interface SubstrateInfo {
  label: string;
  group: SubstrateGroup;
  /** 1 (dimensionally stable) – 5 (moves a lot with temperature/moisture). */
  movement: number;
  interior: boolean;
  exterior: boolean;
  masonry: boolean;
  wood: boolean;
  /** Minimum abrasion/moisture demands that come with the surface itself (floors, decks). */
  abrasionFloor?: number;
  moistureFloor?: number;
  prep: string[];
}

export const SUBSTRATE_INFO: Record<Substrate, SubstrateInfo> = {
  wood_softwood: {
    label: 'Wood – new softwood (pine, spruce)',
    group: 'Wood',
    movement: 3,
    interior: true,
    exterior: true,
    masonry: false,
    wood: true,
    prep: ['Sand off mill glaze on new boards.', 'Spot-prime knots with a stain-blocking (shellac) primer.'],
  },
  wood_cedar: {
    label: 'Wood – cedar / redwood (tannin-rich)',
    group: 'Wood',
    movement: 3,
    interior: true,
    exterior: true,
    masonry: false,
    wood: true,
    prep: ['Use a tannin-blocking primer under any waterborne paint or solid stain.', 'Let the primer cure fully before topcoating.'],
  },
  wood_weathered: {
    label: 'Wood – weathered / grey',
    group: 'Wood',
    movement: 3,
    interior: false,
    exterior: true,
    masonry: false,
    wood: true,
    prep: ['Sand or brush down to bright, sound wood: grey degraded fibres must go.', 'Prime with a penetrating primer.'],
  },
  wood_pressure_treated: {
    label: 'Wood – pressure treated',
    group: 'Wood',
    movement: 4,
    interior: false,
    exterior: true,
    masonry: false,
    wood: true,
    prep: ['Let new treated lumber dry (often several weeks to months): water drops should soak in, not bead.'],
  },
  wood_deck: {
    label: 'Wood – deck / horizontal walking surface',
    group: 'Wood',
    movement: 4,
    interior: false,
    exterior: true,
    masonry: false,
    wood: true,
    abrasionFloor: 4,
    moistureFloor: 4,
    prep: ['Clean and brighten the wood; strip any failing film.', 'Let dry at least 48 h after washing.'],
  },
  engineered_wood: {
    label: 'Engineered wood / hardboard siding',
    group: 'Siding & trim',
    movement: 2,
    interior: false,
    exterior: true,
    masonry: false,
    wood: true,
    prep: ['Seal all cut edges.', "Follow the siding manufacturer's coating requirements (it affects their warranty)."],
  },
  fiber_cement: {
    label: 'Fibre cement siding',
    group: 'Siding & trim',
    movement: 1,
    interior: false,
    exterior: true,
    masonry: false,
    wood: false,
    prep: ['Most boards are factory-primed: clean and topcoat within the manufacturer\'s window.'],
  },
  vinyl_siding: {
    label: 'Vinyl siding',
    group: 'Siding & trim',
    movement: 5,
    interior: false,
    exterior: true,
    masonry: false,
    wood: false,
    prep: ['Wash off chalk and mildew, rinse well.', 'Stay at or lighter than the original colour, or use a vinyl-safe colour formula.'],
  },
  pvc_trim: {
    label: 'Cellular PVC trim',
    group: 'Siding & trim',
    movement: 4,
    interior: false,
    exterior: true,
    masonry: false,
    wood: false,
    prep: ['Scuff and wipe with alcohol to remove mould-release residue.', 'Prefer light or vinyl-safe colours.'],
  },
  aluminum: {
    label: 'Aluminum (siding, fascia, soffit)',
    group: 'Metal',
    movement: 3,
    interior: true,
    exterior: true,
    masonry: false,
    wood: false,
    prep: ['Remove chalky factory finish (wipe with a dark cloth to check).', 'Scuff-sand glossy areas.'],
  },
  galvanized: {
    label: 'Galvanized steel',
    group: 'Metal',
    movement: 2,
    interior: true,
    exterior: true,
    masonry: false,
    wood: false,
    prep: ['Degrease (detergent wash or solvent wipe).', 'New galvanizing: scuff or etch, then do a tape adhesion test.'],
  },
  steel: {
    label: 'Steel – bare or rusty (ferrous)',
    group: 'Metal',
    movement: 2,
    interior: true,
    exterior: true,
    masonry: false,
    wood: false,
    prep: ['Remove loose rust and mill scale (wire brush / grinder, or blast for best results).', 'Prime the same day to avoid flash rust.'],
  },
  concrete_new: {
    label: 'Concrete / masonry – new (< 28 days)',
    group: 'Masonry & concrete',
    movement: 1,
    interior: true,
    exterior: true,
    masonry: true,
    wood: false,
    prep: ['Ideally wait 28 days. Check surface pH (aim for < 10) with a pH pencil.', 'Remove laitance and form-release agents.'],
  },
  concrete_cured: {
    label: 'Concrete / block – cured walls',
    group: 'Masonry & concrete',
    movement: 1,
    interior: true,
    exterior: true,
    masonry: true,
    wood: false,
    prep: ['Remove efflorescence and fix the moisture source first.', 'Fill bug holes on block if a smooth finish is wanted.'],
  },
  concrete_floor: {
    label: 'Concrete floor (garage, basement)',
    group: 'Masonry & concrete',
    movement: 1,
    interior: true,
    exterior: true,
    masonry: true,
    wood: false,
    abrasionFloor: 4.5,
    moistureFloor: 3,
    prep: ['Grind or etch to an open profile; degrease oil spots.', 'Tape a plastic sheet down for 16–24 h: if it fogs underneath, the slab has a moisture problem.'],
  },
  brick: {
    label: 'Brick',
    group: 'Masonry & concrete',
    movement: 1,
    interior: true,
    exterior: true,
    masonry: true,
    wood: false,
    prep: ['Repoint failing mortar first.', 'Never seal moisture in: in freeze-thaw climates trapped water spalls brick.'],
  },
  stucco: {
    label: 'Stucco',
    group: 'Masonry & concrete',
    movement: 2,
    interior: false,
    exterior: true,
    masonry: true,
    wood: false,
    prep: ['Patch cracks with an elastomeric patching compound.', 'New stucco: let cure ~28 days or use an alkali-resistant primer.'],
  },
  drywall: {
    label: 'Drywall',
    group: 'Interior',
    movement: 1,
    interior: true,
    exterior: false,
    masonry: false,
    wood: false,
    prep: ['Sand joint compound smooth and dust off.', 'Prime new drywall (PVA / drywall primer) to even out porosity and avoid flashing.'],
  },
  plaster: {
    label: 'Plaster',
    group: 'Interior',
    movement: 1,
    interior: true,
    exterior: false,
    masonry: true,
    wood: false,
    prep: ['New plaster is alkaline: let it cure or use an alkali-resistant primer.', 'Repair cracks and loose areas.'],
  },
  laminate: {
    label: 'Laminate / melamine (cabinets)',
    group: 'Interior',
    movement: 1,
    interior: true,
    exterior: false,
    masonry: false,
    wood: false,
    prep: ['Degrease thoroughly, scuff with 220 grit, remove dust.', 'Bonding primer is mandatory. Test adhesion (tape test) after 7 days before handing over.'],
  },
};

export const SUBSTRATE_GROUPS: SubstrateGroup[] = ['Wood', 'Siding & trim', 'Metal', 'Masonry & concrete', 'Interior'];

export const FEATURE_INFO: Record<Feature, { label: string; description: string }> = {
  self_priming: { label: 'Self-priming', description: 'Can be applied directly on most bare substrates listed on its datasheet.' },
  stain_blocking: { label: 'Stain blocking', description: 'Blocks water, smoke, marker and knot stains.' },
  tannin_blocking: { label: 'Tannin blocking', description: 'Stops tannin bleed from cedar, redwood and similar woods.' },
  rust_inhibitive: { label: 'Rust inhibitive', description: 'Contains corrosion inhibitors for ferrous metal.' },
  alkali_resistant: { label: 'Alkali resistant', description: 'Tolerates the high pH of masonry, stucco, plaster and fibre cement.' },
  bonding: { label: 'Bonding / adhesion promoter', description: 'Formulated to stick to slick, glossy or non-porous surfaces.' },
  chalk_binding: { label: 'Chalk binding', description: 'Binds light residual chalk on old paint or siding.' },
  mildew_resistant: { label: 'Mildew resistant', description: 'Contains mildewcide for the dry film.' },
  low_temp: { label: 'Low-temperature application', description: 'Can be applied down to about 2 °C (check datasheet).' },
  vinyl_safe: { label: 'Vinyl-safe colours', description: 'Colour formulas that limit heat build-up on vinyl/PVC.' },
  breathable: { label: 'Breathable', description: 'High vapour permeability: lets moisture escape from masonry/wood.' },
  high_build: { label: 'High build', description: 'Thick film per coat.' },
  immersion_rated: { label: 'Immersion rated', description: 'Approved for continuous water immersion.' },
  strong_solvents: {
    label: 'Strong solvents',
    description: 'Contains aromatic / ketone solvents (safety data sheet): can lift latex or alkyd underneath.',
  },
};

export const CATEGORY_LABEL: Record<Category, string> = {
  finish: 'Finish',
  primer: 'Primer',
  primer_finish: 'Primer + finish (DTM / self-priming system)',
};

export const SHEEN_LABEL: Record<Sheen, string> = {
  flat: 'Flat',
  matte: 'Matte',
  eggshell: 'Eggshell',
  satin: 'Satin',
  semi_gloss: 'Semi-gloss',
  gloss: 'Gloss',
};

export const CONDITION_LABEL: Record<Condition, string> = {
  sound: 'Sound, dull',
  glossy: 'Sound but glossy',
  chalking: 'Chalking',
  peeling: 'Peeling / flaking',
};

export const SUN_LABEL: Record<Sun, string> = {
  shade: 'Shade (north side, covered)',
  partial: 'Partial sun',
  full: 'Full sun (south / west)',
};

export const MOISTURE_LABEL: Record<Moisture, string> = {
  dry: 'Dry',
  occasional: 'Normal weather / occasional wetting',
  frequent: 'Frequent (splash zone, bathroom, ground contact)',
  immersion: 'Immersion (pools, tanks)',
};

export const TRAFFIC_LABEL: Record<Traffic, string> = {
  low: 'Low (walls, siding)',
  moderate: 'Moderate (trim, doors, hallways)',
  high: 'High (floors, stairs, cabinets, railings)',
};

export const HUMIDITY_LABEL: Record<Humidity, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
};

export function existingLabel(e: ExistingCoating): string {
  if (e === 'none') return 'None – bare substrate';
  if (e === 'factory_finish') return 'Factory finish (baked enamel / PVDF)';
  if (e === 'unknown') return 'Unknown existing paint';
  return `Old ${CHEMISTRY_INFO[e].label}`;
}

export interface ClimatePreset {
  id: string;
  label: string;
  /** Environment Canada station the figures come from (null = not a station). */
  stationId: string | null;
  minTempC: number;
  maxTempC: number;
  freezeThaw: boolean;
  humidity: Humidity;
}

/**
 * Quick picks, from Environment Canada 1981–2010 normals: min = coldest month's
 * average low, max = warmest month's average high (not record extremes).
 * Any of the 354 stations can also be picked on the Advisor.
 */
export const CLIMATE_PRESETS: ClimatePreset[] = [
  { id: 'qc_south', label: 'Montréal / southern Québec', stationId: '7025250', minTempC: -14, maxTempC: 26, freezeThaw: true, humidity: 'moderate' },
  { id: 'qc_central', label: 'Québec City', stationId: '7016294', minTempC: -18, maxTempC: 25, freezeThaw: true, humidity: 'moderate' },
  { id: 'qc_north', label: 'Saguenay–Lac-Saint-Jean', stationId: '7060400', minTempC: -21, maxTempC: 24, freezeThaw: true, humidity: 'moderate' },
  { id: 'qc_coastal', label: 'Gaspésie / Côte-Nord (coastal)', stationId: '7052605', minTempC: -17, maxTempC: 23, freezeThaw: true, humidity: 'high' },
  { id: 'qc_outaouais', label: 'Gatineau / Ottawa', stationId: '6106000', minTempC: -15, maxTempC: 27, freezeThaw: true, humidity: 'moderate' },
  { id: 'on_south', label: 'Toronto / southern Ontario', stationId: '6158733', minTempC: -9, maxTempC: 27, freezeThaw: true, humidity: 'moderate' },
  { id: 'maritimes', label: 'Halifax / Maritimes', stationId: '8202250', minTempC: -10, maxTempC: 24, freezeThaw: true, humidity: 'high' },
  { id: 'prairies', label: 'Winnipeg / Prairies', stationId: '5023222', minTempC: -21, maxTempC: 26, freezeThaw: true, humidity: 'moderate' },
  { id: 'interior', label: 'Heated interior (15–28 °C)', stationId: null, minTempC: 15, maxTempC: 28, freezeThaw: false, humidity: 'moderate' },
];

export function climatePreset(id: string | null | undefined): ClimatePreset | undefined {
  return CLIMATE_PRESETS.find((p) => p.id === id);
}

/** Certifications and datasheet claims (from data packages). */
export const CERT_LABEL: Record<string, string> = {
  greenguard_gold: 'GREENGUARD Gold',
  greenguard: 'GREENGUARD',
  cdph_v1_2_emissions: 'CDPH v1.2 emissions',
  mpi_x_green: 'MPI X-Green',
  asthma_allergy_friendly: 'Asthma & Allergy Friendly',
  green_seal_gs11: 'Green Seal GS-11',
  chps: 'CHPS',
  usda_cfia_acceptance: 'USDA / CFIA acceptance',
  food_facility_use_claim: 'Food facilities (claim)',
  leed_v4_emissions: 'LEED v4 emissions',
  leed_v4_voc: 'LEED v4 VOC',
  carb_scm: 'CARB SCM',
  otc_compliant: 'OTC',
  scaqmd: 'SCAQMD',
  epd: 'EPD',
  zero_voc_claim: 'Zero VOC (claim)',
  low_odour_claim: 'Low odour (claim)',
  odourless_claim: 'Odourless (claim)',
  odour_eliminating_claim: 'Odour eliminating (claim)',
  antimicrobial_claim: 'Antimicrobial (claim)',
};

/** Certifications that matter for occupied buildings (shown on result cards). */
export const HEALTH_CERTS = [
  'greenguard_gold',
  'greenguard',
  'cdph_v1_2_emissions',
  'mpi_x_green',
  'asthma_allergy_friendly',
  'green_seal_gs11',
  'chps',
  'usda_cfia_acceptance',
];

export const certLabel = (c: string) => CERT_LABEL[c] ?? c.replace(/_/g, ' ');

export const ODOUR_LABEL: Record<string, string> = {
  very_low: 'Very low odour',
  low: 'Low odour',
  moderate: 'Moderate odour',
  strong: 'Strong odour',
  very_strong: 'Very strong odour',
};
