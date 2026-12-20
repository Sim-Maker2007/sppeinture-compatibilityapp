/**
 * Tiny, dependency-free text search for datasheets (English + French).
 * A few thousand passages are searched in memory in milliseconds, which is
 * plenty for an internal product catalogue.
 */

const STOPWORDS = new Set(
  (
    'a an and are as at be by for from has have in is it its of on or that the this to was were will with ' +
    'can should what which when how does do not no use used using over under into than then there these those ' +
    'le la les un une des du de d l et ou en au aux est sont pour par sur dans avec sans que qui quoi ce cette ces ' +
    'il elle ils on ne pas plus peut doit faut se sa son ses leur leurs comme quel quelle quels quelles est-ce mon ma mes notre nos'
  ).split(' '),
);

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function tokenize(s: string): string[] {
  return normalize(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map((t) => (t.length > 3 && /[^s]s$/.test(t) ? t.slice(0, -1) : t)); // naive plural folding (EN/FR)
}

/** Split long text into overlapping passages, preferring paragraph boundaries. */
export function chunkText(text: string, size = 900, overlap = 150): string[] {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];
  const chunks: string[] = [];
  let current = '';
  let fresh = false; // current holds text not yet emitted (beyond the overlap tail)
  const add = (piece: string, sep: string) => {
    if (fresh && (current + sep + piece).length > size) {
      chunks.push(current.trim());
      current = current.slice(-overlap);
    }
    current += (current ? sep : '') + piece;
    fresh = true;
  };
  for (const para of clean.split(/\n\s*\n/)) {
    if (para.length <= size) add(para, '\n\n');
    else for (const sentence of para.split(/(?<=[.!?;:])\s+|\n/)) add(sentence, ' ');
  }
  if (fresh && current.trim()) chunks.push(current.trim());
  return chunks;
}

export interface SearchDoc {
  text: string;
}

/** Okapi BM25 ranking. */
export function bm25<T extends SearchDoc>(docs: T[], query: string, k = 8): { doc: T; score: number }[] {
  const q = [...new Set(tokenize(query))];
  if (q.length === 0 || docs.length === 0) return [];
  const k1 = 1.4;
  const b = 0.75;
  const toks = docs.map((d) => tokenize(d.text));
  const avg = toks.reduce((a, t) => a + t.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const t of toks) for (const term of new Set(t)) if (q.includes(term)) df.set(term, (df.get(term) ?? 0) + 1);

  const scored = docs.map((doc, i) => {
    const tf = new Map<string, number>();
    for (const term of toks[i]) if (q.includes(term)) tf.set(term, (tf.get(term) ?? 0) + 1);
    let score = 0;
    for (const term of q) {
      const f = tf.get(term) ?? 0;
      if (!f) continue;
      const n = df.get(term) ?? 0;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * toks[i].length) / avg)));
    }
    return { doc, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, k);
}

/**
 * French ↔ English paint vocabulary, so a question in one language also finds
 * datasheets written in the other (MF sheets are often French, SW/BM English).
 * Keys and values are normalised tokens (no accents, singular).
 */
const BILINGUAL: [string, string][] = [
  ['appret', 'primer'],
  ['scellant', 'sealer'],
  ['peinture', 'paint'],
  ['teinture', 'stain'],
  ['vernis', 'varnish'],
  ['acier', 'steel'],
  ['galvanise', 'galvanized'],
  ['aluminium', 'aluminum'],
  ['metal', 'metal'],
  ['rouille', 'rust'],
  ['beton', 'concrete'],
  ['maconnerie', 'masonry'],
  ['brique', 'brick'],
  ['stuc', 'stucco'],
  ['crepi', 'stucco'],
  ['bois', 'wood'],
  ['cedre', 'cedar'],
  ['terrasse', 'deck'],
  ['plancher', 'floor'],
  ['gypse', 'drywall'],
  ['platre', 'plaster'],
  ['vinyle', 'vinyl'],
  ['fibrociment', 'fiber'],
  ['moisissure', 'mildew'],
  ['adherence', 'adhesion'],
  ['recouvrement', 'recoat'],
  ['sechage', 'dry'],
  ['couche', 'coat'],
  ['minimale', 'minimum'],
  ['maximale', 'maximum'],
  ['exterieur', 'exterior'],
  ['interieur', 'interior'],
  ['lustre', 'gloss'],
  ['satine', 'satin'],
  ['alkyde', 'alkyd'],
  ['epoxy', 'epoxy'],
  ['urethane', 'urethane'],
  ['elastomere', 'elastomeric'],
  ['rendement', 'coverage'],
  ['neuf', 'new'],
  ['cloque', 'blister'],
  ['cloque', 'blistering'],
  ['ecaillage', 'peeling'],
  ['pele', 'peeling'],
  ['farinage', 'chalking'],
  ['fissure', 'cracking'],
  ['craquelure', 'cracking'],
  ['jaunissement', 'yellowing'],
  ['saignement', 'bleed'],
  ['huile', 'oil'],
  ['vieille', 'old'],
  ['vieux', 'old'],
  ['ancienne', 'old'],
  ['ancien', 'old'],
  ['existante', 'existing'],
  ['mur', 'wall'],
  ['plafond', 'ceiling'],
  ['odeur', 'odour'],
  ['odeur', 'odor'],
];
const BI = new Map<string, Set<string>>();
function addPair(frTerm: string, en: string) {
  // Same folding as queries ("bois" → "boi", "vernis" → "verni"), or the pair never matches.
  const fold = (t: string) => tokenize(t)[0] ?? '';
  const fr = fold(frTerm);
  en = fold(en);
  if (!fr || !en || fr === en) return;
  BI.set(fr, (BI.get(fr) ?? new Set()).add(en));
  BI.set(en, (BI.get(en) ?? new Set()).add(fr));
}
for (const [fr, en] of BILINGUAL) addPair(fr, en);

/**
 * Word pairs from a glossary ("dew point" = "point de rosée" → dew ↔ rosee).
 * Each side may list alternatives ("latex / water-based"); text in brackets is
 * ignored. Only one-word alternatives, or phrases that differ by one word on
 * each side, give a pair, so queries don't fan out to generic words.
 */
export function glossaryPairs(entries: { en: string; fr: string }[]): [string, string][] {
  const alts = (s: string) =>
    s
      .replace(/\([^)]*\)/g, ' ')
      .split('/')
      .map((a) => tokenize(a))
      .filter((t) => t.length > 0);
  const out: [string, string][] = [];
  for (const { en, fr } of entries) {
    for (const e of alts(en)) {
      for (const f of alts(fr)) {
        const shared = e.filter((t) => f.includes(t));
        const eRest = e.filter((t) => !shared.includes(t));
        const fRest = f.filter((t) => !shared.includes(t));
        if (eRest.length === 1 && fRest.length === 1 && (shared.length > 0 || (e.length === 1 && f.length === 1))) {
          // "temps d'induction" = "induction time": "temp" also means temperature.
          if (fRest[0] === 'temp') continue;
          out.push([fRest[0], eRest[0]]);
        }
      }
    }
  }
  return out;
}

/** Add term pairs (French, English) for query expansion, e.g. from a data package's glossary. */
export function addTermPairs(pairs: [string, string][]) {
  for (const [fr, en] of pairs) addPair(fr, en);
}

/** Query terms plus their translation in the other language. */
export function expandTerms(tokens: string[]): string[] {
  const out = new Set(tokens);
  for (const t of tokens) for (const x of BI.get(t) ?? []) out.add(x);
  return [...out];
}
