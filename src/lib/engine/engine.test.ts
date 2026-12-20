import { describe, expect, it } from 'vitest';
import { DEFAULT_CRITERIA, mergeCriteria } from '../domain/criteria';
import { SAMPLE_PRODUCTS } from '../domain/sample-products';
import type { JobCriteria, Product } from '../domain/types';
import { explainDelta, recommend } from './recommend';
import { productPurpose } from '../domain/purpose';
import { siteSteps } from './prep';
import { computeRequirements, evaluateSystem } from './score';

const byId = (id: string): Product => {
  const p = SAMPLE_PRODUCTS.find((x) => x.id === id);
  if (!p) throw new Error(id);
  return p;
};
const job = (patch: Partial<JobCriteria>): JobCriteria => ({ ...DEFAULT_CRITERIA, ...patch });
const INTERIOR = { presetId: 'interior', stationId: null, minTempC: 15, maxTempC: 28, freezeThaw: false, humidity: 'moderate' as const };

describe('requirements', () => {
  it('vinyl siding in a Québec climate needs maximum flexibility', () => {
    const r = computeRequirements(job({ substrate: 'vinyl_siding' }));
    expect(r.flexibility).toBe(5);
    expect(r.uv).toBe(4.5);
  });

  it('interior jobs have no UV requirement', () => {
    const r = computeRequirements(job({ location: 'interior', substrate: 'drywall', climate: INTERIOR }));
    expect(r.uv).toBeNull();
    expect(r.breathability).toBeNull();
  });
});

describe('known failure modes', () => {
  it('alkyd on galvanized is flagged as incompatible and capped', () => {
    const s = evaluateSystem(job({ substrate: 'galvanized' }), byId('sample-alkyd-enamel'), null);
    const adhesion = s.factors.find((f) => f.key === 'adhesion')!;
    expect(adhesion.score).toBeLessThan(30);
    expect(s.score).toBeLessThanOrEqual(adhesion.score + 10);
    expect(s.limitedBy).toBe('adhesion');
  });

  it('a "rust-inhibitive" alkyd primer is not rescued on zinc', () => {
    const s = evaluateSystem(job({ substrate: 'galvanized' }), byId('sample-ext-standard-acrylic'), byId('sample-rust-primer'));
    expect(s.factors.find((f) => f.key === 'adhesion')!.score).toBeLessThan(30);
  });

  it('galvanized → a DTM system wins', () => {
    const r = recommend(job({ substrate: 'galvanized', sun: 'partial' }), SAMPLE_PRODUCTS);
    const first = r.best!.primer ?? r.best!.finish;
    expect(first.chemistry).toBe('dtm_acrylic');
  });

  it('cedar → first coat blocks tannins (or is a penetrating stain)', () => {
    const r = recommend(job({ substrate: 'wood_cedar' }), SAMPLE_PRODUCTS);
    const first = r.best!.primer ?? r.best!.finish;
    const blocks = first.features.includes('tannin_blocking') || ['alkyd', 'oil_stain'].includes(first.chemistry);
    expect(blocks).toBe(true);
  });

  it('latex straight onto cedar scores lower than with a tannin-blocking primer', () => {
    const c = job({ substrate: 'wood_cedar' });
    const bare = evaluateSystem(c, byId('sample-ext-standard-acrylic'), null);
    const primed = evaluateSystem(c, byId('sample-ext-standard-acrylic'), byId('sample-acrylic-tannin-primer'));
    expect(primed.score).toBeGreaterThan(bare.score);
  });

  it('melamine cabinets require a bonding primer', () => {
    const r = recommend(job({ location: 'interior', substrate: 'laminate', traffic: 'high', climate: INTERIOR }), SAMPLE_PRODUCTS);
    expect(r.best!.primer).not.toBeNull();
    const p = r.best!.primer!;
    expect(p.features.includes('bonding') || p.chemistry === 'bonding_acrylic' || p.chemistry === 'shellac').toBe(true);
  });

  it('deck → penetrating stain beats film-forming paint', () => {
    const r = recommend(job({ substrate: 'wood_deck', traffic: 'high' }), SAMPLE_PRODUCTS);
    expect(r.best!.finish.chemistry).toBe('oil_stain');
  });

  it('brick in freeze-thaw: elastomeric loses on breathability', () => {
    const c = job({ substrate: 'brick' });
    const elasto = evaluateSystem(c, byId('sample-elastomeric'), null);
    const silicate = evaluateSystem(c, byId('sample-silicate'), null);
    expect(elasto.factors.find((f) => f.key === 'breathability')!.score).toBeLessThan(70);
    expect(silicate.score).toBeGreaterThan(elasto.score);
  });

  it('dark colour on vinyl without a vinyl-safe formula is capped hard', () => {
    const s = evaluateSystem(job({ substrate: 'vinyl_siding', darkColor: true }), byId('sample-ext-standard-acrylic'), null);
    expect(s.limitedBy).toBe('heat');
    expect(s.score).toBeLessThan(50);
  });

  it('glossy old oil paint: bonding primer beats direct latex', () => {
    const c = job({ substrate: 'wood_softwood', existingCoating: 'alkyd', condition: 'glossy' });
    const direct = evaluateSystem(c, byId('sample-ext-standard-acrylic'), null);
    const bonded = evaluateSystem(c, byId('sample-ext-standard-acrylic'), byId('sample-bonding-primer'));
    expect(bonded.score - direct.score).toBeGreaterThan(10);
  });

  it('peeling paint caps every system', () => {
    const r = recommend(job({ existingCoating: 'acrylic_latex', condition: 'peeling' }), SAMPLE_PRODUCTS);
    for (const s of r.systems) expect(s.score).toBeLessThanOrEqual(80);
  });
});

describe('application temperature', () => {
  it('below the datasheet minimum the system is capped', () => {
    const c = job({ substrate: 'fiber_cement', applicationTempC: 5 });
    const s = evaluateSystem(c, byId('sample-ext-economy-latex'), null); // min 10 °C
    expect(s.factors.find((f) => f.key === 'application')!.score).toBe(20);
    expect(s.score).toBeLessThanOrEqual(30);
    const lowTemp = evaluateSystem(c, byId('sample-ext-premium-acrylic'), null); // min 2 °C
    expect(lowTemp.factors.find((f) => f.key === 'application')!.score).toBe(100);
  });
});

describe('budget and explanations', () => {
  it('finds the best system under budget and explains the gap with sun exposure', () => {
    const r = recommend(job({ substrate: 'fiber_cement', sun: 'full', budgetMaxPerGallon: 50 }), SAMPLE_PRODUCTS);
    expect(r.best!.finish.pricePerGallon!).toBeGreaterThan(50);
    expect(r.budgetPick).not.toBeNull();
    expect(r.budgetPick!.system.finish.pricePerGallon!).toBeLessThanOrEqual(50);
    const d = r.budgetPick!.delta!;
    expect(d.scoreDiff).toBeGreaterThan(0);
    expect(d.drivers[0].key).toBe('uv');
    expect(d.sentence).toMatch(/Holds \d+ pts less .*sun exposure/);
  });

  it('in the shade the UV gap mostly disappears', () => {
    const sunny = recommend(job({ substrate: 'fiber_cement', sun: 'full', budgetMaxPerGallon: 50 }), SAMPLE_PRODUCTS);
    const shade = recommend(job({ substrate: 'fiber_cement', sun: 'shade', budgetMaxPerGallon: 50 }), SAMPLE_PRODUCTS);
    const gap = (r: typeof sunny) => (r.budgetPick?.delta?.scoreDiff ?? 0);
    expect(gap(shade)).toBeLessThan(gap(sunny));
  });

  it('budget pick is the best system itself when it already fits', () => {
    const r = recommend(job({ substrate: 'fiber_cement', budgetMaxPerGallon: 500 }), SAMPLE_PRODUCTS);
    expect(r.budgetPick!.system.id).toBe(r.best!.id);
    expect(r.budgetPick!.delta).toBeNull();
  });

  it('explainDelta reports the price difference', () => {
    const c = job({ substrate: 'fiber_cement' });
    const a = evaluateSystem(c, byId('sample-ext-premium-acrylic'), null);
    const b = evaluateSystem(c, byId('sample-ext-contractor-acrylic'), null);
    const d = explainDelta(a, b);
    expect(d.priceDiff).toBe(35);
    expect(d.sentence).toContain('$35/gal less');
  });
});

describe('filtering', () => {
  it('interior job never recommends exterior-only products', () => {
    const r = recommend(job({ location: 'interior', substrate: 'drywall', climate: INTERIOR }), SAMPLE_PRODUCTS);
    for (const s of r.systems) {
      expect(s.finish.interior).toBe(true);
      if (s.primer) expect(s.primer.interior).toBe(true);
    }
    expect(r.excluded.some((e) => e.reason === 'Exterior-only product')).toBe(true);
  });

  it('sheen preference filters finishes', () => {
    const r = recommend(job({ substrate: 'fiber_cement', sheen: 'gloss' }), SAMPLE_PRODUCTS);
    for (const s of r.systems) expect(s.finish.sheens).toContain('gloss');
  });
});

describe('mergeCriteria', () => {
  it('keeps valid fields, rejects invalid ones and applies climate presets', () => {
    const { criteria, rejected } = mergeCriteria(DEFAULT_CRITERIA, {
      substrate: 'vinyl_siding',
      sun: 'blazing',
      budgetMaxPerGallon: 55,
      climate: { presetId: 'prairies' },
    });
    expect(criteria.substrate).toBe('vinyl_siding');
    expect(criteria.sun).toBe(DEFAULT_CRITERIA.sun);
    expect(criteria.budgetMaxPerGallon).toBe(55);
    expect(criteria.climate.minTempC).toBe(-21);
    expect(criteria.climate.stationId).toBe('5023222');
    expect(rejected).toContain('sun');
  });
});

describe('regressions', () => {
  it('peeling old oil paint on cedar: a metal-only primer is not chosen', () => {
    const r = recommend(
      job({ existingCoating: 'alkyd', condition: 'peeling', darkColor: true, applicationTempC: 8, budgetMaxPerGallon: 55, sheen: 'satin' }),
      SAMPLE_PRODUCTS,
    );
    for (const s of [r.best!, r.budgetPick!.system]) {
      const first = s.primer ?? s.finish;
      expect(first.approvedSubstrates.length === 0 || first.approvedSubstrates.includes('wood_cedar')).toBe(true);
    }
  });

  it('when scores are capped to the same value, the better underlying system ranks first', () => {
    const r = recommend(job({ existingCoating: 'acrylic_latex', condition: 'peeling' }), SAMPLE_PRODUCTS);
    for (let i = 1; i < r.systems.length; i++) {
      const [a, b] = [r.systems[i - 1], r.systems[i]];
      if (a.score === b.score) expect(a.weightedScore).toBeGreaterThanOrEqual(b.weightedScore);
    }
  });
});

describe('datasheet data from manufacturers', () => {
  const finish = (patch: Partial<Product>): Product => ({ ...byId('sample-ext-standard-acrylic'), ...patch });

  it('a "do not use on" exclusion caps the system, whichever coat has it', () => {
    const c = job({ substrate: 'wood_deck' });
    const excludedFinish = evaluateSystem(c, finish({ excludedSubstrates: ['wood_deck'] }), null);
    expect(excludedFinish.score).toBeLessThanOrEqual(25);
    expect(excludedFinish.factors[0].note).toMatch(/not to use it on/);
    const excludedPrimer = evaluateSystem(c, byId('sample-ext-standard-acrylic'), { ...byId('sample-bonding-primer'), excludedSubstrates: ['wood_deck'] });
    expect(excludedPrimer.score).toBeLessThanOrEqual(25);
  });

  it('substrates missing from a partial datasheet list are neutral', () => {
    const c = job({ substrate: 'fiber_cement' });
    const none = evaluateSystem(c, finish({ approvedSubstrates: [] }), null);
    const other = evaluateSystem(c, finish({ approvedSubstrates: ['drywall'] }), null);
    const listed = evaluateSystem(c, finish({ approvedSubstrates: ['fiber_cement'] }), null);
    expect(other.score).toBe(none.score);
    expect(listed.factors[0].score).toBeGreaterThan(none.factors[0].score);
  });

  it("prefers the primer the finish's datasheet specifies and shows its advice", () => {
    const primerA = { ...byId('sample-bonding-primer'), id: 'primer-a', name: 'Primer A' };
    const primerB = { ...byId('sample-bonding-primer'), id: 'primer-b', name: 'Primer B' };
    const f = finish({
      id: 'fin',
      systems: [{ substrate: 'vinyl_siding', primerId: 'primer-b', primerText: '1 coat Primer B', selfPriming: false }],
    });
    const r = recommend(job({ substrate: 'vinyl_siding', darkColor: false }), [primerA, primerB, f]);
    const s = r.systems.find((x) => x.finish.id === 'fin')!;
    expect(s.primer?.id).toBe('primer-b');
    expect(s.manufacturerAdvice).toBe('1 coat Primer B');
    expect(s.factors.find((x) => x.key === 'intercoat')!.score).toBe(96);
  });

  it('manufacturer self-priming lifts a weak bare-substrate score but never an incompatible one', () => {
    const c = job({ substrate: 'drywall', location: 'interior', climate: INTERIOR });
    const base = evaluateSystem(c, finish({ interior: true }), null);
    const self = evaluateSystem(
      c,
      finish({ interior: true, approvedSubstrates: ['drywall'], systems: [{ substrate: 'any', primerId: null, primerText: null, selfPriming: true }] }),
      null,
    );
    expect(self.factors[0].score).toBeGreaterThanOrEqual(Math.max(88, base.factors[0].score));
    const galv = evaluateSystem(
      job({ substrate: 'galvanized' }),
      { ...byId('sample-alkyd-enamel'), systems: [{ substrate: 'any', primerId: null, primerText: null, selfPriming: true }] },
      null,
    );
    expect(galv.factors[0].score).toBeLessThan(30);
  });

  it('a general (substrate-less) system never lifts a substrate the datasheet does not list', () => {
    const c = job({ substrate: 'wood_deck', traffic: 'high' });
    const primer = { ...byId('sample-oil-wood-primer'), id: 'p1' };
    const general = finish({ id: 'f1', systems: [{ substrate: 'any', primerId: 'p1', primerText: 'Use primer P1', selfPriming: false }] });
    const s = evaluateSystem(c, general, primer);
    expect(s.factors[0].score).toBeLessThan(60);
    expect(s.manufacturerAdvice).toBe('Use primer P1');
  });

  it('a self-priming product is self-priming on the substrates its datasheet lists', () => {
    const c = job({ substrate: 'vinyl_siding' });
    const plain = evaluateSystem(c, finish({ features: [] }), null);
    const self = evaluateSystem(c, finish({ features: ['self_priming'], approvedSubstrates: ['vinyl_siding'] }), null);
    expect(self.factors[0].score).toBeGreaterThan(plain.factors[0].score);
  });

  it('groups sheen variants of the same product into one result', () => {
    const base = byId('sample-ext-standard-acrylic');
    const flat = { ...base, id: 'd-flat', name: 'Duration Exterior Flat', productLine: 'Duration Exterior', sheens: ['flat' as const] };
    const satin = { ...base, id: 'd-satin', name: 'Duration Exterior Satin', productLine: 'Duration Exterior', sheens: ['satin' as const] };
    const r = recommend(job({ substrate: 'fiber_cement' }), [flat, satin]);
    expect(r.systems).toHaveLength(1);
    expect(r.systems[0].otherSheens).toEqual([r.systems[0].finish.id === 'd-flat' ? 'satin' : 'flat']);
  });
});

describe('climate stations and colours', () => {
  const climate = (min: number, max: number) => ({ presetId: null, stationId: null, minTempC: min, maxTempC: max, freezeThaw: true, humidity: 'moderate' as const });

  it('seasonal swing (monthly means) sets the extra flexibility needed', () => {
    const flex = (min: number, max: number) => computeRequirements(job({ substrate: 'wood_softwood', climate: climate(min, max) })).flexibility;
    expect(flex(-14, 26)).toBe(4); // Montréal: 3 + 1
    expect(flex(-9, 27)).toBe(3.5); // Toronto: 3 + 0.5
    expect(flex(-9, 21)).toBe(3); // St. John's: 3
  });

  it('a chosen colour sets the vinyl heat risk; vinyl-safe still needs a palette colour', () => {
    const dark = { brand: 'SW', number: 'SW 6258', name: 'Tricorn Black', hex: '#2F2F30', lrv: 3, peakWallTempC: 72, vinylRisk: 'high' as const };
    const light = { ...dark, number: 'SW 7015', name: 'Repose Gray', lrv: 58.5, peakWallTempC: 49, vinylRisk: 'low' as const };
    const c = job({ substrate: 'vinyl_siding', color: dark });
    const plain = evaluateSystem(c, byId('sample-ext-standard-acrylic'), null);
    expect(plain.limitedBy).toBe('heat');
    expect(plain.factors.find((f) => f.key === 'heat')!.note).toMatch(/LRV 3, about 72 °C/);
    const safe = evaluateSystem(c, byId('sample-ext-premium-acrylic'), null);
    expect(safe.factors.find((f) => f.key === 'heat')!.score).toBe(80);
    expect(safe.factors.find((f) => f.key === 'heat')!.note).toMatch(/vinyl-safe palette/);
    const lightSys = evaluateSystem(job({ substrate: 'vinyl_siding', color: light }), byId('sample-ext-standard-acrylic'), null);
    expect(lightSys.factors.find((f) => f.key === 'heat')!.score).toBe(100);
  });
});

describe('month-specific site advice', () => {
  it('warns about morning dew and short latex seasons', () => {
    const steps = siteSteps(
      {
        stationLabel: 'Montreal, QC',
        month: { month: 11, meanMaxC: 6, meanMinC: -2, rh0600Pct: 88, rh1500Pct: 70, dawnMarginC: -1.5, freezeThawDays: 12, paintDaysLatex: 4, paintDaysLowTempLatex: 14, rainDays: 12 },
      },
      null,
    ).map((s) => s.text);
    expect(steps.join(' ')).toMatch(/In Nov near Montreal, QC: average high 6 °C/);
    expect(steps.join(' ')).toMatch(/morning dew is normal/);
    expect(steps.join(' ')).toMatch(/Only about 4 days .* about 14 with a low-temperature product/);
    expect(steps.join(' ')).toMatch(/humidity averages 88 %/);
    expect(steps.join(' ')).toMatch(/below freezing/);
  });
});

describe('product purpose from its name', () => {
  it('a metal primer is marked down as the first coat on wood', () => {
    const c = job({ substrate: 'wood_weathered' });
    const woodPrimer = { ...byId('sample-oil-wood-primer'), id: 'w', name: 'Exterior Oil-Based Wood Primer' };
    const metalPrimer = { ...byId('sample-oil-wood-primer'), id: 'm', name: 'Universal Metal Primer', approvedSubstrates: [] };
    const finish = byId('sample-ext-standard-acrylic');
    const a = evaluateSystem(c, finish, woodPrimer);
    const b = evaluateSystem(c, finish, metalPrimer);
    expect(a.factors[0].score - b.factors[0].score).toBeGreaterThanOrEqual(20);
    expect(b.factors[0].note).toMatch(/made for metal/);
  });
});

describe('productPurpose', () => {
  it('reads purpose from the name, else from a single-kind surface list', () => {
    const p = (name: string, approvedSubstrates: Product['approvedSubstrates'] = []) => productPurpose({ name, productLine: null, approvedSubstrates });
    expect(p('Universal Metal Primer')).toBe('metal');
    expect(p('LOXON Concrete & Masonry Primer/Sealer')).toBe('masonry');
    expect(p('Exterior Oil-Based Wood Primer')).toBe('wood');
    expect(p('Prime All Multi-Surface Latex Primer')).toBeNull();
    expect(p('High Performance Shop Primer', ['steel', 'galvanized', 'aluminum'])).toBe('metal');
    expect(p('Shop Primer', ['steel'])).toBe('metal');
    expect(p('Some Primer', ['wood_softwood'])).toBeNull();
    expect(p('Fresh Start Primer', ['drywall', 'wood_softwood', 'steel'])).toBeNull();
  });
});

describe('strong solvents (safety data sheets)', () => {
  const solventEnamel: Product = { ...byId('sample-alkyd-enamel'), id: 'solv', features: ['strong_solvents'] };

  it('a strong-solvent coat straight over old latex is capped, with a solvent-rub tip', () => {
    const c = job({ substrate: 'steel', existingCoating: 'acrylic_latex', condition: 'sound', sun: 'partial' });
    const plain = evaluateSystem(c, byId('sample-alkyd-enamel'), null);
    const solvent = evaluateSystem(c, solventEnamel, null);
    const adhesion = solvent.factors.find((f) => f.key === 'adhesion')!;
    expect(adhesion.score).toBeLessThanOrEqual(50);
    expect(adhesion.note).toMatch(/strong solvents.*solvent rub/);
    expect(solvent.score).toBeLessThan(plain.score);
  });

  it('a strong-solvent finish over a latex primer is capped unless its datasheet pairs them', () => {
    const c = job({ substrate: 'wood_softwood' });
    const primer = byId('sample-acrylic-tannin-primer');
    expect(evaluateSystem(c, solventEnamel, primer).factors.find((f) => f.key === 'intercoat')!.score).toBe(55);
    const paired: Product = { ...solventEnamel, systems: [{ substrate: 'steel', primerId: primer.id, primerText: null, selfPriming: false }] };
    expect(evaluateSystem(c, paired, primer).factors.find((f) => f.key === 'intercoat')!.score).toBeGreaterThan(55);
  });
});

describe('occupied spaces', () => {
  const c = job({ location: 'interior', substrate: 'drywall', climate: INTERIOR, existingCoating: 'acrylic_latex', condition: 'sound', space: 'daycare' });
  const odour = (score: number) => ({ score, level: 'low', reoccupancyHours: 4, healthFlags: [] });
  const base = byId('sample-int-premium');
  const ok: Product = { ...base, id: 'ok', name: 'Calm Matte', odour: odour(0.5), certifications: ['greenguard_gold'] };
  const plain: Product = { ...base, id: 'plain', name: 'Another Matte', odour: odour(0.5) };
  const unsuitable: Product = { ...base, id: 'bad', name: 'Solvent Enamel', odour: odour(5), spaceLimits: { daycare: { verdict: 'not_suitable', reasons: 'solvent-borne; VOC 340 g/L > 50 g/L' } } };
  const late: Product = { ...base, id: 'late', name: 'Late Matte', odour: odour(1.5), spaceLimits: { daycare: { verdict: 'after_hours_only', reasons: 'OK after hours with 12 h ventilation' } } };
  const unknown: Product = { ...base, id: 'unknown', name: 'No Data Matte', odour: null };
  const products = [plain, unsuitable, late, unknown, ok, byId('sample-drywall-primer')];
  const space = {
    id: 'daycare',
    nameEn: 'Daycare - occupied',
    nameFr: null,
    notes: 'Paint when closed and ventilate before reopening.',
    preferredCertifications: ['greenguard_gold'],
    maxOdourScore: 1,
    maxVocGL: 50,
    waterborneOnly: true,
  };

  it('removes unsuitable products, keeps after-hours ones only after hours, and flags missing data', () => {
    const r = recommend(c, products, undefined, { space });
    const ids = r.systems.map((s) => s.finish.id);
    expect(ids).not.toContain('bad');
    expect(ids).not.toContain('late');
    expect(r.space).toMatchObject({ removed: 1, afterHoursOnly: 1, reasons: ['solvent-borne', 'VOC over 50 g/L'] });
    expect(r.systems.find((s) => s.finish.id === 'unknown')!.space!.verdict).toBe('verify');
    expect(r.prep[0].text).toMatch(/Daycare.*ventilate/i);

    const after = recommend({ ...c, afterHours: true }, products, undefined, { space });
    expect(after.systems.find((s) => s.finish.id === 'late')!.space!.verdict).toBe('after_hours_only');
  });

  it('at equal hold scores, the certification the space prefers ranks first', () => {
    const r = recommend(c, products, undefined, { space });
    expect(r.best!.finish.id).toBe('ok');
    expect(r.best!.space!.preferredCerts).toEqual(['greenguard_gold']);
  });
});

describe('product purpose: floors and finishes', () => {
  it('floor paints are only offered for floors and decks', () => {
    const floor: Product = { ...byId('sample-int-premium'), id: 'floor', name: 'Porch & Floor Enamel', exterior: true };
    const walls = recommend(job({ location: 'interior', substrate: 'drywall', climate: INTERIOR }), [floor, byId('sample-int-premium')]);
    expect(walls.systems.map((s) => s.finish.id)).not.toContain('floor');
    expect(walls.excluded.find((e) => e.productId === 'floor')!.reason).toMatch(/floor/i);
    const floors = recommend(job({ location: 'interior', substrate: 'concrete_floor', climate: INTERIOR }), [floor]);
    expect(floors.systems.map((s) => s.finish.id)).toContain('floor');
  });

  it('a wood stain over a primer on steel is capped as made for another surface', () => {
    const c = job({ substrate: 'steel', sun: 'partial' });
    const stain = byId('sample-solid-stain');
    const s = evaluateSystem(c, stain, byId('sample-rust-primer'));
    const f = s.factors.find((x) => x.key === 'purpose')!;
    expect(f.note).toMatch(/wood finish/);
    expect(s.score).toBeLessThanOrEqual(65);
    // …unless its datasheet lists the surface
    const listed = evaluateSystem(c, { ...stain, approvedSubstrates: ['steel'] }, byId('sample-rust-primer'));
    expect(listed.factors.find((x) => x.key === 'purpose')).toBeUndefined();
  });
});
