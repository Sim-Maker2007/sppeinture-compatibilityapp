# Paint Compatibility Advisor

Internal tool that answers **"what should I use?"** for a painting job: which primer + finish system to
use on which substrate, over which existing paint, in which climate and conditions, with a
**hold score (%)** you can trace back to its causes.

> *Cedar siding, full sun, Montréal. Best system: tannin-blocking acrylic primer → premium 100 % acrylic, **97 %**.*
> *Best at or under $50/gal: contractor acrylic, holds **7 pts less** (90 % vs 97 %), mainly due to
> **sun exposure (UV resistance)**, and costs $35/gal less.*

## Why the % comes from an engine, not from the AI

An AI model asked "how well will this paint hold?" will produce a confident number that it has
no way of backing up. On real jobs that means callbacks and warranty claims. So the app is split:

| Layer | What it does | Where |
|---|---|---|
| **Knowledge base** | Products (from datasheets) + compatibility rules (coating × substrate, new coat × old coat) | Products & Rules pages, SQLite |
| **Scoring engine** | Deterministic, explainable hold score per system, budget comparisons, prep checklist | `src/lib/engine/` (unit-tested) |
| **AI (OpenRouter)** | Reads datasheet PDFs into product records, turns a job description (FR/EN) into form fields, explains results, answers questions from your datasheets with sources | `src/lib/ai/` |

The AI never changes a score. If the numbers are wrong, fix the rule or the product rating, and every future recommendation improves.

## Pages

- **Advisor**: describe the job (or fill the form). You get the best system, the best one under your budget, the best value, the reason for each score gap, a prep checklist, the full ranking and an AI explanation in English or French.
- **Products & datasheets**: upload a TDS PDF (or paste a link). The AI pre-fills the product form and shows where each value came from, then you review and save. The text is indexed for search.
- **Compatibility rules**: the heat-map matrices the engine uses. Click a cell to change a score or add a note from your own field experience.
- **Ask**: free questions ("which of our primers block tannins?") answered from your catalogue, datasheet passages and rules, with sources.

### Loading your catalogue from a spreadsheet

**Products → Import CSV** takes a spreadsheet with one row per product (format and a ready-to-paste
message for whoever builds the file: [`docs/product-import-format.md`](docs/product-import-format.md)).
It accepts English or French headers and free-text values, shows a preview of every conversion, and updates
existing products (same brand + code, or brand + name) instead of duplicating them. Re-importing a file with
just `brand, code, price_per_gallon` updates your prices. **Export CSV** gives the whole catalogue back in
the same format.

After the import, **Download datasheets** fetches each product's `datasheet_url` (PDF or web page) and
indexes the text for the Ask page and the AI explanations. You can also let the AI fill fields that are
still empty from the datasheet: it never overwrites a value from your file.

### The bundled manufacturer catalogue

`seed/paint_compat_db.zip` (v2) is a datasheet extraction for **MF Paints, Sherwin-Williams and Benjamin Moore**
(727 technical data sheets, extracted 2026-12-18, extended 2026-12-19). On first start with an empty database it
is loaded automatically:

- **583 products active in the advisor**, with the manufacturers' own primer → finish systems per substrate,
  "do not use on" exclusions, maximum application temperatures (278 products), datasheet application limits
  (max humidity, dew-point margin, masonry cure time…), published test results, and the full datasheet text
  indexed for search. Products that aren't paint systems (hardeners, cleaners, line-marking paint, roof
  coatings), discontinued ones, and ones missing their chemistry or interior/exterior use are imported
  **inactive**, with the reason in their notes.
- **7,306 colours** (SW, BM, MF) with LRV and estimated surface temperature in sun: picking the colour on the
  Advisor sets the heat / vinyl-warping risk instead of a "dark colour" checkbox.
- **354 Environment Canada climate stations** (1981–2010 normals; QC, ON, Atlantic, MB): pick a town (or "use my
  location") and the painting month. The month fills the expected temperature and adds advice on morning dew,
  humidity and how many days are warm enough for latex. Stations that don't measure humidity borrow it from
  the nearest one that does (within 150 km), and say so.
- **A paint-failure guide** (32 defects, EN/FR: blistering, saponification, tannin bleed…) used as a source on
  the Ask page.

What the import uses, and what it doesn't:

- **Used: facts from the datasheets.** Specs, sheens, recommended and excluded surfaces, manufacturer systems,
  limits, MPI numbers, test results and datasheet text. Surfaces mentioned in the sheets were detected
  automatically, so lists can be partial: a surface that isn't listed is treated as neutral, not as a negative.
- **Ratings (1–5): measured where possible, otherwise estimated.** Published tests set them for 129 products
  (elongation → flexibility, perm rating → breathability, scrub / Taber → wear, humidity / salt-spray hours →
  moisture), kept within one level of the chemistry's typical value so a mis-read number can't swing a result.
  Otherwise they start from the chemistry's typical value adjusted by market tier (premium +0.5 UV/wear,
  contractor −0.5 UV, builder −1 UV). The source of each rating is shown on the product page and in
  "Why this score?".
- **Not imported:** the package's own rule tables (its "EPI" scores: the app keeps one editable set of
  compatibility rules), and its regulation, corrosion (ISO), wood-species, chemical-resistance and SDS tables
  (useful later; see Ideas).
- **Not in the package: prices.** Add them with a CSV of `brand, code, price_per_gallon` (Import CSV) to enable
  the budget comparisons.

To refresh the catalogue later (new datasheets, new products), upload a newer `paint_compat_db.zip` on
**Products → Import CSV → Import a datasheet data package**. Datasheet facts are updated; your prices,
ratings, notes, active/inactive choices, category, chemistry and use are kept.

Without the package (`SEED_DATA_PACKAGE=false`), the app starts with fictional "Sample Co." demo products instead.

## Quick start

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run dev
```

Open http://localhost:3000. The SQLite database (`data/app.db`) is created, migrated and seeded automatically.

To turn on the AI features, put an [OpenRouter key](https://openrouter.ai/keys) in `.env`:

```
OPENROUTER_API_KEY=sk-or-...
OPENROUTER_MODEL=anthropic/claude-sonnet-5.5   # any model slug from openrouter.ai/models
```

Without a key, everything except the AI buttons works.

## How the hold score works

For each finish in the catalogue the engine tries every primer (and no primer), keeps the best combination, and scores it on:

- **Gating factors**: adhesion of the first coat (to the substrate or the old paint, including glossy/chalking/peeling penalties and product features like *tannin blocking* or *bonding*), primer ↔ finish compatibility, application temperature vs the datasheet minimum, and heat build-up on vinyl. If one of these is weak, the whole score is capped near it, because a system is only as strong as its weakest link.
- **Performance factors**: what the job needs (1–5, derived from substrate movement, the climate's temperature swing, sun, moisture, traffic, humidity) vs the product's 1–5 ratings (flexibility, UV, moisture, abrasion, mildew, breathability). Each level short costs about 22 points on that factor, and factors weigh more when the job demands more.

Budget comparisons attribute the score gap to the factors that cause it, which gives sentences like *"mainly due to sun exposure"*. All weights and thresholds are at the top of `src/lib/engine/score.ts`.

**What the score is not:** a lab adhesion test (ASTM D3359 / D4541) or a manufacturer warranty. It is a consistent, tunable estimate built from your rules and the datasheets.

## Deploying

The app is a standard Next.js server with a SQLite file, so a small VPS, Railway, Fly.io or a computer at the office all work.

```bash
docker compose up -d --build
```

- **Set `APP_PASSWORD`** before exposing it to the internet (the browser asks for it; any username works).
- Data (database + uploaded PDFs) lives in the `paint-data` volume / `data/` folder. **Back it up.**
- For serverless hosts (Vercel), use a hosted libSQL database (`DATABASE_URL=libsql://…` + `DATABASE_AUTH_TOKEN`, e.g. Turso) and note that uploaded PDFs need persistent storage.

**Privacy:** when AI is on, job descriptions, datasheet text and questions are sent to OpenRouter and the model provider it routes to.

## Development

```bash
npm test
```

```bash
npm run typecheck
```

After changing `src/lib/db/schema.ts`, create a migration with `npm run db:generate` (migrations run automatically on start).

```
src/lib/domain/   vocabulary, catalogue (substrates, chemistries, climates), default rules, demo products
src/lib/engine/   scoring + ranking + prep checklist (pure functions, tested)
src/lib/db/       Drizzle schema, queries, seeding
src/lib/ai/       OpenRouter client and the four AI tasks
src/lib/search/   chunking, FR/EN term expansion (datasheet search runs on SQLite FTS5)
src/lib/import/   CSV import/export, English/French value normalisation, data-package import
seed/             bundled manufacturer catalogue (paint_compat_db.zip), loaded on first start
src/app/          pages and API routes
```

## Test jobs (golden jobs)

`src/lib/golden/jobs.ts` holds 29 real situations (cedar, vinyl in a dark colour, galvanized railings, decks,
fresh concrete, melamine cabinets, November in Québec City…) with the answer an experienced painter would
accept, written as checks rather than exact products ("first coat blocks tannins", "never alkyd on zinc").

- `npm test` runs them against the bundled catalogue. A rule or data change that breaks one fails the build.
  Jobs flagged `knownIssue` are expected to fail until fixed; if one starts passing, the test asks you to
  remove the flag.
- The **Test jobs** page runs them live against your current catalogue and rules (so the effect of editing a
  rule or importing products is visible at once) and exports a review sheet (CSV).
- Expected answers marked `proposed` are drafts waiting for the team's review; mark them `confirmed` once
  checked, and add the situations you see most often or that went wrong on past jobs.

## Ideas for next steps

- **Surface type input** (walls / ceiling / trim & doors / cabinets / floor): equally scored products are
  currently ordered by name, so a floor or ceiling paint can come up for walls (known issue in test job G26).

- **Canadian VOC check**: the package has the federal limits (SOR/2009-264); Sherwin-Williams sheets are US
  versions. Needs a reviewed mapping from products to regulation categories before it can warn reliably.
- **Wood species** (paintability class, shrinkage) and **corrosivity / ISO 12944** tables for metal work:
  extra inputs for wood siding and steel jobs.

- **Job outcome tracking**: log what was applied where and how it held after 1–3 years, then use it to calibrate the rules.
- French UI (the AI already answers in French).
- Coverage and quantity estimates per job (surface area → gallons → cost).
- Supplier price lists import (CSV) and per-user accounts.
