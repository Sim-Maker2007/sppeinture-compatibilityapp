import { NextResponse } from 'next/server';
import { handler } from '@/lib/api';
import { getStation, listProducts, listSpaceTypes, loadRuleSet } from '@/lib/db/queries';
import { stationLabel } from '@/lib/domain/climate';
import { GOLDEN_JOBS } from '@/lib/golden/jobs';
import { runAllGolden } from '@/lib/golden/run';
import { toCsv } from '@/lib/import/csv';

/** Run the golden test jobs against the live catalogue and rules. ?format=csv → review sheet. */
export const GET = handler(async (req: Request) => {
  const [products, rules, spaces] = await Promise.all([listProducts(), loadRuleSet(), listSpaceTypes()]);
  const results = await runAllGolden(GOLDEN_JOBS, products, rules, async (id, month) => {
    const st = await getStation(id);
    const m = st?.months.find((x) => x.month === month);
    return st && m ? { stationLabel: stationLabel(st.station), month: m } : undefined;
  }, spaces);
  if (new URL(req.url).searchParams.get('format') !== 'csv') return NextResponse.json(results);

  const rows = [
    ['ID', 'Job', 'Situation', 'Proposed correct answer', 'Why', "App's answer today (top 3)", 'Matches?', 'Your verdict (OK / change)', 'Your correction'],
    ...results.map((r) => [
      r.id,
      r.title,
      r.situation,
      r.expected,
      r.why,
      r.top.map((t, i) => `${i + 1}. ${t.score}% ${t.system}`).join('\n'),
      r.pass ? 'Yes' : `No: ${r.failures.join(' ')}`,
      '',
      '',
    ]),
  ];
  return new Response('\uFEFF' + toCsv(rows), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="test-jobs-review.csv"' },
  });
});
