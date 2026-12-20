/**
 * Core vocabulary of the app. Every product, rule and job is described with
 * these ids so the engine, the database, the UI and the AI prompts all speak
 * the same language.
 */

export const CHEMISTRIES = [
  'acrylic_latex',
  'vinyl_acrylic',
  'alkyd',
  'waterborne_alkyd',
  'urethane_acrylic',
  'elastomeric',
  'dtm_acrylic',
  'bonding_acrylic',
  'epoxy_2k',
  'polyurethane_2k',
  'shellac',
  'silicate',
  'silicone',
  'acrylic_stain',
  'oil_stain',
] as const;
export type Chemistry = (typeof CHEMISTRIES)[number];

/** What can already be on the surface. */
export const EXISTING_COATINGS = ['none', ...CHEMISTRIES, 'factory_finish', 'unknown'] as const;
export type ExistingCoating = (typeof EXISTING_COATINGS)[number];
/** Existing coatings that have their own row in the rules matrix ("unknown" is derived). */
export const EXISTING_RULE_TARGETS = [...CHEMISTRIES, 'factory_finish'] as const;
export type ExistingRuleTarget = (typeof EXISTING_RULE_TARGETS)[number];

export const SUBSTRATES = [
  'wood_softwood',
  'wood_cedar',
  'wood_weathered',
  'wood_pressure_treated',
  'wood_deck',
  'engineered_wood',
  'fiber_cement',
  'vinyl_siding',
  'pvc_trim',
  'aluminum',
  'galvanized',
  'steel',
  'concrete_new',
  'concrete_cured',
  'concrete_floor',
  'brick',
  'stucco',
  'drywall',
  'plaster',
  'laminate',
] as const;
export type Substrate = (typeof SUBSTRATES)[number];

export const CATEGORIES = ['finish', 'primer', 'primer_finish'] as const;
export type Category = (typeof CATEGORIES)[number];

export const FEATURES = [
  'self_priming',
  'stain_blocking',
  'tannin_blocking',
  'rust_inhibitive',
  'alkali_resistant',
  'bonding',
  'chalk_binding',
  'mildew_resistant',
  'low_temp',
  'vinyl_safe',
  'breathable',
  'high_build',
  'immersion_rated',
  'strong_solvents',
] as const;
export type Feature = (typeof FEATURES)[number];

/** 1–5 performance ratings. 5 = best in class. */
export const RATING_KEYS = ['flexibility', 'uv', 'moisture', 'abrasion', 'mildew', 'breathability'] as const;
export type RatingKey = (typeof RATING_KEYS)[number];
export type Ratings = Record<RatingKey, number>;

export const SHEENS = ['flat', 'matte', 'eggshell', 'satin', 'semi_gloss', 'gloss'] as const;
export type Sheen = (typeof SHEENS)[number];

export const CONDITIONS = ['sound', 'glossy', 'chalking', 'peeling'] as const;
export type Condition = (typeof CONDITIONS)[number];

export const LOCATIONS = ['exterior', 'interior'] as const;
export type Location = (typeof LOCATIONS)[number];

export const SUN_LEVELS = ['shade', 'partial', 'full'] as const;
export type Sun = (typeof SUN_LEVELS)[number];

export const MOISTURE_LEVELS = ['dry', 'occasional', 'frequent', 'immersion'] as const;
export type Moisture = (typeof MOISTURE_LEVELS)[number];

export const TRAFFIC_LEVELS = ['low', 'moderate', 'high'] as const;
export type Traffic = (typeof TRAFFIC_LEVELS)[number];

export const HUMIDITY_LEVELS = ['low', 'moderate', 'high'] as const;
export type Humidity = (typeof HUMIDITY_LEVELS)[number];

export interface Product {
  id: string;
  brand: string;
  name: string;
  productLine: string | null;
  code: string | null;
  category: Category;
  chemistry: Chemistry;
  interior: boolean;
  exterior: boolean;
  sheens: Sheen[];
  /** CAD per US gallon (3.78 L) */
  pricePerGallon: number | null;
  coverageSqftPerGal: number | null;
  volumeSolidsPct: number | null;
  vocGL: number | null;
  minAppTempC: number | null;
  maxAppTempC: number | null;
  recoatHours: number | null;
  features: Feature[];
  /** Only the ratings the datasheet justifies; the rest fall back to the chemistry baseline. */
  ratings: Partial<Ratings>;
  /** Substrates the datasheet explicitly lists as recommended. Empty = not stated. */
  approvedSubstrates: Substrate[];
  /** Substrates the datasheet says NOT to use it on ("not for decks"). */
  excludedSubstrates: Substrate[];
  /** The manufacturer's own systems from the datasheet (read-only, from data packages). */
  systems: ManufacturerSystem[];
  /** Market positioning (premium, contractor, builder…) when known. Informational. */
  tier: string | null;
  /** Test results published on the datasheet (ASTM…), when any. */
  testResults: TestResult[];
  /** Where each non-default rating comes from (a test result, the tier estimate…). */
  ratingEvidence: Partial<Record<RatingKey, string>>;
  /** Application / site limits from the datasheet. */
  siteLimits: SiteLimits | null;
  /** Odour estimate (from VOC + safety-data-sheet ingredients), when known. */
  odour: OdourInfo | null;
  /** Certifications and claims on the datasheet (greenguard_gold, cdph_v1_2_emissions…). */
  certifications: string[];
  /** Occupied-space verdicts that are not "ok" (missing space = ok). */
  spaceLimits: Record<string, SpaceVerdict>;
  notes: string | null;
  datasheetUrl: string | null;
  isSample: boolean;
  active: boolean;
}

/**
 * One substrate entry of a manufacturer's recommended system, from the
 * finish's datasheet: which primer to use (or that none is needed).
 */
export interface ManufacturerSystem {
  /** 'any' = applies to all substrates ("No primer needed"). */
  substrate: Substrate | 'any';
  /** Product id of the primer when it is in the catalogue. */
  primerId: string | null;
  /** The primer step as printed on the datasheet. */
  primerText: string | null;
  selfPriming: boolean;
}

export interface TestResult {
  test: string;
  value: number;
  unit: string;
  method: string | null;
}

export interface OdourInfo {
  score: number;
  level: string;
  reoccupancyHours: number | null;
  healthFlags: string[];
}

export interface SpaceVerdict {
  verdict: 'after_hours_only' | 'verify' | 'not_suitable';
  reasons: string | null;
}

/** An occupancy situation with its limits (hospital, school in session…). */
export interface SpaceType {
  id: string;
  nameEn: string;
  nameFr: string | null;
  notes: string | null;
  preferredCertifications: string[];
  maxOdourScore: number | null;
  maxVocGL: number | null;
  waterborneOnly: boolean;
}

export interface SiteLimits {
  maxRhPct: number | null;
  dewPointMarginC: number | null;
  substrateMoistureMaxPct: number | null;
  substratePhMax: number | null;
  masonryCureDaysMin: number | null;
  maxRecoatHours: number | null;
  freezeSensitive: boolean;
}

/** A specific colour chosen for the job (from the colour catalogue). */
export interface ColorChoice {
  brand: string;
  number: string;
  name: string;
  hex: string | null;
  lrv: number;
  /** Estimated peak wall surface temperature in full sun at 32 °C air. */
  peakWallTempC: number | null;
  vinylRisk: 'low' | 'moderate' | 'high';
}

export interface ClimateInput {
  presetId: string | null;
  /** Environment Canada station the climate figures come from, when picked. */
  stationId: string | null;
  minTempC: number;
  maxTempC: number;
  freezeThaw: boolean;
  humidity: Humidity;
}

export interface JobCriteria {
  location: Location;
  substrate: Substrate;
  existingCoating: ExistingCoating;
  condition: Condition;
  climate: ClimateInput;
  sun: Sun;
  moisture: Moisture;
  traffic: Traffic;
  /** Dark / high-heat colour (matters on vinyl, PVC and for movement). */
  darkColor: boolean;
  /** Expected air/surface temperature on application day. */
  applicationTempC: number | null;
  /** Month of application (1–12), used with the station's monthly climate. */
  applicationMonth: number | null;
  /** The exact colour, when chosen (drives heat / vinyl risk instead of darkColor). */
  color: ColorChoice | null;
  /** Occupancy of the space being painted (space type id), when it matters. */
  space: string | null;
  /** The work can be done after hours / while unoccupied, with ventilation. */
  afterHours: boolean;
  /** Maximum price per gallon for the finish coat. */
  budgetMaxPerGallon: number | null;
  sheen: Sheen | null;
  notes: string;
}
