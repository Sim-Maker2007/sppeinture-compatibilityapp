import { NextResponse } from 'next/server';
import { z } from 'zod';
import { askQuestion } from '@/lib/ai/tasks';
import { handler, readJson } from '@/lib/api';
import { listPassages, listProducts, listRules } from '@/lib/db/queries';
import { CHEMISTRY_INFO, existingLabel, SUBSTRATE_INFO } from '@/lib/domain/catalog';
import type { ExistingCoating, Substrate } from '@/lib/domain/types';

export const POST = handler(async (req: Request) => {
  const body = await readJson(req);
  const question = z.string().trim().min(3).max(2000).parse(body.question);
  const lang = body.lang === 'fr' || body.lang === 'en' ? body.lang : 'auto';

  const [products, passages, ruleRows] = await Promise.all([listProducts(), listPassages(), listRules()]);
  const rules = ruleRows
    .filter((r) => r.note)
    .map((r) => {
      const title =
        r.kind === 'substrate'
          ? `${CHEMISTRY_INFO[r.chemistry].label} directly on ${SUBSTRATE_INFO[r.target as Substrate].label}`
          : `${CHEMISTRY_INFO[r.chemistry].label} over ${existingLabel(r.target as ExistingCoating)}`;
      return { title, text: `${title}: compatibility ${r.score}/100. ${r.note}` };
    });

  const result = await askQuestion(question, {
    products: products.filter((p) => p.active),
    passages,
    rules,
    lang,
  });
  return NextResponse.json(result);
});
