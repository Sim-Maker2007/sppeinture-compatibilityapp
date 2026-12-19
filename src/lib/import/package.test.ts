import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { cleanLimitations, convertPackage, unzipPackage, type PackageTables, type Row } from './package';

const base: Row = {
  product_id: 'X-1',
  brand: 'Brand',
  product_line: '',
  product_name: 'Exterior Acrylic Flat',
  product_code: 'A1',
  sheen: 'flat',
  sheens_covered: 'Flat',
  role: 'topcoat',
  coating_family: 'acrylic_latex',
  resin_vehicle_tds: '100% Acrylic',
  tier: '',
  interior: '0',
  exterior: '1',
  tds_url: 'https://example.com/a.pdf',
};

function tables(products: Partial<Row>[], extra: Partial<PackageTables> = {}): PackageTables {
  return {
    products: products.map((p, i) => ({ ...base, product_id: `X-${i + 1}`, ...p }) as Row),
    productSubstrates: [],
    productSystems: [],
    productMpi: [],
    mpiCategories: [],
    fulltext: new Map(),
    ...extra,
  };
}

const convert = (products: Partial<Row>[], extra: Partial<PackageTables> = {}) => convertPackage(tables(products, extra)).products.map((c) => c.product);

describe('convertPackage', () => {
  it('maps families, roles and flags onto the app model', () => {
    const [stain, pp, dtm, primer] = convert([
      { role: 'stain', coating_family: 'alkyd_solvent', product_name: 'Oil Deck Stain' },
      { role: 'primer', product_name: 'Aura Interior Paint & Primer Satin', self_priming: '1', interior: '1', exterior: '0' },
      { coating_family: 'acrylic_latex', dtm: '1', rust_inhibitive: '1', product_name: 'DTM Acrylic Enamel Gloss' },
      { role: 'block_filler', coating_family: 'vinyl_acrylic', product_name: 'Block Filler' },
    ]);
    expect(stain).toMatchObject({ chemistry: 'oil_stain', category: 'finish' });
    expect(pp).toMatchObject({ category: 'finish', interior: true, exterior: false });
    expect(pp.features).toContain('self_priming');
    expect(dtm).toMatchObject({ chemistry: 'dtm_acrylic', category: 'primer_finish' });
    expect(dtm.features).toContain('rust_inhibitive');
    expect(primer.category).toBe('primer');
  });

  it('deactivates non-paint products, discontinued ones, and products missing key facts', () => {
    const out = convert([
      { role: 'thinner_additive', product_name: 'Hardener' },
      { product_name: 'Old Line (discontinued)' },
      { coating_family: '', resin_vehicle_tds: '', product_name: 'Mystery Coat' },
      { interior: '', exterior: '', product_name: 'Some Coating' },
      { role: 'stain', product_name: 'Wood Stain Remover' },
    ]);
    expect(out.map((p) => p.active)).toEqual([false, false, false, false, false]);
    expect(out[3].notes).toMatch(/Interior\/exterior use not stated/);
  });

  it('gets interior/exterior from MPI categories when the sheet does not say', () => {
    const [p] = convert([{ interior: '', exterior: '' }], {
      productMpi: [{ product_id: 'X-1', mpi_number: '10' }],
      mpiCategories: [{ mpi_number: '10', interior: '0', exterior: '1' }],
    });
    expect(p).toMatchObject({ interior: false, exterior: true, active: true });
  });

  it('converts substrates, drops conflicts and untrusted deck mentions', () => {
    const [p] = convert([{}], {
      productSubstrates: [
        { product_id: 'X-1', substrate_id: 'masonry', relation: 'listed_use' },
        { product_id: 'X-1', substrate_id: 'wood_deck', relation: 'listed_use' },
        { product_id: 'X-1', substrate_id: 'galvanized', relation: 'listed_use' },
        { product_id: 'X-1', substrate_id: 'galvanized', relation: 'excluded' },
        { product_id: 'X-1', substrate_id: 'concrete_floor', relation: 'excluded' },
        { product_id: 'X-1', substrate_id: 'tile_glass', relation: 'listed_use' },
      ],
    });
    expect(p.approvedSubstrates.sort()).toEqual(['brick', 'concrete_cured']);
    expect(p.excludedSubstrates).toEqual(['concrete_floor']);
  });

  it('reads manufacturer systems: linked primer, self-priming and general advice', () => {
    const [finish] = convert([{}, { role: 'primer', product_name: 'Masonry Primer' }], {
      productSystems: [
        { product_id: 'X-1', system_no: '1', substrate_id: 'stucco', step_no: '1', coats: '1', step_product_text: 'Masonry Primer', step_is_this_product: '0', linked_product_id: 'X-2' },
        { product_id: 'X-1', system_no: '1', substrate_id: 'stucco', step_no: '2', coats: '2', step_product_text: 'Exterior Acrylic', step_is_this_product: '1', linked_product_id: 'X-1' },
        { product_id: 'X-1', system_no: '2', substrate_id: 'wood', step_no: '1', coats: '2', step_product_text: 'Exterior Acrylic', step_is_this_product: '1', linked_product_id: 'X-1' },
        { product_id: 'X-1', system_no: '2', substrate_id: 'wood', step_no: '2', coats: '', step_product_text: '', step_is_this_product: '1', linked_product_id: '' },
        { product_id: 'X-1', system_no: '3', substrate_id: 'general', step_no: '1', coats: '', step_product_text: 'SELF-PRIMING: No primer needed', step_is_this_product: '0', linked_product_id: '' },
      ],
    });
    expect(finish.systems).toEqual([
      { substrate: 'stucco', primerId: 'X-2', primerText: '1 coat Masonry Primer', selfPriming: false },
      { substrate: 'wood_softwood', primerId: null, primerText: 'Exterior Acrylic', selfPriming: true },
      { substrate: 'any', primerId: null, primerText: 'No primer needed', selfPriming: true },
    ]);
  });

  it('turns the market tier into editable rating estimates', () => {
    const [premium, builder, plain] = convert([{ tier: 'premium' }, { tier: 'builder' }, {}]);
    expect(premium.ratings).toEqual({ uv: 4.5, abrasion: 3.5 });
    expect(premium.notes).toMatch(/premium tier/);
    expect(builder.ratings).toEqual({ uv: 3, abrasion: 2.5, moisture: 3.5 });
    expect(plain.ratings).toEqual({});
  });
});

describe('cleanLimitations', () => {
  it('keeps real limitations and drops boilerplate or table debris', () => {
    expect(cleanLimitations('Not for floors or decks. CRYSTALLINE SILICA: Use only with adequate ventilation.')).toBe('Not for floors or decks.');
    expect(cleanLimitations('WARNING! Removal of old paint may generate lead dust')).toBe('');
    expect(cleanLimitations('• • • • 10 mm 2000-2500 lb/po2 24 heures 10 et 30 °C')).toBe('');
  });
});

describe('unzipPackage', () => {
  it('reads the files from a zip, whatever the folder prefix', () => {
    const zip = zipSync({
      'paint_compat_db/csv/products.csv': strToU8(`\uFEFFproduct_id,brand,product_name,role,coating_family,interior,exterior\nP-1,B,Name,topcoat,acrylic_latex,1,0\n`),
      'paint_compat_db/tds_fulltext.jsonl': strToU8(`{"product_id":"P-1","raw_text":"Full datasheet text"}\n`),
      'paint_compat_db/scripts/ignored.py': strToU8('print(1)'),
    });
    const t = unzipPackage(zip);
    expect(t.products).toHaveLength(1);
    expect(t.fulltext.get('P-1')).toBe('Full datasheet text');
    const { products, report } = convertPackage(t);
    expect(products[0].datasheetText).toBe('Full datasheet text');
    expect(report.withDatasheetText).toBe(1);
  });

  it('rejects files that are not a data package', () => {
    expect(() => unzipPackage(zipSync({ 'other.txt': strToU8('x') }))).toThrow(/products.csv/);
  });
});
