import { describe, expect, it } from 'vitest';
import { sanitizeProductDraft } from '../domain/product-schema';
import { variantKey } from '../domain/variants';
import { addTermPairs, bm25, chunkText, expandTerms, glossaryPairs, tokenize } from './text';

describe('tokenize', () => {
  it('strips accents, stopwords and simple plurals (EN/FR)', () => {
    expect(tokenize('Les apprêts pour les terrasses')).toEqual(['appret', 'terrasse']);
    expect(tokenize('Decks and primers')).toEqual(['deck', 'primer']);
    expect(tokenize('Glass')).toEqual(['glass']);
  });
});

describe('chunkText', () => {
  it('splits long text into overlapping passages without losing the end', () => {
    const paras = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} ${'lorem ipsum '.repeat(8)}`);
    const chunks = chunkText(paras.join('\n\n'), 400, 80);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(400 + 120);
    expect(chunks.at(-1)).toContain('Paragraph 29');
  });

  it('returns nothing for empty text', () => {
    expect(chunkText('   ')).toEqual([]);
  });
});

describe('bm25', () => {
  it('ranks the passage about the asked topic first', () => {
    const docs = [
      { text: 'Recoat after 4 hours. Minimum application temperature 2 °C.' },
      { text: 'Not for horizontal surfaces or decks.' },
      { text: 'Coverage 350 square feet per gallon.' },
    ];
    expect(bm25(docs, 'can it be used on a deck?')[0].doc).toBe(docs[1]);
    expect(bm25(docs, 'température minimale application')[0].doc).toBe(docs[0]);
  });
});

describe('sanitizeProductDraft', () => {
  it('keeps valid AI values and drops invalid ones', () => {
    const { input, rejected } = sanitizeProductDraft({
      brand: 'X',
      name: 'Y',
      category: 'finish',
      chemistry: 'not_a_chemistry',
      sheens: ['satin', 'velvet'],
      features: ['low_temp', 'magic'],
      ratings: { uv: 4.3, abrasion: 9 },
      minAppTempC: 3,
    });
    expect(input.brand).toBe('X');
    expect(input.chemistry).toBe('acrylic_latex');
    expect(input.sheens).toEqual(['satin']);
    expect(input.features).toEqual(['low_temp']);
    expect(input.ratings).toEqual({ uv: 4.5 });
    expect(input.minAppTempC).toBe(3);
    expect(rejected).toContain('chemistry');
  });
});

describe('variantKey', () => {
  it('groups datasheets of the same product across sheens and codes', () => {
    const k = (name: string, productLine: string | null = null) => variantKey({ brand: 'BM', name, productLine });
    expect(k('Aura Waterborne Interior Paint & Primer Satin Finish F526')).toBe(k('Aura Waterborne Interior Paint & Primer Matte Finish F522'));
    expect(k('X', 'ProMar 200 Zero VOC Interior Latex')).not.toBe(k('X', 'ProMar 400 Zero VOC Interior Latex'));
    expect(k('High Performance DTM Acrylic Enamel Semi-Gloss HP3310')).toBe(k('High Performance DTM Acrylic Enamel Gloss HP3110'));
  });
});

describe('expandTerms', () => {
  it('adds the other language for paint vocabulary', () => {
    expect(expandTerms(tokenize('apprêt acier galvanisé'))).toEqual(expect.arrayContaining(['primer', 'steel', 'galvanized']));
    expect(expandTerms(tokenize('primer for decks'))).toEqual(expect.arrayContaining(['appret', 'terrasse']));
  });

  it('matches words the query folds ("bois" → "boi")', () => {
    expect(expandTerms(tokenize('vieux bois huilé'))).toEqual(expect.arrayContaining(['wood', 'old']));
    expect(expandTerms(tokenize("peinture à l'huile"))).toContain('oil');
  });
});

describe('glossaryPairs', () => {
  it('pairs one-word terms and phrases that differ by one word, ignoring brackets', () => {
    const pairs = glossaryPairs([
      { en: 'chalking', fr: 'farinage' },
      { en: 'dew point', fr: 'point de rosée' },
      { en: 'VOC', fr: 'COV (composés organiques volatils)' },
      { en: 'caulk / sealant', fr: 'calfeutrant' },
      { en: 'galvanized steel', fr: 'acier galvanisé' },
      { en: 'induction time', fr: "temps d'induction" },
    ]);
    expect(pairs).toEqual([
      ['farinage', 'chalking'],
      ['rosee', 'dew'],
      ['cov', 'voc'],
      ['calfeutrant', 'caulk'],
      ['calfeutrant', 'sealant'],
    ]);
    addTermPairs([['farinage', 'chalking']]);
    expect(expandTerms(['farinage'])).toContain('chalking');
  });
});
