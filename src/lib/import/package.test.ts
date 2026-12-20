import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { cleanLimitations, convertPackage, measuredRatings, unzipPackage, type PackageTables, type Row } from './package';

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

describe('v2 package data', () => {
  it('turns published tests into ratings, within one level of the typical value', () => {
    const acrylic = { flexibility: 4, uv: 4, moisture: 4, abrasion: 3, mildew: 3, breathability: 4 };
    const m = measuredRatings(
      [
        { test: 'elongation_pct', value: 350, unit: '%', method: 'ASTM D2370' },
        { test: 'perm_rating', value: 1.5, unit: 'perms', method: null },
        { test: 'scrub_cycles', value: 800, unit: 'cycles', method: 'ASTM D2486' },
        { test: 'scrub_cycles', value: 2500, unit: 'cycles', method: 'ASTM D2486' },
        { test: 'flexibility_mandrel', value: 0.125, unit: 'inch', method: null },
      ],
      acrylic,
    );
    expect(m.flexibility).toEqual({ rating: 5, evidence: 'Measured: elongation 350 %, ASTM D2370' });
    expect(m.breathability?.rating).toBe(3); // raw 2, kept within 1 of 4
    expect(m.breathability?.evidence).toMatch(/kept within 1 level/);
    expect(m.abrasion?.rating).toBe(4); // best scrub result (5) kept within 1 of 3
    expect(m).not.toHaveProperty('uv');
  });

  it('reads extended specs: max temperature, immersion (unless contradicted), site limits', () => {
    const [a, b] = convert([{}, {}], {
      specsExt: [
        { product_id: 'X-1', max_app_temp_c: '32.2', immersion_rated: '1', not_for_immersion: '0', max_rh_pct: '85', freeze_sensitive: '1' },
        { product_id: 'X-2', immersion_rated: '1', not_for_immersion: '1' },
      ],
      testResults: [{ product_id: 'X-1', test: 'perm_rating', value: '25', unit: 'perms', method: '' }],
    });
    expect(a.maxAppTempC).toBe(32.2);
    expect(a.features).toContain('immersion_rated');
    expect(a.siteLimits).toMatchObject({ maxRhPct: 85, freezeSensitive: true });
    expect(a.testResults).toEqual([{ test: 'perm_rating', value: 25, unit: 'perms', method: null }]);
    expect(a.ratings.breathability).toBe(5);
    expect(a.ratingEvidence.breathability).toMatch(/Measured: vapour permeability 25/);
    expect(b.features).not.toContain('immersion_rated');
    expect(b.siteLimits).toBeNull();
  });

  it('converts colours, climate stations and the failure guide', () => {
    const pkg = convertPackage(
      tables([{}], {
        colors: [
          { brand: 'SW', color_number: 'SW 7015', color_name: 'Repose Gray', hex: 'CCC9C0', lrv: '58.5', vinyl_distortion_risk_est: 'low', peak_wall_temp_c_at_32c_est: '49' },
          { brand: 'SW', color_number: 'SW 6258', color_name: 'Tricorn Black', hex: '2F2F30', lrv: '3', vinyl_distortion_risk_est: 'high', peak_wall_temp_c_at_32c_est: '72' },
          { brand: 'SW', color_number: 'X', color_name: 'No LRV', hex: '', lrv: '' },
        ],
        climateStations: [{ climate_id: '7025250', station_name: 'MONTREAL', province: 'QC', lat: '45.5', lon: '-73.7', coldest_month_mean_min_c: '-14', warmest_month_mean_max_c: '26.3', annual_freeze_thaw_days_est: '74', exterior_latex_season_months: '5|6|7|8|9' }],
        climateMonthly: [
          { climate_id: '7025250', month: '7', mean_max_c: '26', mean_min_c: '16', rh_0600_pct: '80', rh_1500_pct: '60', dawn_condensation_margin_c: '1.5' },
          { climate_id: '7025250', month: '10', mean_max_c: '13', mean_min_c: '4', rh_0600_pct: '84', rh_1500_pct: '62', dawn_condensation_margin_c: '-1.1' },
        ],
        failureModes: [{ failure_id: 'blistering', name_en: 'Blistering', name_fr: 'Cloquage', symptoms: 'Bubbles', causes: 'Moisture', prevention: '', repair: '' }],
      }),
    );
    expect(pkg.colors.map((c) => [c.number, c.lrv, c.vinylRisk, c.hex])).toEqual([
      ['SW 7015', 58.5, 'low', '#CCC9C0'],
      ['SW 6258', 3, 'high', '#2F2F30'],
    ]);
    expect(pkg.stations[0].station).toMatchObject({ id: '7025250', latexSeasonMonths: [5, 6, 7, 8, 9], paintingSeasonRhPct: 71.5 });
    expect(pkg.stations[0].months.map((m) => m.month)).toEqual([7, 10]);
    expect(pkg.failureModes[0]).toMatchObject({ id: 'blistering', nameFr: 'Cloquage', prevention: null });
  });
});

describe('climate humidity borrowing', () => {
  it('fills humidity and dew data from the nearest station that measures them', () => {
    const pkg = convertPackage(
      tables([{}], {
        climateStations: [
          { climate_id: 'A', station_name: 'AIRPORT', province: 'QC', lat: '45.5', lon: '-73.7' },
          { climate_id: 'B', station_name: 'VILLAGE', province: 'QC', lat: '45.4', lon: '-72.7' },
        ],
        climateMonthly: [
          { climate_id: 'A', month: '6', rh_0600_pct: '84', rh_1500_pct: '56', dawn_condensation_margin_c: '-0.8' },
          { climate_id: 'B', month: '6', mean_max_c: '25' },
        ],
      }),
    );
    const village = pkg.stations.find((s) => s.station.id === 'B')!;
    expect(village.station.paintingSeasonRhPct).toBe(70);
    expect(village.station.humidityFrom).toMatch(/^AIRPORT \(\d+ km\)$/);
    expect(village.months[0]).toMatchObject({ meanMaxC: 25, rh0600Pct: 84, dawnMarginC: -0.8 });
  });
});

describe('v4 package data', () => {
  const odour = (product_id: string, o: Partial<Row>): Row => ({
    product_id,
    carrier: 'water',
    odour_score_0_5: '1.0',
    odour_level: 'very_low',
    reoccupancy_hours_est: '4',
    certifications: '',
    health_flags: '',
    ...o,
  });

  it('reads odour, certifications and solvent flags, dropping claims the numbers contradict', () => {
    const out = convertPackage(
      tables(
        [
          { product_name: 'Interior Acrylic Eggshell', interior: '1', exterior: '0', voc_g_l: '0' },
          { product_name: 'Industrial Alkyd Enamel', coating_family: 'alkyd_solvent', voc_g_l: '340' },
          { product_name: 'Water Based Spar Urethane', coating_family: 'urethane_acrylic_wb', voc_g_l: '250' },
        ],
        {
          odour: [
            odour('X-1', { certifications: 'greenguard_gold|zero_voc_claim' }),
            odour('X-2', {
              carrier: 'solvent',
              odour_score_0_5: '5.0',
              odour_level: 'very_strong',
              reoccupancy_hours_est: '72',
              certifications: 'zero_voc_claim|low_odour_claim',
              health_flags: 'solvent vapours: ventilation ; two-component: mixing, pot life, PPE per SDS',
            }),
            odour('X-3', {}),
          ],
          certifications: [{ product_id: 'X-1', certification: 'cdph_v1_2_emissions', source: 'tds', evidence: '' }],
          chemistryFlags: [
            { product_id: 'X-2', strong_solvent_lift_risk: '1' },
            { product_id: 'X-3', strong_solvent_lift_risk: '1' },
          ],
        },
      ),
    );
    const [latex, alkyd, wb] = out.products.map((c) => c.product);
    expect(latex.certifications).toEqual(['cdph_v1_2_emissions', 'greenguard_gold', 'zero_voc_claim']);
    expect(latex.odour).toMatchObject({ score: 1, level: 'very_low', reoccupancyHours: 4 });
    // 340 g/L is not "zero VOC", and odour 5 is not "low odour"
    expect(alkyd.certifications).toEqual([]);
    expect(alkyd.features).toContain('strong_solvents');
    // a 1-part alkyd is not "two-component", whatever the flag says
    expect(alkyd.odour!.healthFlags).toEqual(['solvent vapours: ventilation']);
    // waterborne products don't lift paint, even when flagged
    expect(wb.features).not.toContain('strong_solvents');
    expect(out.report).toMatchObject({ odourProfiles: 3, strongSolvents: 1 });
  });

  it('keeps space verdicts that are not about interior/exterior use, and the space types', () => {
    const out = convertPackage(
      tables([{ product_name: 'Exterior Alkyd', coating_family: 'alkyd_solvent' }, { product_name: 'Acrylic' }], {
        spaceSuitability: [
          { product_id: 'X-1', space_id: 'daycare', verdict: 'not_suitable', reasons: 'product not rated for interior ; solvent-borne ; VOC 340 g/L > 50 g/L' },
          { product_id: 'X-1', space_id: 'new_construction', verdict: 'not_suitable', reasons: 'product not rated for interior' },
          { product_id: 'X-1', space_id: 'office_occupied', verdict: 'after_hours_only', reasons: 'odour 1.5 > 1.0 during occupancy; OK after hours with 12 h ventilation' },
          { product_id: 'X-2', space_id: 'daycare', verdict: 'ok', reasons: '' },
        ],
        spaceTypes: [
          {
            space_id: 'daycare',
            name_en: 'Daycare - occupied',
            name_fr: 'CPE - occupée',
            max_odour_score: '1.0',
            max_voc_g_l: '50',
            waterborne_only: '1',
            preferred_certifications: 'greenguard_gold|cdph_v1_2_emissions',
            notes: 'Paint when closed.',
          },
        ],
      }),
    );
    const [alkyd, acrylic] = out.products.map((c) => c.product);
    expect(alkyd.spaceLimits).toEqual({
      daycare: { verdict: 'not_suitable', reasons: 'solvent-borne; VOC 340 g/L > 50 g/L' },
      office_occupied: { verdict: 'after_hours_only', reasons: 'odour 1.5 > 1.0 during occupancy; OK after hours with 12 h ventilation' },
    });
    expect(acrylic.spaceLimits).toEqual({});
    expect(out.spaceTypes).toEqual([
      {
        id: 'daycare',
        nameEn: 'Daycare - occupied',
        nameFr: 'CPE - occupée',
        notes: 'Paint when closed.',
        preferredCertifications: ['greenguard_gold', 'cdph_v1_2_emissions'],
        maxOdourScore: 1,
        maxVocGL: 50,
        waterborneOnly: true,
      },
    ]);
  });

  it('turns field tests, the datasheet decoder and the glossary into guides', () => {
    const out = convertPackage(
      tables([{}], {
        fieldTests: [{ test_id: 'alcohol_rub', name: 'Alcohol rub', tells_you: 'Latex or oil', procedure: 'Rub 20 times.', interpretation: 'Softens = latex.' }],
        tdsDecoder: [{ field: 'Volume solids', db_column: 'volume_solids_pct', unit: '%', what_it_means: 'Film left on the wall.', better: 'higher' }],
        glossary: [
          { term_en: 'chalking', term_fr: 'farinage', category: 'defect' },
          { term_en: 'chalking', term_fr: 'farinage', category: 'defect' },
        ],
      }),
    );
    expect(out.guides).toEqual([
      { id: 'field_test:alcohol_rub', kind: 'field_test', title: 'Alcohol rub', body: 'Tells you: Latex or oil\nProcedure: Rub 20 times.\nInterpretation: Softens = latex.' },
      { id: 'tds_field:volume_solids_pct', kind: 'tds_field', title: 'Datasheet: Volume solids (%)', body: 'Film left on the wall.\nBetter: higher' },
      { id: 'glossary:chalking', kind: 'glossary', title: 'chalking', body: 'farinage' },
    ]);
  });

  it('sets aside specialty coatings and does not treat stain blockers as stains', () => {
    const [heat, flashing, blocker] = convert([
      { product_name: 'Heat-Flex Hi-Temp 3500 Low Gloss' },
      { product_name: 'Loxon Liquid Flashing Flat' },
      { product_name: 'Extreme Cover Stain Blocking Flat', role: 'primer', coating_family: 'acrylic_stain', interior: '1' },
    ]);
    expect(heat.active).toBe(false);
    expect(flashing.active).toBe(false);
    expect(blocker.chemistry).toBe('acrylic_latex');
  });
});
