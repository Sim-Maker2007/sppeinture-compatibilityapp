import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq, inArray, sql } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { DEFAULT_EXISTING_RULES, DEFAULT_SUBSTRATE_RULES } from '../domain/rules-seed';
import { SAMPLE_PRODUCTS } from '../domain/sample-products';
import { CHEMISTRIES, EXISTING_RULE_TARGETS, SUBSTRATES } from '../domain/types';
import { convertPackage, unzipPackage, type ConvertedPackage } from '../import/package';
import { chunkText, normalize } from '../search/text';
import * as schema from './schema';
import { climateStations, colors, datasheetChunks, failureModes, guides, products, spaceTypes } from './schema';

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

/** Which package the catalogue was last loaded from: `bundled:<sha256>` or `uploaded:<date>`. */
const PACKAGE_SOURCE = 'package_source';

function bundledSource(): string {
  return `bundled:${createHash('sha256').update(fs.readFileSync(BUNDLED_PACKAGE)).digest('hex').slice(0, 16)}`;
}

async function setMeta(db: DB, key: string, value: string) {
  await db.insert(schema.meta).values({ key, value }).onConflictDoUpdate({ target: schema.meta.key, set: { value } });
}

/** Remember that the catalogue now comes from a package the user uploaded (no automatic refresh over it). */
export async function markPackageUploaded(db: DB): Promise<void> {
  await setMeta(db, PACKAGE_SOURCE, `uploaded:${new Date().toISOString()}`);
}

/**
 * First start: load the bundled manufacturer catalogue (if present) instead of
 * the demo products. Never runs into a catalogue that didn't come from it.
 * After an app update that ships a newer bundled package, refresh the catalogue
 * from it (keeping prices, ratings, notes and the other things you edit),
 * unless you have uploaded a package yourself since.
 */
export async function seedPackageOnce(db: DB): Promise<void> {
  const done = await db.select().from(schema.meta).where(eq(schema.meta.key, 'package_seeded'));
  if (done.length) {
    await refreshBundledPackage(db, done[0].value);
    return;
  }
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
  await setMeta(db, PACKAGE_SOURCE, bundledSource());
  // The real catalogue replaces the demo products.
  await db.insert(schema.meta).values({ key: 'samples_seeded', value: 'replaced by data package' }).onConflictDoNothing();
  console.log(`[seed] ${r.created} products and ${r.passages} datasheet passages loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
}

async function refreshBundledPackage(db: DB, seeded: string): Promise<void> {
  if (seeded === 'skipped' || !fs.existsSync(BUNDLED_PACKAGE)) return;
  const source = (await db.select().from(schema.meta).where(eq(schema.meta.key, PACKAGE_SOURCE)))[0]?.value ?? null;
  if (source?.startsWith('uploaded:')) return;
  const current = bundledSource();
  if (source === current) return;
  const t0 = Date.now();
  console.log('[seed] A newer bundled catalogue ships with this version: refreshing (your prices, ratings and notes are kept)…');
  const r = await applyPackageWith(db, convertPackage(unzipPackage(new Uint8Array(fs.readFileSync(BUNDLED_PACKAGE)))));
  await setMeta(db, PACKAGE_SOURCE, current);
  console.log(
    `[seed] ${r.updated} products refreshed (${r.untouched} you hadn't edited fully updated), ${r.created} added in ${((Date.now() - t0) / 1000).toFixed(1)} s.`,
  );
}

/** When the catalogue was last loaded from a package (rows not edited since then are "untouched"). */
const PACKAGE_APPLIED_AT = 'package_applied_at';

/**
 * Insert or refresh products from a converted data package, in one transaction.
 * On refresh, facts from the datasheets are updated. Products you edited since
 * the last load keep your judgement: price, ratings, notes, active, category,
 * chemistry and interior/exterior. Products nobody edited also take the new
 * package's (or the improved converter's) values for those; prices are always kept.
 */
export async function applyPackageWith(
  db: DB,
  pkg: Pick<ConvertedPackage, 'products' | 'colors' | 'stations' | 'failureModes'> & Partial<Pick<ConvertedPackage, 'spaceTypes' | 'guides'>>,
) {
  const meta = await db.select().from(schema.meta).where(inArray(schema.meta.key, [PACKAGE_APPLIED_AT, 'package_seeded']));
  const sinceRaw = meta.find((m) => m.key === PACKAGE_APPLIED_AT)?.value ?? meta.find((m) => m.key === 'package_seeded')?.value;
  const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? Date.parse(sinceRaw) : null;
  const existing = new Map((await db.select({ id: products.id, updatedAt: products.updatedAt }).from(products)).map((r) => [r.id, r.updatedAt]));
  let created = 0;
  let updated = 0;
  let untouched = 0;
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
    if (pkg.spaceTypes?.length) {
      await tx.delete(spaceTypes);
      await tx.insert(spaceTypes).values(pkg.spaceTypes.map((s) => ({ id: s.id, data: s })));
    }
    if (pkg.guides?.length) {
      await tx.delete(guides);
      for (let i = 0; i < pkg.guides.length; i += 100) await tx.insert(guides).values(pkg.guides.slice(i, i + 100));
    }

    for (const { product: p, datasheetText } of pkg.products) {
      const now = new Date();
      if (existing.has(p.id)) {
        const edited = since === null || existing.get(p.id)!.getTime() > since;
        if (!edited) untouched++;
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
            odour: p.odour,
            certifications: p.certifications,
            spaceLimits: p.spaceLimits,
            datasheetUrl: p.datasheetUrl,
            datasheetText,
            ...(edited
              ? {}
              : {
                  category: p.category,
                  chemistry: p.chemistry,
                  interior: p.interior,
                  exterior: p.exterior,
                  ratings: p.ratings,
                  ratingEvidence: p.ratingEvidence,
                  notes: p.notes,
                  active: p.active,
                }),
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
  await setMeta(db, PACKAGE_APPLIED_AT, new Date().toISOString());
  return { created, updated, untouched, passages };
}
