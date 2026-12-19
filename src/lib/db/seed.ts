import fs from 'node:fs';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { DEFAULT_EXISTING_RULES, DEFAULT_SUBSTRATE_RULES } from '../domain/rules-seed';
import { SAMPLE_PRODUCTS } from '../domain/sample-products';
import { CHEMISTRIES, EXISTING_RULE_TARGETS, SUBSTRATES } from '../domain/types';
import { convertPackage, unzipPackage, type ConvertedPackage } from '../import/package';
import { chunkText, normalize } from '../search/text';
import * as schema from './schema';
import { climateStations, colors, datasheetChunks, failureModes, products } from './schema';

type DB = LibSQLDatabase<typeof schema>;

function defaultRuleRows() {
  const rows: (typeof schema.compatRules.$inferInsert)[] = [];
  for (const target of SUBSTRATES) {
    for (const chemistry of CHEMISTRIES) {
      const c = DEFAULT_SUBSTRATE_RULES[target][chemistry];
      rows.push({ kind: 'substrate', target, chemistry, score: c.score, note: c.note, isCustom: false });
    }
  }
  for (const target of EXISTING_RULE_TARGETS) {
    for (const chemistry of CHEMISTRIES) {
      const c = DEFAULT_EXISTING_RULES[target][chemistry];
      rows.push({ kind: 'existing', target, chemistry, score: c.score, note: c.note, isCustom: false });
    }
  }
  return rows;
}

/**
 * Insert default rule cells that are missing. Cells edited by the user are
 * never touched; un-edited cells are refreshed so improvements to the defaults
 * reach existing installs.
 */
export async function seedDefaultRules(db: DB): Promise<void> {
  const rows = defaultRuleRows();
  for (let i = 0; i < rows.length; i += 100) {
    await db
      .insert(schema.compatRules)
      .values(rows.slice(i, i + 100))
      .onConflictDoUpdate({
        target: [schema.compatRules.kind, schema.compatRules.target, schema.compatRules.chemistry],
        set: { score: sql`excluded.score`, note: sql`excluded.note` },
        setWhere: sql`${schema.compatRules.isCustom} = 0`,
      });
  }
}

/** Seed the demo catalogue the first time the app starts (never again, even if deleted). */
export async function seedSampleProductsOnce(db: DB): Promise<void> {
  const done = await db.select().from(schema.meta).where(eq(schema.meta.key, 'samples_seeded'));
  if (done.length) return;
  const existing = await db.select({ n: sql<number>`count(*)` }).from(schema.products);
  if ((existing[0]?.n ?? 0) === 0) await insertSampleProducts(db);
  await db.insert(schema.meta).values({ key: 'samples_seeded', value: new Date().toISOString() }).onConflictDoNothing();
}

export async function insertSampleProducts(db: DB): Promise<void> {
  const now = new Date();
  await db
    .insert(schema.products)
    .values(SAMPLE_PRODUCTS.map((p) => ({ ...p, createdAt: now, updatedAt: now })))
    .onConflictDoNothing();
}

/** Bundled data package loaded into an empty catalogue on first start. */
export const BUNDLED_PACKAGE = path.join(process.cwd(), 'seed', 'paint_compat_db.zip');

/**
 * First start: load the bundled manufacturer catalogue (if present) instead of
 * the demo products. Never runs again, and never into a non-empty catalogue.
 */
export async function seedPackageOnce(db: DB): Promise<void> {
  const done = await db.select().from(schema.meta).where(eq(schema.meta.key, 'package_seeded'));
  if (done.length) return;
  const markDone = (value: string) =>
    db.insert(schema.meta).values({ key: 'package_seeded', value }).onConflictDoNothing();
  const existing = await db.select({ n: sql<number>`count(*)` }).from(schema.products);
  if ((existing[0]?.n ?? 0) > 0 || !fs.existsSync(BUNDLED_PACKAGE)) {
    await markDone('skipped');
    return;
  }
  const t0 = Date.now();
  console.log('[seed] Loading the bundled manufacturer catalogue (first start only)…');
  const r = await applyPackageWith(db, convertPackage(unzipPackage(new Uint8Array(fs.readFileSync(BUNDLED_PACKAGE)))));
  await markDone(new Date().toISOString());
  // The real catalogue replaces the demo products.
  await db.insert(schema.meta).values({ key: 'samples_seeded', value: 'replaced by data package' }).onConflictDoNothing();
  console.log(`[seed] ${r.created} products and ${r.passages} datasheet passages loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
}

/**
 * Insert or refresh products from a converted data package, in one transaction.
 * On refresh, facts from the datasheets are updated while your own judgement is
 * kept: price, ratings, notes, active, category, chemistry and interior/exterior.
 */
export async function applyPackageWith(db: DB, pkg: Pick<ConvertedPackage, 'products' | 'colors' | 'stations' | 'failureModes'>) {
  const existing = new Set((await db.select({ id: products.id }).from(products)).map((r) => r.id));
  let created = 0;
  let updated = 0;
  let passages = 0;
  await db.transaction(async (tx) => {
    // Reference tables are replaced as a whole, only when the package has them.
    if (pkg.colors.length) {
      await tx.delete(colors);
      for (let i = 0; i < pkg.colors.length; i += 200) {
        await tx.insert(colors).values(
          pkg.colors.slice(i, i + 200).map((c) => ({ ...c, search: normalize(`${c.brand} ${c.number} ${c.number.replace(/[^0-9a-z]/gi, '')} ${c.name}`) })),
        );
      }
    }
    if (pkg.stations.length) {
      await tx.delete(climateStations);
      for (let i = 0; i < pkg.stations.length; i += 100) {
        await tx.insert(climateStations).values(
          pkg.stations.slice(i, i + 100).map(({ station: s, months }) => ({
            id: s.id,
            name: s.name,
            province: s.province,
            lat: s.lat,
            lon: s.lon,
            summary: s,
            months,
          })),
        );
      }
    }
    if (pkg.failureModes.length) {
      await tx.delete(failureModes);
      await tx.insert(failureModes).values(pkg.failureModes);
    }

    for (const { product: p, datasheetText } of pkg.products) {
      const now = new Date();
      if (existing.has(p.id)) {
        await tx
          .update(products)
          .set({
            brand: p.brand,
            name: p.name,
            productLine: p.productLine,
            code: p.code,
            sheens: p.sheens,
            coverageSqftPerGal: p.coverageSqftPerGal,
            volumeSolidsPct: p.volumeSolidsPct,
            vocGL: p.vocGL,
            minAppTempC: p.minAppTempC,
            recoatHours: p.recoatHours,
            features: p.features,
            approvedSubstrates: p.approvedSubstrates,
            excludedSubstrates: p.excludedSubstrates,
            systems: p.systems,
            tier: p.tier,
            maxAppTempC: p.maxAppTempC,
            testResults: p.testResults,
            siteLimits: p.siteLimits,
            datasheetUrl: p.datasheetUrl,
            datasheetText,
            updatedAt: now,
          })
          .where(eq(products.id, p.id));
        updated++;
      } else {
        await tx.insert(products).values({ ...p, datasheetText, datasheetFile: null, createdAt: now, updatedAt: now });
        created++;
      }
      await tx.delete(datasheetChunks).where(eq(datasheetChunks.productId, p.id));
      const parts = datasheetText ? chunkText(datasheetText) : [];
      for (let i = 0; i < parts.length; i += 50) {
        await tx.insert(datasheetChunks).values(parts.slice(i, i + 50).map((text, j) => ({ productId: p.id, idx: i + j, text })));
      }
      passages += parts.length;
    }
  });
  return { created, updated, passages };
}
