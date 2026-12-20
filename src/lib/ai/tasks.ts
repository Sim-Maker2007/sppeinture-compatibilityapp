import {
  CATEGORY_LABEL,
  CHEMISTRY_INFO,
  CLIMATE_PRESETS,
  CONDITION_LABEL,
  FEATURE_INFO,
  MOISTURE_LABEL,
  SHEEN_LABEL,
  SUBSTRATE_INFO,
  SUN_LABEL,
  TRAFFIC_LABEL,
  existingLabel,
} from '../domain/catalog';
import { mergeCriteria } from '../domain/criteria';
import { sanitizeProductDraft, type ProductInput } from '../domain/product-schema';
import {
  CHEMISTRIES,
  FEATURES,
  RATING_KEYS,
  SHEENS,
  SUBSTRATES,
  type JobCriteria,
  type Product,
} from '../domain/types';
import type { Recommendation } from '../engine/recommend';
import { resolveRatings, systemCost, type SystemEvaluation } from '../engine/score';
import { bm25, expandTerms, tokenize } from '../search/text';
import { chat, parseJsonLoose } from './openrouter';

export type Lang = 'en' | 'fr';
const LANGUAGE: Record<Lang, string> = { en: 'English', fr: 'Canadian French (français québécois professionnel)' };

const list = <T extends string>(ids: readonly T[], label?: (id: T) => string) =>
  ids.map((id) => (label ? `${id} (${label(id)})` : id)).join(', ');

// ---------------------------------------------------------------------------
// 1. Free-text job description → structured criteria
// ---------------------------------------------------------------------------

export async function parseJob(description: string, current: JobCriteria, spaces: { id: string; nameEn: string }[] = []) {
  const spaceLine = spaces.length
    ? `\n- space: only for interior work in an occupied or sensitive building: ${spaces.map((s) => `${s.id} (${s.nameEn})`).join(', ')}\n- afterHours: true when the work is done evenings, weekends or while the space is closed`
    : '';
  const system = `You convert a painting contractor's job description into structured criteria for a paint compatibility engine.
Return ONLY a JSON object: {"criteria": {...}, "assumptions": ["..."]}.
Put in "criteria" only the fields the description supports (directly or by clear common sense, e.g. "siding" means exterior). Use these exact ids:
- location: exterior | interior
- substrate: ${list(SUBSTRATES, (s) => SUBSTRATE_INFO[s].label)}
- existingCoating: none | ${list(CHEMISTRIES, (c) => CHEMISTRY_INFO[c].label)} | factory_finish | unknown. Old "latex"/"acrylic" paint → acrylic_latex; old "oil"/"alkyd"/"huile" paint → alkyd; unsure → unknown.
- condition (only if existingCoating is not none): sound | glossy | chalking | peeling
- climate: {"presetId": one of ${list(CLIMATE_PRESETS.map((p) => p.id), (id) => CLIMATE_PRESETS.find((p) => p.id === id)!.label)}} chosen from the job's city/region. For interior jobs use "interior".
- sun: shade | partial | full (south or west facing with no shade = full)
- moisture: dry | occasional | frequent | immersion
- traffic: low | moderate | high
- darkColor: boolean
- applicationTempC: typical daytime temperature (°C) at the planned time and place of application (e.g. late October in Montréal ≈ 8)
- applicationMonth: 1–12 when the description says when the work is planned
- budgetMaxPerGallon: number in CAD, only if a budget per gallon is stated
- sheen: ${list(SHEENS)}${spaceLine}
The description may be in French or English. In "assumptions", list every inference that is not stated word for word, in the description's language, one short sentence each. Never invent a budget.`;

  const raw = await chat(
    [
      { role: 'system', content: system },
      { role: 'user', content: description },
    ],
    { json: true, maxTokens: 800 },
  );
  const parsed = parseJsonLoose(raw) as { criteria?: unknown; assumptions?: unknown };
  const { criteria, rejected } = mergeCriteria(current, parsed.criteria ?? {});
  if (criteria.space && criteria.space !== current.space && !spaces.some((s) => s.id === criteria.space)) {
    criteria.space = current.space;
    rejected.push('space');
  }
  const assumptions = Array.isArray(parsed.assumptions)
    ? parsed.assumptions.filter((a): a is string => typeof a === 'string').slice(0, 12)
    : [];
  return { criteria: { ...criteria, notes: description }, assumptions, rejected };
}

// ---------------------------------------------------------------------------
// 2. Explain a recommendation (the engine's numbers are the source of truth)
// ---------------------------------------------------------------------------

function systemName(s: SystemEvaluation) {
  return s.primer ? `${s.primer.brand} ${s.primer.name} → ${s.finish.brand} ${s.finish.name}` : `${s.finish.brand} ${s.finish.name}`;
}

function describeSystem(s: SystemEvaluation) {
  return {
    system: systemName(s),
    holdScore: `${s.score}%`,
    limitedBy: s.limitReason,
    finishPricePerGallon: s.finish.pricePerGallon,
    primerPricePerGallon: s.primer?.pricePerGallon ?? null,
    estimatedMaterialCostPerGallonOfFinish: systemCost(s),
    ...(s.space
      ? {
          occupiedSpace: {
            verdict: s.space.verdict,
            notes: s.space.notes,
            preferredCertificationsHeld: s.space.preferredCerts,
            reoccupancyHoursEstimate: s.space.reoccupancyHours,
          },
        }
      : {}),
    factors: s.factors.map((f) => ({
      factor: f.label,
      score: f.score,
      ...(f.required !== undefined ? { jobNeeds: f.required, productRating: f.actual } : {}),
      note: f.note,
    })),
  };
}

export function describeJob(c: JobCriteria) {
  return {
    location: c.location,
    substrate: SUBSTRATE_INFO[c.substrate].label,
    existingCoating: existingLabel(c.existingCoating),
    condition: c.existingCoating === 'none' ? null : CONDITION_LABEL[c.condition],
    climate: `${CLIMATE_PRESETS.find((p) => p.id === c.climate.presetId)?.label ?? 'Custom'}: ${c.climate.minTempC} to ${c.climate.maxTempC} °C, freeze-thaw: ${c.climate.freezeThaw ? 'yes' : 'no'}, humidity: ${c.climate.humidity}`,
    sun: c.location === 'exterior' ? SUN_LABEL[c.sun] : null,
    moisture: MOISTURE_LABEL[c.moisture],
    traffic: TRAFFIC_LABEL[c.traffic],
    darkColor: c.darkColor,
    applicationTempC: c.applicationTempC,
    applicationMonth: c.applicationMonth,
    color: c.color ? `${c.color.brand} ${c.color.number} ${c.color.name} (LRV ${c.color.lrv}, vinyl heat risk ${c.color.vinylRisk})` : null,
    budgetMaxPerGallon: c.budgetMaxPerGallon,
    sheen: c.sheen ? SHEEN_LABEL[c.sheen] : null,
    occupiedSpace: c.space ? { space: c.space, afterHours: c.afterHours } : null,
    notes: c.notes || null,
  };
}

export async function explainRecommendation(
  c: JobCriteria,
  rec: Recommendation,
  passages: { productName: string; text: string }[],
  lang: Lang,
): Promise<string> {
  const context = {
    job: describeJob(c),
    requirementsOn1to5Scale: rec.requirements,
    best: rec.best ? describeSystem(rec.best) : null,
    budgetPick: rec.budgetPick
      ? { ...describeSystem(rec.budgetPick.system), comparedToBest: rec.budgetPick.delta?.sentence ?? 'This is the best system.' }
      : null,
    valuePick: rec.valuePick ? { ...describeSystem(rec.valuePick.system), comparedToBest: rec.valuePick.delta?.sentence } : null,
    otherSystems: rec.systems.slice(1, 5).map((s) => ({ system: systemName(s), holdScore: `${s.score}%` })),
    warnings: rec.warnings,
    occupiedSpace: rec.space
      ? { space: rec.space.name, productsRemoved: rec.space.removed, removedFor: rec.space.reasons, afterHoursOnlyRemoved: rec.space.afterHoursOnly }
      : null,
    prepChecklist: rec.prep.map((p) => p.text),
  };
  const excerpts = passages.map((p, i) => `[${i + 1}] ${p.productName}\n${p.text}`).join('\n\n');

  const system = `You are the technical advisor of a professional painting company in Québec, Canada. A deterministic compatibility engine has scored coating systems for a job; you explain its result to an estimator or a painter.
Rules:
- The hold scores (%) come from the engine. Quote them exactly; never invent new percentages or change them.
- Use the datasheet excerpts when relevant and cite them as [Brand Product]. If a datasheet contradicts the engine (substrate not approved, temperature limits, recoat times), say so clearly.
- You may add practical field advice from general coatings knowledge, but don't present it as datasheet fact.
- Be concise and practical. Markdown, at most about 250 words, with the sections: **Recommendation**, **Why**, ${context.budgetPick || context.valuePick ? '**If budget matters**, ' : ''}**Watch out for**.
- Write in ${LANGUAGE[lang]}.`;

  return chat(
    [
      { role: 'system', content: system },
      {
        role: 'user',
        content: `Engine result (JSON):\n${JSON.stringify(context, null, 1)}\n\nDatasheet excerpts:\n${excerpts || '(none on file)'}`,
      },
    ],
    { maxTokens: 1200, temperature: 0.3 },
  );
}

// ---------------------------------------------------------------------------
// 3. Datasheet text → product draft
// ---------------------------------------------------------------------------

const MAX_DATASHEET_CHARS = 60_000;

export async function extractProduct(datasheetText: string) {
  const system = `You extract structured data from a paint or coating technical datasheet (TDS) for a contractor's product catalogue. The datasheet may be in English or French.
Return ONLY JSON: {"product": {...}, "evidence": {"<field>": "short quote or reason"}, "confidence": "high" | "medium" | "low", "warnings": ["..."]}
"product" fields (omit or null when the datasheet doesn't say; never guess):
- brand, name, productLine, code (product number / SKU)
- category: ${list(['finish', 'primer', 'primer_finish'] as const, (c) => CATEGORY_LABEL[c])}
- chemistry: ${list(CHEMISTRIES, (c) => CHEMISTRY_INFO[c].label)}
- interior, exterior: booleans
- sheens: array from ${list(SHEENS)}
- pricePerGallon: null unless a price is printed
- coverageSqftPerGal (1 m²/L ≈ 40.7 ft²/US gal), volumeSolidsPct, vocGL
- minAppTempC, maxAppTempC (convert °F to °C), recoatHours (at ~23 °C / 50% RH)
- features: array from ${list(FEATURES, (f) => FEATURE_INFO[f].description)}
- ratings: object with any of ${list(RATING_KEYS)}, each 1–5 relative to the market (3 = typical for its chemistry, 5 = best in class). Only include a rating when the datasheet gives evidence (e.g. "excellent UV resistance", warranty length, high volume solids, scrub cycles, elongation %, perm rating).
- approvedSubstrates: array from ${list(SUBSTRATES)}: only surfaces the datasheet explicitly lists as suitable.
- notes: 1–3 sentences with the key limitations or instructions (e.g. "Not for horizontal surfaces", "Do not apply over alkyd").
Put any doubt or missing critical information in "warnings".`;

  const raw = await chat(
    [
      { role: 'system', content: system },
      { role: 'user', content: datasheetText.slice(0, MAX_DATASHEET_CHARS) },
    ],
    { json: true, maxTokens: 2500, temperature: 0 },
  );
  const parsed = parseJsonLoose(raw) as {
    product?: unknown;
    evidence?: unknown;
    confidence?: unknown;
    warnings?: unknown;
  };
  const { input, rejected } = sanitizeProductDraft(parsed.product);
  const evidence: Record<string, string> = {};
  if (parsed.evidence && typeof parsed.evidence === 'object') {
    for (const [k, v] of Object.entries(parsed.evidence)) if (typeof v === 'string') evidence[k] = v.slice(0, 400);
  }
  const warnings = Array.isArray(parsed.warnings) ? parsed.warnings.filter((w): w is string => typeof w === 'string') : [];
  if (datasheetText.length > MAX_DATASHEET_CHARS) warnings.push('Datasheet was long: only the first part was read by the AI.');
  if (rejected.length) warnings.push(`Some extracted values were invalid and left blank: ${rejected.join(', ')}.`);
  const confidence = ['high', 'medium', 'low'].includes(parsed.confidence as string) ? (parsed.confidence as string) : 'low';
  return { draft: input satisfies ProductInput, evidence, confidence, warnings };
}

// ---------------------------------------------------------------------------
// 4. Questions about the catalogue and datasheets
// ---------------------------------------------------------------------------

export interface AskSource {
  n: number;
  kind: 'datasheet' | 'rule' | 'guide';
  title: string;
  productId?: string;
  text: string;
}

function catalogueLine(p: Product) {
  const r = resolveRatings(p);
  return [
    `${p.brand} ${p.name}`,
    CATEGORY_LABEL[p.category],
    CHEMISTRY_INFO[p.chemistry].short,
    [p.interior && 'int', p.exterior && 'ext'].filter(Boolean).join('/'),
    p.pricePerGallon !== null ? `$${p.pricePerGallon}/gal` : 'price ?',
    p.minAppTempC !== null ? `min ${p.minAppTempC}°C` : '',
    p.features.length ? `features: ${p.features.join(',')}` : '',
    `ratings flex${r.flexibility} uv${r.uv} moist${r.moisture} abr${r.abrasion} mildew${r.mildew} breath${r.breathability}`,
    p.isSample ? 'DEMO' : '',
  ]
    .filter(Boolean)
    .join(' | ');
}

export async function askQuestion(
  question: string,
  opts: {
    products: Product[];
    passages: { productId: string; productName: string; text: string }[];
    rules: { title: string; text: string }[];
    /** Reference guides: paint failures (symptoms, causes, repair), field tests, datasheet terms. */
    guides?: { title: string; text: string }[];
    lang: Lang | 'auto';
  },
): Promise<{ answer: string; sources: AskSource[] }> {
  const ruleHits = bm25(opts.rules, question, 4).map((h) => ({ kind: 'rule' as const, ...h.doc }));
  const guideHits = bm25(
    (opts.guides ?? []).map((g) => ({ ...g, text: `${g.title}\n${g.text}` })),
    expandTerms(tokenize(question)).join(' '),
    3,
  ).map((h) => ({ kind: 'guide' as const, ...h.doc }));
  const sources: AskSource[] = [
    ...opts.passages.map((d, i) => ({ n: i + 1, kind: 'datasheet' as const, title: d.productName, productId: d.productId, text: d.text })),
    ...[...guideHits, ...ruleHits].map((r, i) => ({ n: opts.passages.length + i + 1, kind: r.kind, title: r.title, text: r.text })),
  ];

  const system = `You answer questions from a painting company's estimators and painters about which products to use, using the company's own product catalogue, datasheet excerpts and compatibility rules.
- Base the answer on the catalogue excerpt (products relevant to the question) and the numbered sources (datasheets, reference guides (paint failures, field tests, datasheet terms), compatibility rules); cite them as [1], [2].
- When the sources don't settle it, say so, then give general industry guidance clearly marked as general guidance.
- Products marked DEMO are fictional samples: mention that if you recommend one.
- Be concise and practical, markdown.
- ${opts.lang === 'auto' ? 'Answer in the language of the question.' : `Answer in ${LANGUAGE[opts.lang]}.`}`;

  const catalogue = opts.products.map(catalogueLine).join('\n');
  const numbered = sources.map((s) => `[${s.n}] (${s.kind}) ${s.title}\n${s.text}`).join('\n\n');
  const answer = await chat(
    [
      { role: 'system', content: system },
      {
        role: 'user',
        content: `Product catalogue:\n${catalogue || '(empty)'}\n\nSources:\n${numbered || '(no matching datasheet passages)'}\n\nQuestion: ${question}`,
      },
    ],
    { maxTokens: 1500, temperature: 0.2 },
  );
  return { answer, sources };
}
