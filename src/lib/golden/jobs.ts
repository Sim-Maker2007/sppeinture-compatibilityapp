import type { Category, Chemistry, Feature, JobCriteria } from '../domain/types';
import type { FactorKey } from '../engine/score';

/**
 * GOLDEN TEST JOBS
 *
 * Real-world situations with the answer an experienced Québec painter would
 * accept. Every rule or catalogue change is checked against them (automated
 * test + the "Test jobs" page). Checks describe what makes an answer
 * acceptable, not one exact product, so they survive catalogue updates.
 *
 * Status: "proposed" = drafted from industry practice, waiting for SP Peinture's
 * review; "confirmed" = reviewed by the team.
 */

export interface Match {
  /** Any of these chemistries… */
  chemistry?: Chemistry[];
  /** …or any of these product features. */
  features?: Feature[];
  /** …or a product name matching this. */
  name?: RegExp;
  category?: Category[];
}

export interface GoldenChecks {
  /** The coat touching the surface (the primer, or the finish when there is no primer). */
  firstCoat?: Match;
  finish?: Match;
  /** None of the top N systems may have a first coat / finish like this. */
  notInTop?: { n: number; firstCoat?: Match; finish?: Match; why: string };
  bestScore?: { min?: number; max?: number };
  /** A factor of the best system must stay in range (e.g. application temperature). */
  factor?: { key: FactorKey; min?: number; max?: number };
  /** The prep checklist must mention each of these. */
  prepMentions?: RegExp[];
  /** No coat of the top N systems may have an odour score (0–5) above this. */
  maxOdourInTop?: { n: number; max: number };
}

export interface GoldenJob {
  id: string;
  title: string;
  situation: string;
  criteria: Partial<JobCriteria>;
  /** Station + month for month-specific advice. */
  site?: { stationId: string; month: number };
  expected: string;
  why: string;
  checks: GoldenChecks;
  status: 'proposed' | 'confirmed';
  /** The app gets this one wrong today, for this reason (the test expects it to fail until fixed). */
  knownIssue?: string;
}

const ROOF = /roof|uniflex|toiture/i;
const WALL_MISFIT = /ceiling|plafond|floor|plancher|dry.?fall|porch|patio/i;

const INTERIOR: Partial<JobCriteria> = {
  location: 'interior',
  climate: { presetId: 'interior', stationId: null, minTempC: 15, maxTempC: 28, freezeThaw: false, humidity: 'moderate' },
  sun: 'shade',
  applicationTempC: 20,
};

const ACRYLIC_FINISH: Chemistry[] = ['acrylic_latex', 'urethane_acrylic', 'dtm_acrylic', 'acrylic_stain', 'elastomeric'];

export const GOLDEN_JOBS: GoldenJob[] = [
  // ---------------------------------------------------------------- exterior wood
  {
    id: 'G01',
    title: 'New cedar siding, south face',
    situation: 'Bare new cedar clapboard, Montréal, full sun, light colour, painted in summer.',
    criteria: { substrate: 'wood_cedar', sun: 'full' },
    expected: 'Tannin-blocking primer (oil/alkyd or stain-blocking acrylic), then 2 coats of 100% acrylic. A penetrating or solid stain is also acceptable.',
    why: 'Cedar tannins bleed through waterborne coatings unless they are locked in by the first coat.',
    checks: {
      firstCoat: { chemistry: ['alkyd', 'oil_stain', 'shellac'], features: ['tannin_blocking'] },
      finish: { chemistry: [...ACRYLIC_FINISH, 'oil_stain'] },
      bestScore: { min: 85 },
    },
    status: 'proposed',
  },
  {
    id: 'G02',
    title: 'New pine trim, exterior',
    situation: 'New primed-or-bare pine trim boards, partial sun, Montréal.',
    criteria: { substrate: 'wood_softwood', sun: 'partial', traffic: 'moderate' },
    expected: '100% acrylic (or urethane-acrylic) finish, over an acrylic or alkyd wood primer if bare. No economy vinyl-acrylic.',
    why: 'Pine moves with the seasons; a flexible, UV-stable acrylic outlasts alkyds and economy latex outside.',
    checks: {
      finish: { chemistry: ['acrylic_latex', 'urethane_acrylic', 'waterborne_alkyd', 'acrylic_stain', 'dtm_acrylic'] },
      notInTop: { n: 5, finish: { chemistry: ['vinyl_acrylic'] }, why: 'economy latex outside' },
      bestScore: { min: 85 },
    },
    status: 'proposed',
  },
  {
    id: 'G03',
    title: 'Weathered grey siding',
    situation: 'Old bare siding gone grey from years of sun, being sanded and repainted.',
    criteria: { substrate: 'wood_weathered', sun: 'full' },
    expected: 'Sand to sound wood, then a penetrating oil/alkyd primer (or an oil stain), then acrylic.',
    why: 'Waterborne primers cannot bind loose grey fibres; oil-based primers penetrate and lock them down.',
    checks: {
      firstCoat: { chemistry: ['alkyd', 'waterborne_alkyd', 'oil_stain'] },
      notInTop: { n: 3, firstCoat: { name: /metal|m[eé]tal|shop primer|rust|rouille/i }, why: 'metal primer on wood' },
      prepMentions: [/sound wood|bright/i],
    },
    status: 'proposed',
  },
  {
    id: 'G04',
    title: 'New pressure-treated fence',
    situation: 'New pressure-treated fence boards, exterior.',
    criteria: { substrate: 'wood_pressure_treated', sun: 'partial' },
    expected: 'Let it dry first; then a solid or semi-transparent stain, or acrylic paint. No alkyd straight on PT.',
    why: 'Treated lumber is wet and oily when new; alkyds adhere poorly and anything traps moisture if applied too early.',
    checks: {
      finish: { chemistry: ['acrylic_stain', 'oil_stain', 'acrylic_latex', 'urethane_acrylic'] },
      notInTop: { n: 5, firstCoat: { chemistry: ['alkyd'], name: ROOF }, finish: { name: ROOF }, why: 'alkyd or roof product on a fence' },
      prepMentions: [/dry/i],
    },
    status: 'proposed',
  },
  {
    id: 'G05',
    title: 'Wood deck, high traffic',
    situation: 'Horizontal deck boards, full sun, heavy foot traffic.',
    criteria: { substrate: 'wood_deck', traffic: 'high', sun: 'full' },
    expected: 'Penetrating oil stain or a deck stain. Not house paint (film paint peels on decks).',
    why: 'Water sits on horizontal surfaces and traffic wears the film; penetrating stains can’t peel and are easy to maintain.',
    checks: {
      finish: { chemistry: ['oil_stain', 'acrylic_stain'] },
      notInTop: { n: 3, finish: { chemistry: ['acrylic_latex', 'vinyl_acrylic', 'alkyd'] }, why: 'film-forming house paint on a deck' },
    },
    status: 'proposed',
  },
  // ---------------------------------------------------------------- siding
  {
    id: 'G06',
    title: 'Vinyl siding, light colour',
    situation: 'Clean vinyl siding repainted the same light colour, full sun.',
    criteria: { substrate: 'vinyl_siding', darkColor: false },
    expected: '100% acrylic (vinyl-safe) applied directly or over a bonding primer. Never alkyd.',
    why: 'Vinyl expands a lot; rigid alkyds crack and don’t bond to it.',
    checks: {
      finish: { chemistry: ['acrylic_latex', 'urethane_acrylic', 'acrylic_stain', 'dtm_acrylic'] },
      notInTop: { n: 5, firstCoat: { chemistry: ['alkyd', 'waterborne_alkyd'], name: ROOF }, finish: { name: ROOF }, why: 'alkyd or roof product on vinyl' },
      bestScore: { min: 80 },
    },
    status: 'proposed',
  },
  {
    id: 'G07',
    title: 'Vinyl siding, very dark colour',
    situation: 'Vinyl siding going to Tricorn Black (LRV 3) on a south wall.',
    criteria: {
      substrate: 'vinyl_siding',
      color: { brand: 'Sherwin-Williams', number: 'SW 6258', name: 'Tricorn Black', hex: '#2F2F30', lrv: 3, peakWallTempC: 72, vinylRisk: 'high' },
    },
    expected: 'Only a vinyl-safe product, and only if this colour is in its vinyl-safe palette; otherwise choose a lighter colour.',
    why: 'Dark colours in sun push vinyl past ~65 °C, where it warps.',
    checks: {
      finish: { features: ['vinyl_safe'] },
      bestScore: { max: 92 },
      notInTop: { n: 5, firstCoat: { name: ROOF }, finish: { name: ROOF }, why: 'roof product on vinyl siding' },
    },
    status: 'proposed',
  },
  {
    id: 'G08',
    title: 'Chalky aluminum siding',
    situation: 'Old factory-finished aluminum siding, chalking, being repainted.',
    criteria: { substrate: 'aluminum', existingCoating: 'factory_finish', condition: 'chalking' },
    expected: 'Wash off the chalk; bonding or chalk-binding primer (or a DTM), then acrylic.',
    why: 'Paint over chalk peels; the factory finish is slick and needs a bonding or chalk-binding first coat.',
    checks: {
      firstCoat: { chemistry: ['bonding_acrylic', 'dtm_acrylic', 'alkyd', 'waterborne_alkyd', 'shellac'], features: ['bonding', 'chalk_binding'] },
      finish: { chemistry: ['acrylic_latex', 'urethane_acrylic', 'dtm_acrylic'] },
      prepMentions: [/chalk/i],
    },
    status: 'proposed',
  },
  {
    id: 'G09',
    title: 'Fibre cement siding (factory primed)',
    situation: 'New factory-primed fibre cement siding, full sun.',
    criteria: { substrate: 'fiber_cement' },
    expected: '2 coats of 100% acrylic. No alkyd.',
    why: 'Fibre cement is alkaline (saponifies alkyds); manufacturers specify 100% acrylic.',
    checks: {
      finish: { chemistry: ['acrylic_latex', 'urethane_acrylic', 'acrylic_stain', 'silicate', 'silicone'] },
      notInTop: { n: 5, firstCoat: { chemistry: ['alkyd'] }, why: 'alkyd on alkaline fibre cement' },
      bestScore: { min: 88 },
    },
    status: 'proposed',
  },
  {
    id: 'G10',
    title: 'Engineered wood siding (LP SmartSide type)',
    situation: 'New factory-primed engineered wood siding.',
    criteria: { substrate: 'engineered_wood' },
    expected: '100% acrylic topcoat; seal cut edges. No alkyd (most siding warranties exclude it).',
    why: 'Siding manufacturers’ warranties require acrylic latex.',
    checks: {
      finish: { chemistry: ['acrylic_latex', 'urethane_acrylic', 'acrylic_stain'] },
      notInTop: { n: 5, finish: { chemistry: ['alkyd'] }, why: 'alkyd finish on engineered siding' },
      prepMentions: [/cut edges/i],
    },
    status: 'proposed',
  },
  // ---------------------------------------------------------------- masonry
  {
    id: 'G11',
    title: 'Stucco, full sun',
    situation: 'Cured exterior stucco with hairline cracks, south face.',
    criteria: { substrate: 'stucco', sun: 'full' },
    expected: 'Masonry / alkali-resistant primer, then 100% acrylic or elastomeric (bridges hairline cracks).',
    why: 'Stucco is alkaline and cracks; acrylic and elastomeric systems handle both.',
    checks: {
      finish: { chemistry: ['acrylic_latex', 'elastomeric', 'silicone', 'silicate', 'urethane_acrylic'] },
      notInTop: { n: 5, firstCoat: { chemistry: ['alkyd'] }, why: 'alkyd on alkaline stucco' },
      bestScore: { min: 85 },
    },
    status: 'proposed',
  },
  {
    id: 'G12',
    title: 'Brick, freeze-thaw',
    situation: 'Exterior brick wall, Montréal, being painted for the first time.',
    criteria: { substrate: 'brick', sun: 'partial' },
    expected: 'A breathable system (mineral silicate, silicone, or breathable acrylic masonry). Not elastomeric.',
    why: 'Low-permeability coatings trap moisture; with freeze-thaw that spalls the brick.',
    checks: {
      notInTop: { n: 3, finish: { chemistry: ['elastomeric', 'alkyd', 'epoxy_2k'] }, why: 'non-breathable film on brick' },
    },
    status: 'proposed',
  },
  {
    id: 'G13',
    title: 'New concrete foundation (< 28 days)',
    situation: 'Fresh concrete / parging, about two weeks old.',
    criteria: { substrate: 'concrete_new', sun: 'partial' },
    expected: 'Wait 28 days or check pH; use an alkali-resistant masonry primer (or mineral silicate). Never alkyd.',
    why: 'Fresh concrete is very alkaline and destroys alkyd films (saponification).',
    checks: {
      firstCoat: { chemistry: ['silicate', 'elastomeric', 'epoxy_2k'], features: ['alkali_resistant'] },
      notInTop: { n: 5, firstCoat: { chemistry: ['alkyd', 'waterborne_alkyd'] }, why: 'alkyd on fresh concrete' },
      prepMentions: [/28 days|pH/i],
    },
    status: 'proposed',
  },
  // ---------------------------------------------------------------- metal
  {
    id: 'G14',
    title: 'New galvanized railing',
    situation: 'New galvanized steel railing, exterior.',
    criteria: { substrate: 'galvanized', sun: 'partial', traffic: 'moderate' },
    expected: 'DTM acrylic or a bonding/galvanized primer, then acrylic. Never alkyd.',
    why: 'Alkyds saponify on zinc and peel off in sheets: the classic galvanized failure.',
    checks: {
      firstCoat: { chemistry: ['dtm_acrylic', 'bonding_acrylic', 'epoxy_2k', 'acrylic_latex'], features: ['bonding'] },
      notInTop: { n: 5, firstCoat: { chemistry: ['alkyd', 'waterborne_alkyd'] }, why: 'alkyd on zinc' },
      prepMentions: [/degrease|solvent|detergent/i],
    },
    status: 'proposed',
  },
  {
    id: 'G15',
    title: 'Rusty steel railing',
    situation: 'Old steel railing with surface rust, exterior.',
    criteria: { substrate: 'steel', sun: 'partial', traffic: 'moderate' },
    expected: 'Remove loose rust; rust-inhibitive primer (alkyd, DTM or epoxy), then topcoat.',
    why: 'Waterborne paint straight on bare steel flash-rusts.',
    checks: {
      firstCoat: { chemistry: ['alkyd', 'dtm_acrylic', 'epoxy_2k'], features: ['rust_inhibitive'] },
      prepMentions: [/rust/i],
    },
    status: 'proposed',
  },
  // ---------------------------------------------------------------- exterior repaints
  {
    id: 'G16',
    title: 'Glossy old oil paint on trim, going to latex',
    situation: 'Exterior wood trim with old glossy oil (alkyd) paint, repainted with latex.',
    criteria: { substrate: 'wood_softwood', existingCoating: 'alkyd', condition: 'glossy', traffic: 'moderate' },
    expected: 'Scuff-sand / degloss, bonding primer (or oil primer), then acrylic.',
    why: 'Latex straight over glossy oil can peel off in sheets.',
    checks: {
      firstCoat: { chemistry: ['bonding_acrylic', 'shellac', 'alkyd', 'waterborne_alkyd'], features: ['bonding'] },
      prepMentions: [/scuff|degloss/i, /lead/i],
    },
    status: 'proposed',
  },
  {
    id: 'G17',
    title: 'Peeling latex on cedar',
    situation: 'Cedar siding, old latex peeling on the south side.',
    criteria: { substrate: 'wood_cedar', existingCoating: 'acrylic_latex', condition: 'peeling' },
    expected: 'Scrape to firm edges, spot-prime bare cedar with a tannin-blocking primer, then acrylic. Expect a shorter life unless stripped.',
    why: 'The new system can only hold as well as the old paint left underneath.',
    checks: { bestScore: { max: 80 }, prepMentions: [/scrape/i, /lead/i] },
    status: 'proposed',
  },
  {
    id: 'G18',
    title: 'Unknown old paint on clapboard',
    situation: 'Repaint over paint of unknown type, sound and dull.',
    criteria: { substrate: 'wood_softwood', existingCoating: 'unknown', condition: 'sound' },
    expected: 'Identify it first (alcohol test); a bonding primer is the safe default.',
    why: 'Latex over unidentified oil paint is a common cause of peeling.',
    checks: {
      firstCoat: { chemistry: ['bonding_acrylic', 'shellac', 'alkyd', 'waterborne_alkyd', 'acrylic_latex'], features: ['bonding'] },
      prepMentions: [/alcohol/i],
    },
    status: 'proposed',
  },
  {
    id: 'G19',
    title: 'Old oil stain on cedar, switching to solid colour',
    situation: 'Cedar siding with weathered semi-transparent oil stain, going to a solid acrylic colour.',
    criteria: { substrate: 'wood_cedar', existingCoating: 'oil_stain', condition: 'sound' },
    expected: 'Oil/alkyd primer over the old stain (or keep using an oil stain). Not latex straight over it.',
    why: 'Oil stain residue repels waterborne coatings.',
    checks: {
      notInTop: { n: 3, firstCoat: { chemistry: ['acrylic_latex', 'vinyl_acrylic', 'acrylic_stain'] }, why: 'waterborne first coat over oil stain' },
    },
    status: 'proposed',
  },
  // ---------------------------------------------------------------- cold weather
  {
    id: 'G20',
    title: 'Exterior painting at 5 °C (late October)',
    situation: 'Fibre cement siding, application day around 5 °C.',
    criteria: { substrate: 'fiber_cement', applicationTempC: 5 },
    expected: 'A low-temperature product (rated to 2–4 °C). Standard 10 °C latex must not be the answer.',
    why: 'Below its minimum temperature latex does not coalesce: cracking and poor adhesion.',
    checks: { factor: { key: 'application', min: 70 } },
    status: 'proposed',
  },
  {
    id: 'G21',
    title: 'November job in Québec City',
    situation: 'Wood siding, Québec City, planned for November (about 3 °C in the day).',
    criteria: { substrate: 'wood_softwood', applicationTempC: 3 },
    site: { stationId: '7016294', month: 11 },
    expected: 'Warn that very few days are warm enough for latex; suggest a low-temperature product or another month.',
    why: 'November normals in Québec City give only a handful of latex painting days.',
    checks: { prepMentions: [/low-temperature product|another month/i] },
    status: 'proposed',
  },
  // ---------------------------------------------------------------- interior
  {
    id: 'G22',
    title: 'New drywall, bedroom',
    situation: 'New drywall, interior walls, low traffic.',
    criteria: { ...INTERIOR, substrate: 'drywall', traffic: 'low' },
    expected: 'Drywall (PVA) or acrylic primer, then interior latex; or a self-priming paint.',
    why: 'Priming evens out porosity so joints don’t flash.',
    checks: {
      finish: { chemistry: ['acrylic_latex', 'vinyl_acrylic', 'urethane_acrylic', 'waterborne_alkyd'] },
      bestScore: { min: 85 },
      notInTop: { n: 3, finish: { name: WALL_MISFIT }, why: 'ceiling or floor paint on walls' },
      prepMentions: [/prime|primer/i],
    },
    status: 'proposed',
  },
  {
    id: 'G23',
    title: 'Bathroom walls and ceiling',
    situation: 'Interior bathroom, frequent humidity from showers.',
    criteria: { ...INTERIOR, substrate: 'drywall', moisture: 'frequent', climate: { ...INTERIOR.climate!, humidity: 'high' } },
    expected: 'A mildew-resistant bathroom paint (satin or semi-gloss).',
    why: 'Steam and condensation make mildew grow on ordinary paint.',
    checks: { finish: { features: ['mildew_resistant'] }, prepMentions: [/mildew/i] },
    status: 'proposed',
  },
  {
    id: 'G24',
    title: 'Melamine kitchen cabinets',
    situation: 'Laminate / melamine cabinet doors, heavy use.',
    criteria: { ...INTERIOR, substrate: 'laminate', traffic: 'high' },
    expected: 'Degrease and scuff; bonding primer (or shellac); hard enamel (urethane-acrylic, waterborne alkyd or 2K).',
    why: 'Nothing bonds to melamine without an adhesion primer; cabinets need a hard, block-resistant film.',
    checks: {
      firstCoat: { chemistry: ['bonding_acrylic', 'shellac', 'epoxy_2k'], features: ['bonding'] },
      finish: { chemistry: ['urethane_acrylic', 'waterborne_alkyd', 'alkyd', 'polyurethane_2k', 'epoxy_2k', 'acrylic_latex', 'dtm_acrylic'] },
      notInTop: { n: 3, finish: { name: /clear|polycrylic|varnish|vernis|primer|appr[eê]t/i }, why: 'clear coat or primer used as the paint' },
      prepMentions: [/bonding primer/i],
    },
    status: 'proposed',
  },
  {
    id: 'G25',
    title: 'Interior doors and trim over old oil',
    situation: 'Interior trim and doors with old glossy oil paint, high traffic.',
    criteria: { ...INTERIOR, substrate: 'wood_softwood', existingCoating: 'alkyd', condition: 'glossy', traffic: 'high' },
    expected: 'Scuff-sand, bonding primer (or oil primer), then urethane-acrylic or waterborne alkyd enamel.',
    why: 'Latex over glossy oil peels; doors and trim need a hard enamel.',
    checks: {
      firstCoat: { chemistry: ['bonding_acrylic', 'shellac', 'alkyd', 'waterborne_alkyd'], features: ['bonding'] },
      notInTop: { n: 3, finish: { name: /clear|polycrylic|varnish|vernis|spar|primer|appr[eê]t|ceiling/i }, why: 'clear coat, primer or ceiling paint on trim' },
      prepMentions: [/scuff|degloss/i],
    },
    status: 'proposed',
  },
  {
    id: 'G26',
    title: 'Basement concrete walls',
    situation: 'Interior basement block / concrete walls, some dampness.',
    criteria: { ...INTERIOR, substrate: 'concrete_cured', moisture: 'frequent' },
    expected: 'Fix the moisture source; masonry (alkali-resistant) primer or block filler, then acrylic or a masonry coating. No alkyd.',
    why: 'Residual alkalinity and moisture break down alkyd films.',
    checks: {
      notInTop: { n: 3, firstCoat: { chemistry: ['alkyd', 'waterborne_alkyd'] }, finish: { name: WALL_MISFIT }, why: 'alkyd on damp masonry, or floor/ceiling paint on walls' },
      prepMentions: [/moisture/i],
    },
    status: 'proposed',
  },
  {
    id: 'G27',
    title: 'Garage floor',
    situation: 'Interior garage concrete floor, cars (hot tires).',
    criteria: { ...INTERIOR, substrate: 'concrete_floor', traffic: 'high' },
    expected: '2-component epoxy (optionally a urethane topcoat). Not 1-part latex floor paint.',
    why: '1-part latex wears fast and lifts under hot tires.',
    checks: {
      finish: { chemistry: ['epoxy_2k', 'polyurethane_2k', 'urethane_acrylic'] },
      notInTop: { n: 3, finish: { chemistry: ['acrylic_latex', 'vinyl_acrylic'] }, why: '1-part latex on a garage floor' },
      prepMentions: [/grind|etch/i],
    },
    status: 'proposed',
  },
  {
    id: 'G28',
    title: 'Plaster walls, old latex, sound',
    situation: 'Interior plaster walls in an older house, previously painted with latex, sound.',
    criteria: { ...INTERIOR, substrate: 'plaster', existingCoating: 'acrylic_latex', condition: 'sound' },
    expected: 'Clean and patch; interior acrylic directly (no special primer needed).',
    why: 'Latex over sound latex is the easy case.',
    checks: {
      finish: { chemistry: ['acrylic_latex', 'vinyl_acrylic', 'urethane_acrylic', 'waterborne_alkyd'] },
      bestScore: { min: 85 },
      notInTop: { n: 3, finish: { name: WALL_MISFIT }, why: 'ceiling or floor paint on walls' },
    },
    status: 'proposed',
  },
  {
    id: 'G29',
    title: 'Interior steel beams (shop)',
    situation: 'Bare steel beams in a heated shop, light rust.',
    criteria: { ...INTERIOR, substrate: 'steel', traffic: 'moderate' },
    expected: 'Rust-inhibitive primer (alkyd, DTM or epoxy) and an industrial enamel / DTM.',
    why: 'Bare steel needs corrosion inhibitors in the first coat.',
    checks: {
      firstCoat: { chemistry: ['alkyd', 'dtm_acrylic', 'epoxy_2k'], features: ['rust_inhibitive'] },
      notInTop: { n: 1, finish: { name: /ceiling paint|plafond/i }, why: 'ceiling paint as the finish on steel' },
      prepMentions: [/rust/i],
    },
    status: 'proposed',
  },
  // ---------------------------------------------------------------- occupied spaces & solvents
  {
    id: 'G30',
    title: 'Daycare walls, open during the day',
    situation: 'Interior drywall in a daycare (CPE), old latex in good shape, painted while the children are there.',
    criteria: { ...INTERIOR, substrate: 'drywall', existingCoating: 'acrylic_latex', condition: 'sound', space: 'daycare', afterHours: false },
    expected: 'Very-low-odour, zero/low-VOC waterborne acrylic (GREENGUARD Gold or similar). Nothing solvent-borne, no 2-part coatings.',
    why: 'Children are the most sensitive occupants; odour and VOC must stay minimal while the space is in use.',
    checks: {
      notInTop: {
        n: 3,
        firstCoat: { chemistry: ['alkyd', 'epoxy_2k', 'polyurethane_2k'] },
        finish: { chemistry: ['alkyd', 'epoxy_2k', 'polyurethane_2k'] },
        why: 'solvent-borne or 2-part coating in an occupied daycare',
      },
      maxOdourInTop: { n: 3, max: 1 },
      prepMentions: [/ventilat/i],
    },
    status: 'proposed',
  },
  {
    id: 'G31',
    title: 'Steel railing painted with latex, going to industrial enamel',
    situation: 'Exterior steel railing previously painted with latex (sound), customer wants a hard industrial enamel.',
    criteria: { substrate: 'steel', existingCoating: 'acrylic_latex', condition: 'sound', sun: 'partial', traffic: 'moderate' },
    expected: 'Waterborne DTM / acrylic or urethane-alkyd enamel that is safe over latex, or a barrier primer first. Not a xylene/ketone-based enamel or epoxy straight over the latex.',
    why: 'Strong solvents (xylene, ketones) soften and lift old latex: wrinkling and peeling.',
    checks: {
      notInTop: { n: 3, firstCoat: { features: ['strong_solvents'] }, why: 'strong-solvent coating straight over old latex' },
    },
    status: 'proposed',
  },
];
