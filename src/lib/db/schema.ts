import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type {
  Category,
  Chemistry,
  Feature,
  ManufacturerSystem,
  OdourInfo,
  RatingKey,
  Ratings,
  Sheen,
  SiteLimits,
  SpaceType,
  SpaceVerdict,
  Substrate,
  TestResult,
} from '../domain/types';
import type { ClimateMonth, ClimateStation } from '../domain/climate';

export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  brand: text('brand').notNull(),
  name: text('name').notNull(),
  productLine: text('product_line'),
  code: text('code'),
  category: text('category').$type<Category>().notNull(),
  chemistry: text('chemistry').$type<Chemistry>().notNull(),
  interior: integer('interior', { mode: 'boolean' }).notNull(),
  exterior: integer('exterior', { mode: 'boolean' }).notNull(),
  sheens: text('sheens', { mode: 'json' }).$type<Sheen[]>().notNull().$defaultFn(() => []),
  pricePerGallon: real('price_per_gallon'),
  coverageSqftPerGal: real('coverage_sqft_per_gal'),
  volumeSolidsPct: real('volume_solids_pct'),
  vocGL: real('voc_g_l'),
  minAppTempC: real('min_app_temp_c'),
  maxAppTempC: real('max_app_temp_c'),
  recoatHours: real('recoat_hours'),
  features: text('features', { mode: 'json' }).$type<Feature[]>().notNull().$defaultFn(() => []),
  ratings: text('ratings', { mode: 'json' }).$type<Partial<Ratings>>().notNull().$defaultFn(() => ({})),
  approvedSubstrates: text('approved_substrates', { mode: 'json' }).$type<Substrate[]>().notNull().$defaultFn(() => []),
  excludedSubstrates: text('excluded_substrates', { mode: 'json' }).$type<Substrate[]>().notNull().default(sql`'[]'`),
  systems: text('manufacturer_systems', { mode: 'json' }).$type<ManufacturerSystem[]>().notNull().default(sql`'[]'`),
  tier: text('tier'),
  testResults: text('test_results', { mode: 'json' }).$type<TestResult[]>().notNull().default(sql`'[]'`),
  ratingEvidence: text('rating_evidence', { mode: 'json' }).$type<Partial<Record<RatingKey, string>>>().notNull().default(sql`'{}'`),
  siteLimits: text('site_limits', { mode: 'json' }).$type<SiteLimits | null>(),
  odour: text('odour', { mode: 'json' }).$type<OdourInfo | null>(),
  certifications: text('certifications', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  spaceLimits: text('space_limits', { mode: 'json' }).$type<Record<string, SpaceVerdict>>().notNull().default(sql`'{}'`),
  notes: text('notes'),
  datasheetUrl: text('datasheet_url'),
  datasheetFile: text('datasheet_file'),
  datasheetText: text('datasheet_text'),
  isSample: integer('is_sample', { mode: 'boolean' }).notNull().default(false),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
});

/** Datasheet text split into passages for search / AI grounding. */
export const datasheetChunks = sqliteTable(
  'datasheet_chunks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    idx: integer('idx').notNull(),
    text: text('text').notNull(),
  },
  (t) => [index('datasheet_chunks_product_idx').on(t.productId)],
);

/**
 * Compatibility matrix cells.
 *   kind = 'substrate': target = substrate id, chemistry = first coat
 *   kind = 'existing' : target = existing coating, chemistry = new coat
 */
export const compatRules = sqliteTable(
  'compat_rules',
  {
    kind: text('kind').$type<'substrate' | 'existing'>().notNull(),
    target: text('target').notNull(),
    chemistry: text('chemistry').$type<Chemistry>().notNull(),
    score: integer('score').notNull(),
    note: text('note'),
    isCustom: integer('is_custom', { mode: 'boolean' }).notNull().default(false),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.kind, t.target, t.chemistry] })],
);

export type ProductRow = typeof products.$inferSelect;
export type ProductInsert = typeof products.$inferInsert;

/** Small key/value store for app state (e.g. "samples already seeded"). */
export const meta = sqliteTable('meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/** Colour catalogue (from data packages): LRV and estimated heat in sun. */
export const colors = sqliteTable(
  'colors',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    brand: text('brand').notNull(),
    number: text('number').notNull(),
    name: text('name').notNull(),
    hex: text('hex'),
    lrv: real('lrv').notNull(),
    lrvSource: text('lrv_source'),
    peakWallTempC: real('peak_wall_temp_c'),
    vinylRisk: text('vinyl_risk').$type<'low' | 'moderate' | 'high'>().notNull(),
    exterior: integer('exterior', { mode: 'boolean' }).notNull().default(true),
    search: text('search').notNull(),
  },
  (t) => [index('colors_search_idx').on(t.search)],
);

/** Environment Canada climate normals per station (from data packages). */
export const climateStations = sqliteTable('climate_stations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  province: text('province').notNull(),
  lat: real('lat').notNull(),
  lon: real('lon').notNull(),
  summary: text('summary', { mode: 'json' }).$type<ClimateStation>().notNull(),
  months: text('months', { mode: 'json' }).$type<ClimateMonth[]>().notNull(),
});

/** Paint failure guide (symptoms, causes, prevention, repair), EN/FR. */
export const failureModes = sqliteTable('failure_modes', {
  id: text('id').primaryKey(),
  nameEn: text('name_en').notNull(),
  nameFr: text('name_fr'),
  symptoms: text('symptoms'),
  causes: text('causes'),
  prevention: text('prevention'),
  repair: text('repair'),
});

/** Occupancy situations and their limits (from data packages). */
export const spaceTypes = sqliteTable('space_types', {
  id: text('id').primaryKey(),
  data: text('data', { mode: 'json' }).$type<SpaceType>().notNull(),
});

/** Reference guides for search and answers: field tests, datasheet decoder… */
export const guides = sqliteTable('guides', {
  id: text('id').primaryKey(),
  kind: text('kind').$type<'field_test' | 'tds_field' | 'glossary'>().notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
});
