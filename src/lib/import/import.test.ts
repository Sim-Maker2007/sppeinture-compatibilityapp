import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMPTY_PRODUCT_INPUT, fillEmptyFields, productToInput } from '../domain/product-schema';
import { SAMPLE_PRODUCTS } from '../domain/sample-products';
import { parseCsv, toCsv } from './csv';
import { inferCategory, inferChemistry, mapSheens, mapSubstrates, parseRating } from './normalize';
import { columnFor, parseProductCsv, planImport, productsToCsv, templateCsv } from './products-csv';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, embedded newlines and CRLF', () => {
    const rows = parseCsv('a,b,c\r\n"x, y","he said ""hi""","line1\nline2"\r\n');
    expect(rows).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'he said "hi"', 'line1\nline2'],
    ]);
  });

  it('detects semicolons (French Excel) and strips the BOM', () => {
    expect(parseCsv('\uFEFFmarque;nom\nMF;Super blanc\n')).toEqual([
      ['marque', 'nom'],
      ['MF', 'Super blanc'],
    ]);
  });

  it('round-trips through toCsv', () => {
    const data = [['a', 'b; c', 'd "e"'], ['1', '', 'x\ny']];
    expect(parseCsv(toCsv(data))).toEqual(data);
  });
});

describe('free-text normalisation', () => {
  it.each([
    ['100% Acrylic Latex', 'acrylic_latex'],
    ['Latex 100 % acrylique', 'acrylic_latex'],
    ['Vinyl Acrylic', 'vinyl_acrylic'],
    ['Alkyd', 'alkyd'],
    ['Oil-based', 'alkyd'],
    ['Waterborne Alkyd', 'waterborne_alkyd'],
    ['Alkyde hybride à base d’eau', 'waterborne_alkyd'],
    ['Water based epoxy, two component', 'epoxy_2k'],
    ['Polyurethane, 2 component aliphatic', 'polyurethane_2k'],
    ['Urethane modified acrylic', 'urethane_acrylic'],
    ['Elastomeric acrylic', 'elastomeric'],
    ['Direct-to-Metal acrylic', 'dtm_acrylic'],
    ['Semi-transparent oil stain', 'oil_stain'],
    ['Solid colour acrylic stain', 'acrylic_stain'],
    ['Shellac', 'shellac'],
    ['Something unusual', null],
  ])('chemistry %s → %s', (text, expected) => {
    expect(inferChemistry(text)).toBe(expected);
  });

  it('category: paint & primer in one is a finish, DTM is primer + finish', () => {
    expect(inferCategory('Paint & Primer')).toBe('finish');
    expect(inferCategory('Apprêt')).toBe('primer');
    expect(inferCategory('DTM primer/finish')).toBe('primer_finish');
    expect(inferCategory('Exterior enamel')).toBe('finish');
  });

  it('sheens in English and French', () => {
    expect(mapSheens('Mat, Velours, Coquille d’œuf, Satiné, Semi-lustré, Lustré').ok).toEqual([
      'flat',
      'matte',
      'eggshell',
      'satin',
      'semi_gloss',
      'gloss',
    ]);
    expect(mapSheens('Low Sheen | High Gloss | sparkly').unknown).toEqual(['sparkly']);
  });

  it('substrates in English and French', () => {
    expect(mapSubstrates('Bois | Fibrociment | Revêtement de vinyle | Acier galvanisé | Béton neuf | Gypse').ok).toEqual([
      'wood_softwood',
      'fiber_cement',
      'vinyl_siding',
      'galvanized',
      'concrete_new',
      'drywall',
    ]);
    expect(mapSubstrates('garage floors; concrete block; cedar shingles; wood floors').ok).toEqual([
      'concrete_floor',
      'concrete_cured',
      'wood_cedar',
      'wood_softwood',
    ]);
  });

  it('ratings from numbers and words', () => {
    expect(parseRating('4')).toBe(4);
    expect(parseRating('8/10')).toBe(4);
    expect(parseRating('Excellent')).toBe(5);
    expect(parseRating('Très bon')).toBe(4);
    expect(parseRating('12')).toBeNull();
  });
});

describe('parseProductCsv', () => {
  it('reads a French spreadsheet with free-text values and converts units', () => {
    const csv = [
      'Marque;Nom du produit;Code produit;Type de résine;Usage;Finis;Température minimale (°F);Rendement (m2/L);Surfaces recommandées;Résistance UV;Fiche technique;Colonne bizarre',
      'Peintures MF;Super Extérieur;MF123;Latex 100% acrylique;Extérieur;Mat, Satiné;35 °F;9,8;Bois, Fibrociment, Vinyle;Excellent;https://www.peinturesmf.com/x/TDS_MF123_en.pdf;?',
    ].join('\n');
    const { rows, ignoredColumns, errors } = parseProductCsv(csv);
    expect(errors).toEqual([]);
    expect(ignoredColumns).toEqual(['Colonne bizarre']);
    const r = rows[0];
    expect(r.errors).toEqual([]);
    expect(r.fields).toMatchObject({
      brand: 'Peintures MF',
      name: 'Super Extérieur',
      code: 'MF123',
      chemistry: 'acrylic_latex',
      interior: false,
      exterior: true,
      sheens: ['flat', 'satin'],
      minAppTempC: 2,
      coverageSqftPerGal: 399,
      approvedSubstrates: ['wood_softwood', 'fiber_cement', 'vinyl_siding'],
      ratings: { uv: 5 },
      datasheetUrl: 'https://www.peinturesmf.com/x/TDS_MF123_en.pdf',
    });
    expect(r.interpreted.some((i) => i.includes('°F'))).toBe(true);
  });

  it('flags rows it cannot use and products needing review', () => {
    const csv = 'brand,name,chemistry,datasheet_url\n,No brand,acrylic,\nX,Mystery coat,,https://x.com/FDS_123.pdf\n';
    const { rows } = parseProductCsv(csv);
    expect(rows[0].errors).toContain('Missing brand.');
    expect(rows[1].needsReview).toEqual(['chemistry', 'interior/exterior']);
    expect(rows[1].warnings.join(' ')).toMatch(/safety data sheet/);
  });

  it('requires brand and name columns', () => {
    expect(parseProductCsv('foo,bar\n1,2').errors).toHaveLength(2);
  });

  it('does not read "Integrity" as interior', () => {
    const { rows } = parseProductCsv('brand,name,chemistry\nX,Integrity Enamel,alkyd\n');
    expect(rows[0].fields.interior).toBeUndefined();
  });
});

describe('columnFor', () => {
  it.each([
    ['Température minimale (°F)', 'min_app_temp_c'],
    ['Application temperature', 'min_app_temp_c'],
    ['UV Resistance Rating', 'rating_uv'],
    ['Scrub resistance', 'rating_abrasion'],
    ['Recommended Surfaces', 'approved_substrates'],
    ['Not recommended surfaces', 'excluded_substrates'],
    ['Ne pas utiliser sur', 'excluded_substrates'],
    ['Product #', 'code'],
    ['Product Name', 'name'],
    ['TDS Link', 'datasheet_url'],
    ['Interior/Exterior', 'use'],
    ['Surface Preparation', null],
    ['Number of coats', null],
    ['Dry time', null],
    ['SDS link', null],
    ['Colours available', null],
  ])('%s → %s', (header, key) => {
    expect(columnFor(header)).toBe(key);
  });
});

describe('planImport', () => {
  const existing = [
    { id: 'a', brand: 'Benjamin Moore', name: 'Aura Exterior', code: '631' },
    { id: 'b', brand: 'Sherwin-Williams', name: 'Duration Exterior', code: null },
  ];

  it('matches by brand + code, then brand + name, and catches duplicates', () => {
    const { rows } = parseProductCsv(
      [
        'brand,name,code,chemistry,exterior',
        'benjamin moore,Aura Exterior Paint (renamed),631,acrylic,yes',
        'Sherwin-Williams,Duration exterior,,acrylic,yes',
        'Sherwin-Williams,Emerald Exterior,,acrylic,yes',
        'Sherwin-Williams,Emerald Exterior,,acrylic,yes',
      ].join('\n'),
    );
    const plan = planImport(rows, existing);
    expect(plan.map((p) => [p.action, p.targetId])).toEqual([
      ['update', 'a'],
      ['update', 'b'],
      ['create', null],
      ['skip', null],
    ]);
    expect(plan[3].errors[0]).toMatch(/Duplicate of line 4/);
  });

  it('exporting the catalogue and re-importing it changes nothing', () => {
    const keys = SAMPLE_PRODUCTS.map((p) => ({ id: p.id, brand: p.brand, name: p.name, code: p.code, input: productToInput(p) }));
    const plan = planImport(parseProductCsv(productsToCsv(SAMPLE_PRODUCTS)).rows, keys);
    expect(plan.every((p) => p.action === 'update')).toBe(true);
    expect(plan.filter((p) => p.changes.length > 0).map((p) => [p.name, p.changes])).toEqual([]);
  });

  it('the template parses cleanly', () => {
    const { rows, ignoredColumns } = parseProductCsv(templateCsv());
    expect(ignoredColumns).toEqual([]);
    expect(rows[0].errors).toEqual([]);
    expect(rows[0].warnings).toEqual([]);
  });
});

describe('fillEmptyFields', () => {
  it('fills only what is empty', () => {
    const current = { ...EMPTY_PRODUCT_INPUT, brand: 'X', name: 'Y', minAppTempC: 5, ratings: { uv: 3 } };
    const draft = { ...EMPTY_PRODUCT_INPUT, minAppTempC: 2, recoatHours: 4, sheens: ['satin' as const], ratings: { uv: 5, mildew: 4 } };
    const { input, filled } = fillEmptyFields(current, draft);
    expect(input.minAppTempC).toBe(5);
    expect(input.recoatHours).toBe(4);
    expect(input.ratings).toEqual({ uv: 3, mildew: 4 });
    expect(filled).toEqual(['sheens', 'recoatHours', 'ratings.mildew']);
  });
});

describe('docs/product-import-format.md', () => {
  it('lists the same columns, in the same order, as the importer exports', () => {
    const doc = fs.readFileSync(new URL('../../../docs/product-import-format.md', import.meta.url), 'utf8');
    const headerLine = doc.split('\n').find((l) => l.includes('`brand,name,'))!;
    const fromDoc = headerLine.slice(headerLine.indexOf('`') + 1, headerLine.lastIndexOf('`')).split(',');
    expect(fromDoc).toEqual(parseCsv(templateCsv())[0]);
  });
});

describe('fillEmptyFields identity mode', () => {
  it('takes chemistry/category/use from the draft only when asked', () => {
    const current = { ...EMPTY_PRODUCT_INPUT, brand: 'X', name: 'Y', chemistry: 'acrylic_latex' as const, active: false };
    const draft = { ...EMPTY_PRODUCT_INPUT, chemistry: 'epoxy_2k' as const, category: 'primer_finish' as const, interior: true, exterior: false };
    expect(fillEmptyFields(current, draft).input.chemistry).toBe('acrylic_latex');
    const r = fillEmptyFields(current, draft, { identity: true });
    expect(r.input).toMatchObject({ chemistry: 'epoxy_2k', category: 'primer_finish', interior: true, exterior: false, active: false });
  });
});
