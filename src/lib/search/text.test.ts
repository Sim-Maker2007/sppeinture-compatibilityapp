import { describe, expect, it } from 'vitest';
import { sanitizeProductDraft } from '../domain/product-schema';
import { bm25, chunkText, tokenize } from './text';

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
