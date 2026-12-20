import { NextResponse } from 'next/server';
import { handler, readJson } from '@/lib/api';
import { getSpaceType, listProducts, loadRuleSet, siteClimateFor } from '@/lib/db/queries';
import { criteriaSchema } from '@/lib/domain/criteria';
import { recommend } from '@/lib/engine/recommend';

export const POST = handler(async (req: Request) => {
  const body = await readJson(req);
  const criteria = criteriaSchema.parse(body.criteria);
  const [products, rules, site, space] = await Promise.all([
    listProducts(),
    loadRuleSet(),
    siteClimateFor(criteria),
    getSpaceType(criteria.space),
  ]);
  return NextResponse.json(recommend(criteria, products, rules, { site, space }));
});
