import { connection } from 'next/server';
import { getStation, listProducts, listSpaceTypes, loadRuleSet } from '@/lib/db/queries';
import { stationLabel } from '@/lib/domain/climate';
import { GOLDEN_JOBS } from '@/lib/golden/jobs';
import { runAllGolden } from '@/lib/golden/run';

export default async function TestJobsPage() {
  await connection();
  const [products, rules, spaces] = await Promise.all([listProducts(), loadRuleSet(), listSpaceTypes()]);
  const results = await runAllGolden(GOLDEN_JOBS, products, rules, async (id, month) => {
    const st = await getStation(id);
    const m = st?.months.find((x) => x.month === month);
    return st && m ? { stationLabel: stationLabel(st.station), month: m } : undefined;
  }, spaces);
  const passed = results.filter((r) => r.pass).length;
  const known = results.filter((r) => !r.pass && r.knownIssue).length;
  const failed = results.length - passed - known;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Test jobs</h1>
          <p className="max-w-3xl text-sm text-slate-500">
            {results.length} real situations with the answer an experienced painter would accept, run against the current catalogue and
            compatibility rules. Check this page after changing rules or importing products: a new failure means the change broke
            something, or the expected answer needs another look.
          </p>
        </div>
        <a href="/api/golden?format=csv" className="btn ml-auto">
          Download review sheet (CSV)
        </a>
      </div>
      <div className="flex gap-2 text-sm">
        <span className="rounded-full bg-emerald-50 px-3 py-1 font-medium text-emerald-800">{passed} pass</span>
        {failed > 0 && <span className="rounded-full bg-red-50 px-3 py-1 font-medium text-red-800">{failed} fail</span>}
        {known > 0 && <span className="rounded-full bg-amber-50 px-3 py-1 font-medium text-amber-800">{known} known issues</span>}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Job</th>
              <th className="px-3 py-2">Expected</th>
              <th className="px-3 py-2">App&apos;s answer (top 3)</th>
              <th className="px-3 py-2">Result</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 align-top">
                <td className="w-64 px-3 py-2.5">
                  <div className="font-medium text-slate-900">
                    <span className="text-slate-400">{r.id}</span> {r.title}
                  </div>
                  <div className="text-xs text-slate-500">{r.situation}</div>
                </td>
                <td className="w-72 px-3 py-2.5 text-xs text-slate-600">
                  {r.expected}
                  <div className="mt-1 text-slate-400">{r.why}</div>
                </td>
                <td className="px-3 py-2.5 text-xs">
                  <ol className="space-y-0.5">
                    {r.top.map((t, i) => (
                      <li key={i}>
                        <span className="font-semibold text-slate-700">{t.score}%</span> <span className="text-slate-600">{t.system}</span>
                      </li>
                    ))}
                  </ol>
                </td>
                <td className="w-56 px-3 py-2.5 text-xs">
                  {r.pass ? (
                    <span className="font-semibold text-emerald-700">✓ Pass</span>
                  ) : (
                    <>
                      <span className={`font-semibold ${r.knownIssue ? 'text-amber-700' : 'text-red-700'}`}>
                        {r.knownIssue ? '⚠ Known issue' : '✕ Fail'}
                      </span>
                      <ul className="mt-1 space-y-0.5 text-slate-500">
                        {r.failures.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                      {r.knownIssue && <p className="mt-1 text-slate-400">{r.knownIssue}</p>}
                    </>
                  )}
                  {r.status === 'proposed' && <div className="mt-1 text-[11px] text-slate-400">Expected answer awaiting the team&apos;s review</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
