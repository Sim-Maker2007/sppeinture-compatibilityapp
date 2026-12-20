import { CHEMISTRY_INFO, FEATURE_INFO } from '../domain/catalog';
import { DEFAULT_CRITERIA } from '../domain/criteria';
import type { JobCriteria, Product, SpaceType } from '../domain/types';
import type { SiteClimate } from '../engine/prep';
import { recommend } from '../engine/recommend';
import { DEFAULT_RULES, type RuleSet, type SystemEvaluation } from '../engine/score';
import type { GoldenJob, Match } from './jobs';

export interface GoldenResult {
  id: string;
  title: string;
  status: GoldenJob['status'];
  knownIssue: string | null;
  pass: boolean;
  failures: string[];
  /** The app's answer: the top systems with their hold score. */
  top: { score: number; system: string }[];
}

export function systemLabel(s: SystemEvaluation): string {
  const name = (p: Product) => `${p.brand} ${p.name}`;
  return s.primer ? `${name(s.primer)} → ${name(s.finish)}` : name(s.finish);
}

export function matches(p: Product, m: Match): boolean {
  if (m.category && !m.category.includes(p.category)) return false;
  const byChem = m.chemistry?.includes(p.chemistry) ?? false;
  const byFeature = m.features?.some((f) => p.features.includes(f)) ?? false;
  const byName = m.name?.test(`${p.brand} ${p.name} ${p.productLine ?? ''}`) ?? false;
  return (!m.chemistry && !m.features && !m.name) || byChem || byFeature || byName;
}

export function describeMatch(m: Match): string {
  const parts = [
    ...(m.chemistry ?? []).map((c) => CHEMISTRY_INFO[c].short),
    ...(m.features ?? []).map((f) => FEATURE_INFO[f].label.toLowerCase()),
    ...(m.name ? [`a name like ${m.name.source}`] : []),
  ];
  return parts.join(' / ');
}

const describeProduct = (p: Product) => `${p.brand} ${p.name} (${CHEMISTRY_INFO[p.chemistry].short})`;

export function jobCriteria(job: GoldenJob): JobCriteria {
  return { ...structuredClone(DEFAULT_CRITERIA), ...job.criteria };
}

export function runGolden(
  job: GoldenJob,
  products: Product[],
  rules: RuleSet = DEFAULT_RULES,
  site?: SiteClimate,
  spaces: SpaceType[] = [],
): GoldenResult {
  const space = spaces.find((s) => s.id === job.criteria.space);
  const rec = recommend(jobCriteria(job), products, rules, { limit: 10, site, space });
  const best = rec.best;
  const failures: string[] = [];
  const c = job.checks;

  if (!best) {
    failures.push('No system recommended.');
  } else {
    const first = best.primer ?? best.finish;
    if (c.firstCoat && !matches(first, c.firstCoat)) {
      failures.push(`First coat is ${describeProduct(first)}; expected ${describeMatch(c.firstCoat)}.`);
    }
    if (c.finish && !matches(best.finish, c.finish)) {
      failures.push(`Finish is ${describeProduct(best.finish)}; expected ${describeMatch(c.finish)}.`);
    }
    if (c.bestScore?.min !== undefined && best.score < c.bestScore.min) failures.push(`Best hold score ${best.score}% is below ${c.bestScore.min}%.`);
    if (c.bestScore?.max !== undefined && best.score > c.bestScore.max) failures.push(`Best hold score ${best.score}% is above ${c.bestScore.max}%.`);
    if (c.factor) {
      const f = best.factors.find((x) => x.key === c.factor!.key);
      if (!f) failures.push(`The best system has no "${c.factor.key}" factor.`);
      else {
        if (c.factor.min !== undefined && f.score < c.factor.min) failures.push(`${f.label} is ${f.score}, below ${c.factor.min}.`);
        if (c.factor.max !== undefined && f.score > c.factor.max) failures.push(`${f.label} is ${f.score}, above ${c.factor.max}.`);
      }
    }
  }
  if (c.notInTop) {
    const { n, firstCoat, finish, why } = c.notInTop;
    rec.systems.slice(0, n).forEach((s, i) => {
      const first = s.primer ?? s.finish;
      if ((firstCoat && matches(first, firstCoat)) || (finish && matches(s.finish, finish))) {
        failures.push(`#${i + 1} ${systemLabel(s)}: ${why}.`);
      }
    });
  }
  if (c.maxOdourInTop) {
    const { n, max } = c.maxOdourInTop;
    rec.systems.slice(0, n).forEach((s, i) => {
      for (const p of s.primer ? [s.primer, s.finish] : [s.finish]) {
        if (p.odour && p.odour.score > max) failures.push(`#${i + 1} ${systemLabel(s)}: ${p.name} odour ${p.odour.score}/5 is above ${max}.`);
      }
    });
  }
  const prep = rec.prep.map((p) => p.text).join('\n');
  for (const re of c.prepMentions ?? []) {
    if (!re.test(prep)) failures.push(`Prep checklist doesn't mention ${re.source.replace(/\\/g, '')}.`);
  }

  return {
    id: job.id,
    title: job.title,
    status: job.status,
    knownIssue: job.knownIssue ?? null,
    pass: failures.length === 0,
    failures,
    top: rec.systems.slice(0, 3).map((s) => ({ score: s.score, system: systemLabel(s) })),
  };
}

export interface GoldenReport extends GoldenResult {
  situation: string;
  expected: string;
  why: string;
}

/** Run every golden job; `siteFor` supplies station normals for jobs that name a station + month. */
export async function runAllGolden(
  jobs: GoldenJob[],
  products: Product[],
  rules: RuleSet,
  siteFor: (stationId: string, month: number) => Promise<SiteClimate | undefined>,
  spaces: SpaceType[] = [],
): Promise<GoldenReport[]> {
  const out: GoldenReport[] = [];
  for (const job of jobs) {
    const site = job.site ? await siteFor(job.site.stationId, job.site.month) : undefined;
    out.push({ ...runGolden(job, products, rules, site, spaces), situation: job.situation, expected: job.expected, why: job.why });
  }
  return out;
}
