import { NextResponse } from 'next/server';
import { handler, readJson } from '@/lib/api';
import { listProducts, loadRuleSet, siteClimateFor } from '@/lib/db/queries';
import { criteriaSchema } from '@/lib/domain/criteria';
import { recommend } from '@/lib/engine/recommend';

export const POST = handler(async (req: Request) => {
  const body = await readJson(req);
  const criteria = criteriaSchema.parse(body.criteria);
  const [products, rules, site] = await Promise.all([listProducts(), loadRuleSet(), siteClimateFor(criteria)]);
  return NextResponse.json(recommend(criteria, products, rules, { site }));
});
