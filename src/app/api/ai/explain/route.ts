import { NextResponse } from 'next/server';
import { aiConfig } from '@/lib/ai/openrouter';
import { explainRecommendation } from '@/lib/ai/tasks';
import { handler, jsonError, parseLang, readJson } from '@/lib/api';
import { getSpaceType, listProducts, loadRuleSet, searchPassages, siteClimateFor } from '@/lib/db/queries';
import { existingLabel, SUBSTRATE_INFO } from '@/lib/domain/catalog';
import { criteriaSchema } from '@/lib/domain/criteria';
import { recommend } from '@/lib/engine/recommend';

export const POST = handler(async (req: Request) => {
  const body = await readJson(req);
  const criteria = criteriaSchema.parse(body.criteria);
  // Recompute on the server: the explanation is always about the engine's real output.
  const [products, rules, site, space] = await Promise.all([
    listProducts(),
    loadRuleSet(),
    siteClimateFor(criteria),
    getSpaceType(criteria.space),
  ]);
  const rec = recommend(criteria, products, rules, { site, space });
  if (!rec.best) return jsonError('No system to explain for this job.', 400);

  const systems = [rec.best, rec.budgetPick?.system, rec.valuePick?.system];
  const ids = [...new Set(systems.flatMap((s) => (s ? [s.finish.id, s.primer?.id] : [])).filter((x): x is string => !!x))];
  const query = [
    SUBSTRATE_INFO[criteria.substrate].label,
    existingLabel(criteria.existingCoating),
    'surface preparation primer application temperature recoat dry time limitations',
    criteria.notes,
  ].join(' ');
  const top = await searchPassages(query, { limit: 6, productIds: ids });

  const text = await explainRecommendation(criteria, rec, top, parseLang(body.lang));
  return NextResponse.json({ text, model: aiConfig().model });
});
