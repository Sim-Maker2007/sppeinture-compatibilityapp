import { SUBSTRATE_INFO } from '../domain/catalog';
import { MONTHS, type ClimateMonth } from '../domain/climate';
import type { JobCriteria } from '../domain/types';
import type { SystemEvaluation } from './score';

export interface PrepStep {
  text: string;
  kind: 'safety' | 'required' | 'tip';
}

/** Deterministic prep checklist for the job and the chosen system. */
/** Climate normals for the job's station and month, when known. */
export interface SiteClimate {
  stationLabel: string;
  month: ClimateMonth;
}

export function prepSteps(c: JobCriteria, best: SystemEvaluation | null, site?: SiteClimate): PrepStep[] {
  const steps: PrepStep[] = [];
  const exterior = c.location === 'exterior';
  const existing = c.existingCoating !== 'none';

  if (existing) {
    steps.push({
      kind: 'safety',
      text: 'Building from before 1980? Test the old paint for lead before scraping or sanding, and use lead-safe work practices if positive.',
    });
  }

  steps.push({
    kind: 'required',
    text: exterior
      ? 'Wash the surface (low pressure on wood), rinse, and let it dry 24–48 h.'
      : 'Clean off dirt and grease (TSP substitute), rinse, and let dry.',
  });

  if (c.climate.humidity === 'high' || (exterior && c.sun === 'shade') || c.moisture === 'frequent') {
    steps.push({ kind: 'required', text: 'Kill mildew first (bleach / mildewcide wash), then rinse. Painting over mildew lets it grow back through.' });
  }

  if (existing) {
    if (c.existingCoating === 'unknown') {
      steps.push({
        kind: 'required',
        text: "Identify the old paint: rub a spot with denatured alcohol. If it softens or transfers, it's latex; if not, treat it as oil/alkyd.",
      });
    }
    switch (c.condition) {
      case 'glossy':
        steps.push({ kind: 'required', text: 'Scuff-sand (180–220 grit) or liquid-degloss, then remove the dust.' });
        break;
      case 'chalking':
        steps.push({
          kind: 'required',
          text: 'Remove chalk, then rub with a dark cloth. If chalk still comes off, use a chalk-binding (or oil-based) primer.',
        });
        break;
      case 'peeling':
        steps.push({
          kind: 'required',
          text: 'Scrape to firm edges, feather-sand, and spot-prime bare areas. Find and fix the cause (moisture, wrong product) or it will peel again.',
        });
        break;
      default:
        break;
    }
  }

  if (!existing || c.condition === 'peeling') {
    for (const p of SUBSTRATE_INFO[c.substrate].prep) steps.push({ kind: 'required', text: p });
  }

  if (best) {
    if (best.manufacturerAdvice) {
      steps.push({ kind: 'required', text: `${best.finish.brand} datasheet (${best.finish.name}), priming this substrate: ${best.manufacturerAdvice}` });
    }
    if (best.primer) {
      const wait = best.primer.recoatHours ? `${best.primer.recoatHours} h` : 'the datasheet recoat time';
      steps.push({ kind: 'required', text: `Prime with ${best.primer.brand} ${best.primer.name}. Wait ${wait} before the finish.` });
    }
    if (best.finish.chemistry === 'oil_stain') {
      steps.push({ kind: 'required', text: `Apply ${best.finish.name} wet-on-wet and back-brush; wipe off what doesn't soak in (no surface film).` });
    } else {
      const between = best.finish.recoatHours ? `, ${best.finish.recoatHours} h between coats` : '';
      steps.push({ kind: 'required', text: `Apply 2 full coats of ${best.finish.brand} ${best.finish.name}${between}.` });
    }
  }

  if (exterior && site) steps.push(...siteSteps(site, best));

  if (exterior) {
    steps.push({
      kind: 'tip',
      text: 'Only paint when air and surface are above the product minimum and at least 3 °C above the dew point, with time to dry before the evening dew. Follow the shade: avoid surfaces in hot direct sun.',
    });
  }
  if (best?.primer && best.primer.brand.trim().toLowerCase() !== best.finish.brand.trim().toLowerCase()) {
    steps.push({ kind: 'tip', text: 'Primer and finish are from different brands: manufacturers usually require a same-brand system for warranty.' });
  }
  steps.push({ kind: 'tip', text: 'Do a test patch and a tape adhesion test on the hardest area before committing the whole job.' });
  return steps;
}

/** Month-specific advice from the station's climate normals. */
export function siteSteps(site: SiteClimate, best: SystemEvaluation | null): PrepStep[] {
  const m = site.month;
  const when = `In ${MONTHS[m.month - 1]} near ${site.stationLabel}`;
  const out: PrepStep[] = [];
  if (m.meanMaxC !== null && m.meanMinC !== null) {
    out.push({ kind: 'tip', text: `${when}: average high ${Math.round(m.meanMaxC)} °C, average low ${Math.round(m.meanMinC)} °C (1981–2010 normals).` });
  }
  if (m.dawnMarginC !== null && m.dawnMarginC <= 0.5) {
    out.push({
      kind: 'required',
      text: `${when}, morning dew is normal (the night low reaches the dew point). Start once surfaces are dry and stop 2–3 h before sunset so the film can set before dew forms.`,
    });
  }
  if (m.rh0600Pct !== null && m.rh0600Pct > 85) {
    const limit = best?.finish.siteLimits?.maxRhPct ?? best?.primer?.siteLimits?.maxRhPct;
    out.push({
      kind: 'tip',
      text: `Early-morning humidity averages ${Math.round(m.rh0600Pct)} %${limit ? ` (datasheet maximum ${limit} %)` : ' (most products: 85 % maximum)'}: paint from late morning.`,
    });
  }
  if (m.paintDaysLatex !== null && m.paintDaysLatex < 15) {
    const low = m.paintDaysLowTempLatex !== null ? `, about ${Math.round(m.paintDaysLowTempLatex)} with a low-temperature product` : '';
    out.push({
      kind: 'required',
      text: `Only about ${Math.round(m.paintDaysLatex)} days that month are warm enough for standard latex (10 °C)${low}. Choose a low-temperature product or plan for another month.`,
    });
  }
  if (m.meanMinC !== null && m.meanMinC < 0) {
    out.push({ kind: 'tip', text: 'Nights average below freezing: keep cans above 5 °C overnight and give the coating its full dry time before the evening drop.' });
  }
  return out;
}
