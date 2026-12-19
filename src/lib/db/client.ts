import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import * as schema from './schema';
import { seedDefaultRules, seedPackageOnce, seedSampleProductsOnce } from './seed';

export type DB = LibSQLDatabase<typeof schema>;

interface DbState {
  db: DB;
  client: Client;
  ready: Promise<void>;
}

// Survive Next.js hot reloads in dev without opening a new connection each time.
const g = globalThis as unknown as { __paintDb?: DbState };

function databaseUrl(): string {
  return process.env.DATABASE_URL || 'file:./data/app.db';
}

function create(): DbState {
  const url = databaseUrl();
  if (url.startsWith('file:')) {
    fs.mkdirSync(path.dirname(path.resolve(/*turbopackIgnore: true*/ url.slice('file:'.length))), { recursive: true });
  }
  const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN || undefined });
  const db = drizzle(client, { schema });
  const ready = (async () => {
    await migrate(db, { migrationsFolder: path.join(process.cwd(), 'drizzle') });
    await seedDefaultRules(db);
    if (process.env.SEED_DATA_PACKAGE !== 'false') await seedPackageOnce(db);
    if (process.env.SEED_SAMPLE_PRODUCTS !== 'false') await seedSampleProductsOnce(db);
  })();
  return { db, client, ready };
}

/** Returns the database, creating/migrating/seeding it on first use. */
export async function getDb(): Promise<DB> {
  if (!g.__paintDb) g.__paintDb = create();
  try {
    await g.__paintDb.ready;
  } catch (err) {
    g.__paintDb = undefined; // allow a retry on the next request
    throw err;
  }
  return g.__paintDb.db;
}
