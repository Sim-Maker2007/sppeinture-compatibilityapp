import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { DEFAULT_EXISTING_RULES, DEFAULT_SUBSTRATE_RULES } from '../domain/rules-seed';
import { EMPTY_PRODUCT_INPUT, productInputSchema, productToInput, type ProductInput } from '../domain/product-schema';
import type { PlannedRow } from '../import/products-csv';
import type { Chemistry, ExistingRuleTarget, JobCriteria, Product, SpaceType, Substrate } from '../domain/types';
import { CHEMISTRIES, EXISTING_RULE_TARGETS, SUBSTRATES } from '../domain/types';
import type { RuleSet } from '../engine/score';
import { addTermPairs, chunkText, expandTerms, glossaryPairs, normalize, tokenize } from '../search/text';
import { distanceKm, stationLabel, type ClimateMonth, type ClimateStation } from '../domain/climate';
import type { SiteClimate } from '../engine/prep';
import type { ConvertedPackage } from '../import/package';
import { getDb } from './client';
import { climateStations, colors, compatRules, datasheetChunks, failureModes, guides, products, spaceTypes, type ProductRow } from './schema';
import { applyPackageWith, insertSampleProducts, markPackageUploaded } from './seed';

export interface ProductDetail extends Product {
  datasheetFile: string | null;
  datasheetText: string | null;
  updatedAt: Date;
}

function rowToProduct(r: ProductRow): Product {
  return {
    id: r.id,
    brand: r.brand,
    name: r.name,
    productLine: r.productLine,
    code: r.code,
    category: r.category,
    chemistry: r.chemistry,
    interior: r.interior,
    exterior: r.exterior,
    sheens: r.sheens ?? [],
    pricePerGallon: r.pricePerGallon,
    coverageSqftPerGal: r.coverageSqftPerGal,
    volumeSolidsPct: r.volumeSolidsPct,
    vocGL: r.vocGL,
    minAppTempC: r.minAppTempC,
    maxAppTempC: r.maxAppTempC,
    recoatHours: r.recoatHours,
    features: r.features ?? [],
    ratings: r.ratings ?? {},
    approvedSubstrates: r.approvedSubstrates ?? [],
    excludedSubstrates: r.excludedSubstrates ?? [],
    systems: r.systems ?? [],
    tier: r.tier,
    testResults: r.testResults ?? [],
    ratingEvidence: r.ratingEvidence ?? {},
    siteLimits: r.siteLimits ?? null,
    odour: r.odour ?? null,
    certifications: r.certifications ?? [],
    spaceLimits: r.spaceLimits ?? {},
    notes: r.notes,
    datasheetUrl: r.datasheetUrl,
    isSample: r.isSample,
    active: r.active,
  };
}

const lightColumns = {
  id: products.id,
  brand: products.brand,
  name: products.name,
  productLine: products.productLine,
  code: products.code,
  category: products.category,
  chemistry: products.chemistry,
  interior: products.interior,
  exterior: products.exterior,
  sheens: products.sheens,
  pricePerGallon: products.pricePerGallon,
  coverageSqftPerGal: products.coverageSqftPerGal,
  volumeSolidsPct: products.volumeSolidsPct,
  vocGL: products.vocGL,
  minAppTempC: products.minAppTempC,
  maxAppTempC: products.maxAppTempC,
  recoatHours: products.recoatHours,
  features: products.features,
  ratings: products.ratings,
  approvedSubstrates: products.approvedSubstrates,
  excludedSubstrates: products.excludedSubstrates,
  systems: products.systems,
  tier: products.tier,
  testResults: products.testResults,
  ratingEvidence: products.ratingEvidence,
  siteLimits: products.siteLimits,
  odour: products.odour,
  certifications: products.certifications,
  spaceLimits: products.spaceLimits,
  notes: products.notes,
  datasheetUrl: products.datasheetUrl,
  datasheetFile: products.datasheetFile,
  isSample: products.isSample,
  active: products.active,
};

export interface ProductListItem extends Product {
  hasDatasheet: boolean;
}

/** All products (without the heavy datasheet text). */
export async function listProducts(): Promise<ProductListItem[]> {
  const db = await getDb();
  const rows = await db
    .select({ ...lightColumns, hasText: sql<number>`(${products.datasheetText} is not null and ${products.datasheetText} != '')` })
    .from(products)
    .orderBy(asc(products.isSample), asc(products.brand), asc(products.name));
  return rows.map(({ hasText, ...r }) => ({
    ...rowToProduct({ ...r, datasheetText: null, createdAt: new Date(0), updatedAt: new Date(0) }),
    hasDatasheet: !!hasText,
  }));
}

export async function getProduct(id: string): Promise<ProductDetail | null> {
  const db = await getDb();
  const rows = await db.select().from(products).where(eq(products.id, id));
  const r = rows[0];
  if (!r) return null;
  return { ...rowToProduct(r), datasheetFile: r.datasheetFile, datasheetText: r.datasheetText, updatedAt: r.updatedAt };
}

export async function getProductsByIds(ids: string[]): Promise<Product[]> {
  if (ids.length === 0) return [];
  const db = await getDb();
  const rows = await db.select(lightColumns).from(products).where(inArray(products.id, ids));
  return rows.map((r) => rowToProduct({ ...r, datasheetText: null, createdAt: new Date(0), updatedAt: new Date(0) }));
}

export interface DatasheetPayload {
  text: string | null;
  file: string | null;
}

async function replaceChunks(productId: string, text: string | null) {
  const db = await getDb();
  await db.delete(datasheetChunks).where(eq(datasheetChunks.productId, productId));
  if (!text) return;
  const parts = chunkText(text);
  for (let i = 0; i < parts.length; i += 50) {
    await db.insert(datasheetChunks).values(parts.slice(i, i + 50).map((t, j) => ({ productId, idx: i + j, text: t })));
  }
}

export async function createProduct(input: ProductInput, datasheet?: DatasheetPayload): Promise<string> {
  const db = await getDb();
  const id = randomUUID();
  const now = new Date();
  await db.insert(products).values({
    ...input,
    id,
    isSample: false,
    datasheetText: datasheet?.text ?? null,
    datasheetFile: datasheet?.file ?? null,
    createdAt: now,
    updatedAt: now,
  });
  await replaceChunks(id, datasheet?.text ?? null);
  return id;
}

export async function updateProduct(id: string, input: ProductInput, datasheet?: DatasheetPayload): Promise<boolean> {
  const db = await getDb();
  const set: Partial<typeof products.$inferInsert> = { ...input, updatedAt: new Date() };
  if (datasheet) {
    set.datasheetText = datasheet.text;
    if (datasheet.file) set.datasheetFile = datasheet.file;
  }
  const res = await db.update(products).set(set).where(eq(products.id, id)).returning({ id: products.id });
  if (res.length === 0) return false;
  if (datasheet) await replaceChunks(id, datasheet.text);
  return true;
}

export async function deleteProduct(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(datasheetChunks).where(eq(datasheetChunks.productId, id));
  await db.delete(products).where(eq(products.id, id));
}

export async function deleteSampleProducts(): Promise<number> {
  const db = await getDb();
  const ids = (await db.select({ id: products.id }).from(products).where(eq(products.isSample, true))).map((r) => r.id);
  if (ids.length) {
    await db.delete(datasheetChunks).where(inArray(datasheetChunks.productId, ids));
    await db.delete(products).where(inArray(products.id, ids));
  }
  return ids.length;
}

export async function restoreSampleProducts(): Promise<void> {
  await insertSampleProducts(await getDb());
}

// ---------------------------------------------------------------------------
// Compatibility rules
// ---------------------------------------------------------------------------

export interface RuleRow {
  kind: 'substrate' | 'existing';
  target: string;
  chemistry: Chemistry;
  score: number;
  note: string | null;
  isCustom: boolean;
  defaultScore: number;
  defaultNote: string | null;
}

function defaultCell(kind: 'substrate' | 'existing', target: string, chemistry: Chemistry) {
  return kind === 'substrate'
    ? DEFAULT_SUBSTRATE_RULES[target as Substrate]?.[chemistry]
    : DEFAULT_EXISTING_RULES[target as ExistingRuleTarget]?.[chemistry];
}

export async function listRules(): Promise<RuleRow[]> {
  const db = await getDb();
  const rows = await db.select().from(compatRules);
  return rows
    .filter((r) => defaultCell(r.kind, r.target, r.chemistry))
    .map((r) => {
      const d = defaultCell(r.kind, r.target, r.chemistry)!;
      return { ...r, defaultScore: d.score, defaultNote: d.note };
    });
}

/** The rule set the engine uses: database values over built-in defaults. */
export async function loadRuleSet(): Promise<RuleSet> {
  const substrate = structuredClone(DEFAULT_SUBSTRATE_RULES);
  const existing = structuredClone(DEFAULT_EXISTING_RULES);
  const db = await getDb();
  const rows = await db.select().from(compatRules);
  for (const r of rows) {
    if (!(CHEMISTRIES as readonly string[]).includes(r.chemistry)) continue;
    const cell = { score: r.score, note: r.note, custom: r.isCustom };
    if (r.kind === 'substrate' && (SUBSTRATES as readonly string[]).includes(r.target)) {
      substrate[r.target as Substrate][r.chemistry] = cell;
    } else if (r.kind === 'existing' && (EXISTING_RULE_TARGETS as readonly string[]).includes(r.target)) {
      existing[r.target as ExistingRuleTarget][r.chemistry] = cell;
    }
  }
  return { substrate, existing };
}

export async function updateRule(
  kind: 'substrate' | 'existing',
  target: string,
  chemistry: Chemistry,
  score: number,
  note: string | null,
): Promise<void> {
  const db = await getDb();
  await db
    .insert(compatRules)
    .values({ kind, target, chemistry, score, note, isCustom: true, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [compatRules.kind, compatRules.target, compatRules.chemistry],
      set: { score, note, isCustom: true, updatedAt: new Date() },
    });
}

export async function resetRule(kind: 'substrate' | 'existing', target: string, chemistry: Chemistry): Promise<void> {
  const d = defaultCell(kind, target, chemistry);
  if (!d) return;
  const db = await getDb();
  await db
    .update(compatRules)
    .set({ score: d.score, note: d.note, isCustom: false, updatedAt: new Date() })
    .where(and(eq(compatRules.kind, kind), eq(compatRules.target, target), eq(compatRules.chemistry, chemistry)));
}

// ---------------------------------------------------------------------------
// Datasheet search corpus
// ---------------------------------------------------------------------------

export interface Passage {
  id: number;
  productId: string;
  productName: string;
  text: string;
}

/**
 * Full-text search over datasheet passages (SQLite FTS5, BM25 ranking).
 * Accents are ignored and English plurals stemmed.
 */
export async function searchPassages(query: string, opts: { limit?: number; productIds?: string[] } = {}): Promise<Passage[]> {
  await loadGuides();
  const terms = expandTerms([...new Set(tokenize(query))]).slice(0, 40);
  if (terms.length === 0 || opts.productIds?.length === 0) return [];
  const match = terms.map((t) => `"${t}"`).join(' OR ');
  const limit = opts.limit ?? 8;
  const only = opts.productIds ? sql`AND c.product_id IN (${sql.join(opts.productIds.map((id) => sql`${id}`), sql`, `)})` : sql``;
  const db = await getDb();
  const rows = await db.all<{ id: number; productId: string; text: string; brand: string; name: string }>(sql`
    SELECT c.id AS id, c.product_id AS productId, c.text AS text, p.brand AS brand, p.name AS name
    FROM datasheet_fts f
    JOIN datasheet_chunks c ON c.id = f.rowid
    JOIN products p ON p.id = c.product_id
    WHERE datasheet_fts MATCH ${match} ${only}
    ORDER BY bm25(datasheet_fts)
    LIMIT ${limit * 4}`);
  // At most two passages per product, so one long datasheet doesn't crowd out the rest.
  const perProduct = new Map<string, number>();
  const kept = rows.filter((r) => {
    const n = perProduct.get(r.productId) ?? 0;
    perProduct.set(r.productId, n + 1);
    return n < 2;
  });
  return kept.slice(0, limit).map((r) => ({ id: r.id, productId: r.productId, productName: `${r.brand} ${r.name}`, text: r.text }));
}

export async function countPassages(): Promise<number> {
  const db = await getDb();
  const rows = await db.select({ n: sql<number>`count(*)` }).from(datasheetChunks);
  return Number(rows[0]?.n ?? 0);
}

// ---------------------------------------------------------------------------
// CSV import and datasheet links
// ---------------------------------------------------------------------------

export async function listImportKeys() {
  return (await listProducts()).map((p) => ({ id: p.id, brand: p.brand, name: p.name, code: p.code, input: productToInput(p) }));
}

export interface ImportSummary {
  created: number;
  updated: number;
  unchanged: number;
  inactive: number;
  skipped: number;
  failed: { line: number; error: string }[];
}

export async function applyImport(plan: PlannedRow[]): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, unchanged: 0, inactive: 0, skipped: 0, failed: [] };
  for (const row of plan) {
    try {
      if (row.action === 'skip') {
        summary.skipped++;
      } else if (row.action === 'create') {
        const input: ProductInput = { ...EMPTY_PRODUCT_INPUT, ...row.fields, ratings: { ...row.fields.ratings } };
        if (row.needsReview.length) input.active = false;
        if (!input.interior && !input.exterior) input.exterior = true;
        await createProduct(productInputSchema.parse(input));
        summary.created++;
        if (!input.active) summary.inactive++;
      } else if (row.targetId) {
        if (row.changes.length === 0) {
          summary.unchanged++;
          continue;
        }
        const current = await getProduct(row.targetId);
        if (!current) throw new Error('Product no longer exists.');
        const base = productToInput(current);
        const merged: ProductInput = { ...base, ...row.fields, ratings: { ...base.ratings, ...row.fields.ratings } };
        if (!merged.interior && !merged.exterior) {
          merged.interior = base.interior;
          merged.exterior = base.exterior;
        }
        await updateProduct(row.targetId, productInputSchema.parse(merged));
        summary.updated++;
      }
    } catch (e) {
      summary.failed.push({ line: row.line, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return summary;
}

/** Attach fetched datasheet content to a product (replaces its search passages). */
export async function setDatasheet(id: string, file: string | null, text: string | null): Promise<void> {
  const db = await getDb();
  await db
    .update(products)
    .set({ datasheetFile: file, datasheetText: text, updatedAt: new Date() })
    .where(eq(products.id, id));
  await replaceChunks(id, text);
}

/** Products with a datasheet link but no stored datasheet text yet. */
export async function listDatasheetQueue(): Promise<{ id: string; name: string; url: string }[]> {
  const db = await getDb();
  const rows = await db
    .select({ id: products.id, brand: products.brand, name: products.name, url: products.datasheetUrl, text: products.datasheetText })
    .from(products)
    .orderBy(asc(products.brand), asc(products.name));
  return rows
    .filter((r) => r.url && !r.text)
    .map((r) => ({ id: r.id, name: `${r.brand} ${r.name}`, url: r.url as string }));
}

// ---------------------------------------------------------------------------
// Data packages (datasheet extractions)
// ---------------------------------------------------------------------------

/** Insert or refresh products from a converted data package (see applyPackageWith). */
/** Apply a package the user uploaded (from then on, app updates don't refresh the catalogue from the bundled one). */
export async function applyPackage(pkg: ConvertedPackage) {
  const db = await getDb();
  const result = await applyPackageWith(db, pkg);
  await markPackageUploaded(db);
  invalidateGuides();
  return result;
}

// ---------------------------------------------------------------------------
// Colours, climate stations, failure guide (reference data from packages)
// ---------------------------------------------------------------------------

export async function searchColors(query: string, brand?: string | null, limit = 20) {
  const db = await getDb();
  const terms = normalize(query).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 6);
  if (terms.length === 0) return [];
  const conds = terms.map((t) => sql`${colors.search} LIKE ${'%' + t + '%'}`);
  if (brand) conds.push(sql`${colors.brand} = ${brand}`);
  const rows = await db
    .select({
      brand: colors.brand,
      number: colors.number,
      name: colors.name,
      hex: colors.hex,
      lrv: colors.lrv,
      lrvSource: colors.lrvSource,
      peakWallTempC: colors.peakWallTempC,
      vinylRisk: colors.vinylRisk,
    })
    .from(colors)
    .where(and(...conds))
    .orderBy(asc(colors.brand), asc(colors.number))
    .limit(200);
  // Exact colour numbers first ("OC-17" before "OC-117"), then names starting with the query.
  const compact = (v: string) => normalize(v).replace(/[^a-z0-9]/g, '');
  const cq = compact(query);
  const nq = normalize(query).trim();
  const rank = (r: (typeof rows)[number]) => {
    const num = compact(r.number);
    if (num === cq || num.replace(/^(sw|bm)/, '') === cq) return 0;
    if (num.startsWith(cq)) return 1;
    if (normalize(r.name).startsWith(nq)) return 2;
    return 3;
  };
  return rows.sort((a, b) => rank(a) - rank(b)).slice(0, limit);
}

export async function countReferenceData() {
  const db = await getDb();
  const [c] = await db.select({ n: sql<number>`count(*)` }).from(colors);
  const [s] = await db.select({ n: sql<number>`count(*)` }).from(climateStations);
  const spaces = (await db.select().from(spaceTypes)).map((r) => ({ id: r.data.id, nameEn: r.data.nameEn, nameFr: r.data.nameFr }));
  return { colors: Number(c?.n ?? 0), stations: Number(s?.n ?? 0), spaces };
}

export interface StationHit extends ClimateStation {
  distanceKm?: number;
}

/** Stations by name, or nearest to a point. */
export async function findStations(opts: { q?: string; lat?: number; lon?: number; limit?: number }): Promise<StationHit[]> {
  const db = await getDb();
  const rows = await db.select({ summary: climateStations.summary }).from(climateStations);
  const all = rows.map((r) => r.summary);
  const limit = opts.limit ?? 12;
  if (opts.lat !== undefined && opts.lon !== undefined) {
    return all
      .map((s) => ({ ...s, distanceKm: Math.round(distanceKm(opts.lat!, opts.lon!, s.lat, s.lon)) }))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, limit);
  }
  const terms = normalize(opts.q ?? '').split(/[^a-z0-9]+/).filter(Boolean);
  if (terms.length === 0) return [];
  return all
    .filter((s) => {
      const hay = normalize(`${s.name} ${s.province}`);
      return terms.every((t) => hay.includes(t));
    })
    .sort((a, b) => (a.province === 'QC' ? 0 : 1) - (b.province === 'QC' ? 0 : 1) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export async function getStation(id: string): Promise<{ station: ClimateStation; months: ClimateMonth[] } | null> {
  const db = await getDb();
  const rows = await db.select().from(climateStations).where(eq(climateStations.id, id));
  return rows[0] ? { station: rows[0].summary, months: rows[0].months } : null;
}

export async function listFailureModes() {
  const db = await getDb();
  return db.select().from(failureModes);
}

export interface Guide {
  id: string;
  kind: 'field_test' | 'tds_field' | 'glossary';
  title: string;
  body: string;
}

// Cached per module instance (the term pairs live in this instance's search module);
// a shared version number lets a package upload refresh every instance.
const gGuides = globalThis as unknown as { __paintGuidesVersion?: number };
let guidesCache: { version: number; rows: Promise<Guide[]> } | null = null;

/**
 * Reference guides from the data package (field tests, datasheet decoder,
 * glossary). Loading them also teaches the search the glossary's
 * French ↔ English terms.
 */
export function loadGuides(): Promise<Guide[]> {
  const version = gGuides.__paintGuidesVersion ?? 0;
  if (guidesCache?.version !== version) {
    const rows = (async () => {
      const db = await getDb();
      const all = (await db.select().from(guides)) as Guide[];
      addTermPairs(glossaryPairs(all.filter((g) => g.kind === 'glossary').map((g) => ({ en: g.title, fr: g.body }))));
      return all;
    })();
    rows.catch(() => (guidesCache = null));
    guidesCache = { version, rows };
  }
  return guidesCache.rows;
}

export function invalidateGuides() {
  gGuides.__paintGuidesVersion = (gGuides.__paintGuidesVersion ?? 0) + 1;
}

/** Occupancy situations (hospital, school in session…) from the data package. */
export async function listSpaceTypes(): Promise<SpaceType[]> {
  const db = await getDb();
  return (await db.select().from(spaceTypes)).map((r) => r.data);
}

export async function getSpaceType(id: string | null): Promise<SpaceType | undefined> {
  if (!id) return undefined;
  const db = await getDb();
  return (await db.select().from(spaceTypes).where(eq(spaceTypes.id, id)))[0]?.data;
}

/** The station's normals for the job's month, when the job has both. */
export async function siteClimateFor(c: JobCriteria): Promise<SiteClimate | undefined> {
  if (!c.climate.stationId || !c.applicationMonth) return undefined;
  const st = await getStation(c.climate.stationId);
  const month = st?.months.find((m) => m.month === c.applicationMonth);
  return st && month ? { stationLabel: stationLabel(st.station), month } : undefined;
}
