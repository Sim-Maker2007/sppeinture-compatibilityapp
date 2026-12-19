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
    'il elle ils on ne pas plus peut doit faut se sa son ses leur leurs comme'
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
