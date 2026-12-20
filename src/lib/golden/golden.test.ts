import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stationLabel } from '../domain/climate';
import { convertPackage, unzipPackage } from '../import/package';
import { GOLDEN_JOBS, type GoldenJob } from './jobs';
import { runGolden } from './run';

/**
 * Golden test jobs against the bundled manufacturer catalogue and the default
 * rules. If a rule or data change breaks one of these, either the change is
 * wrong or the job's expected answer needs the team's review.
 */
const pkg = convertPackage(unzipPackage(new Uint8Array(fs.readFileSync(new URL('../../../seed/paint_compat_db.zip', import.meta.url)))));
const products = pkg.products.map((p) => p.product);
const stations = new Map(pkg.stations.map((s) => [s.station.id, s]));

function check(job: GoldenJob) {
  const st = job.site ? stations.get(job.site.stationId) : undefined;
  const month = st?.months.find((m) => m.month === job.site?.month);
  const site = st && month ? { stationLabel: stationLabel(st.station), month } : undefined;
  const r = runGolden(job, products, undefined, site, pkg.spaceTypes);
  expect(r.failures, `App's answer: ${r.top.map((t) => `${t.score}% ${t.system}`).join(' | ')}`).toEqual([]);
}

describe('golden test jobs (bundled catalogue)', () => {
  const label = (j: GoldenJob) => `${j.id} ${j.title}`;
  it.each(GOLDEN_JOBS.filter((j) => !j.knownIssue).map((j) => [label(j), j] as const))('%s', (_l, job) => check(job));
  // Known issues are expected to fail. If one starts passing, remove its knownIssue.
  const known = GOLDEN_JOBS.filter((j) => j.knownIssue);
  if (known.length) it.fails.each(known.map((j) => [`${label(j)} (known issue)`, j] as const))('%s', (_l, job) => check(job));
});
