import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { convertPackage, type PackageTables, type Row } from '../import/package';
import * as schema from './schema';
import { applyPackageWith } from './seed';

const row = (id: string, name: string): Row => ({
  product_id: id,
  brand: 'Brand',
  product_name: name,
  product_code: id,
  sheen: 'flat',
  role: 'topcoat',
  coating_family: 'acrylic_latex',
  resin_vehicle_tds: '100% Acrylic',
  interior: '0',
  exterior: '1',
});

const pkg = (products: Row[], extra: Partial<PackageTables> = {}) =>
  convertPackage({ products, productSubstrates: [], productSystems: [], productMpi: [], mpiCategories: [], fulltext: new Map(), ...extra });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paint-seed-test-'));
const client = createClient({ url: `file:${path.join(dir, 'test.db')}` });
const db = drizzle(client, { schema });

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.join(process.cwd(), 'drizzle') });
});
afterAll(() => {
  client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const get = async (id: string) => (await db.select().from(schema.products).where(eq(schema.products.id, id)))[0];

describe('refreshing the catalogue from a newer package', () => {
  it('keeps what you edited, updates what nobody touched, always keeps prices', async () => {
    await applyPackageWith(db, pkg([row('A', 'Acrylic Flat'), row('B', 'Acrylic Satin')]));

    // You edit A after the load (price, notes); B stays as loaded.
    await db
      .update(schema.products)
      .set({ pricePerGallon: 50, notes: 'mine', updatedAt: new Date(Date.now() + 5000) })
      .where(eq(schema.products.id, 'A'));

    // The newer package renames both into specialty products (the converter sets them aside) and adds odour data.
    const r = await applyPackageWith(
      db,
      pkg([row('A', 'Hi-Temp Acrylic Flat'), row('B', 'Hi-Temp Acrylic Satin')], {
        odour: [{ product_id: 'B', carrier: 'water', odour_score_0_5: '1.0', odour_level: 'very_low', reoccupancy_hours_est: '4' }],
        spaceTypes: [{ space_id: 'daycare', name_en: 'Daycare' }],
        glossary: [{ term_en: 'chalking', term_fr: 'farinage' }],
      }),
    );
    expect(r).toMatchObject({ created: 0, updated: 2, untouched: 1 });

    const a = await get('A');
    expect(a).toMatchObject({ name: 'Hi-Temp Acrylic Flat', pricePerGallon: 50, notes: 'mine', active: true });
    const b = await get('B');
    expect(b).toMatchObject({ name: 'Hi-Temp Acrylic Satin', active: false });
    expect(b.odour).toMatchObject({ score: 1, level: 'very_low' });
    expect(await db.select().from(schema.spaceTypes)).toHaveLength(1);
    expect(await db.select().from(schema.guides)).toEqual([{ id: 'glossary:chalking', kind: 'glossary', title: 'chalking', body: 'farinage' }]);
  });
});
