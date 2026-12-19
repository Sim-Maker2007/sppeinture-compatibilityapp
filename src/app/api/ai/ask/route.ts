import { NextResponse } from 'next/server';
import { z } from 'zod';
import { askQuestion } from '@/lib/ai/tasks';
import { handler, readJson } from '@/lib/api';
import { listProducts, listRules, searchPassages } from '@/lib/db/queries';
import { bm25 } from '@/lib/search/text';
import { CHEMISTRY_INFO, existingLabel, SUBSTRATE_INFO } from '@/lib/domain/catalog';
import type { ExistingCoating, Substrate } from '@/lib/domain/types';

export const POST = handler(async (req: Request) => {
  const body = await readJson(req);
  const question = z.string().trim().min(3).max(2000).parse(body.question);
  const lang = body.lang === 'fr' || body.lang === 'en' ? body.lang : 'auto';

  const [products, passages, ruleRows] = await Promise.all([listProducts(), searchPassages(question, { limit: 6 }), listRules()]);
  const rules = ruleRows
    .filter((r) => r.note)
    .map((r) => {
      const title =
        r.kind === 'substrate'
          ? `${CHEMISTRY_INFO[r.chemistry].label} directly on ${SUBSTRATE_INFO[r.target as Substrate].label}`
          : `${CHEMISTRY_INFO[r.chemistry].label} over ${existingLabel(r.target as ExistingCoating)}`;
      return { title, text: `${title}: compatibility ${r.score}/100. ${r.note}` };
    });

  // Only the products that matter for this question go into the prompt: those
  // whose datasheets matched, plus the best name matches.
  const active = products.filter((p) => p.active);
  const fromPassages = new Set(passages.map((p) => p.productId));
  const byName = bm25(active.map((p) => ({ p, text: `${p.brand} ${p.name} ${p.productLine ?? ''}` })), question, 25).map((h) => h.doc.p);
  const relevant = [...active.filter((p) => fromPassages.has(p.id)), ...byName.filter((p) => !fromPassages.has(p.id))].slice(0, 40);

  const result = await askQuestion(question, {
    products: relevant.length ? relevant : active.slice(0, 40),
    passages,
    rules,
    lang,
  });
  return NextResponse.json(result);
});
