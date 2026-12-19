import { eq, sql } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { DEFAULT_EXISTING_RULES, DEFAULT_SUBSTRATE_RULES } from '../domain/rules-seed';
import { SAMPLE_PRODUCTS } from '../domain/sample-products';
import { CHEMISTRIES, EXISTING_RULE_TARGETS, SUBSTRATES } from '../domain/types';
import * as schema from './schema';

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
