# Product import format (CSV)

The app imports products from a CSV file: **Products & datasheets → Import CSV**. Nothing is saved until
you've checked the preview.

- **One row per product** (not one per sheen or per can size: list the sheens in the `sheens` column).
- First row = column names below. UTF-8, comma-separated (semicolons from French Excel work too).
- Multi-value cells are separated with `|`, e.g. `flat | satin | semi_gloss`.
- **Blank = unknown.** When a row matches an existing product, blank cells keep the current value.
- Matching: same `brand` + same `code`, or else same `brand` + same `name`, **updates** the existing
  product instead of creating a duplicate. So you can re-import a corrected file, or a price list with just
  `brand, code, price_per_gallon`.
- A row without a recognisable `chemistry` or interior/exterior use is still imported, but **inactive**
  (the advisor ignores it) until someone completes it.

The importer also accepts many other header names (English or French) and free-text values
("Latex 100 % acrylique", "Satiné", "35 °F", "9,8 m²/L") and shows how it converted each one. Using the
exact column names and ids below gives the cleanest import.

Download the template (Products → Import CSV → *Download template*) or export the current catalogue to
see the format filled in.

## Columns

| Column | Values | Example |
|---|---|---|
| `brand` | Manufacturer. **Required.** Spell it the same way on every row. | `Benjamin Moore` |
| `name` | Product name. **Required.** | `Aura Exterior` |
| `product_line` | Line / family. | `Aura` |
| `code` | Manufacturer product number (used to match on re-import). | `631` |
| `category` | `finish` \| `primer` \| `primer_finish` (DTM or primer and finish in one). "Paint & primer in one" products are `finish` + feature `self_priming`. | `finish` |
| `chemistry` | `acrylic_latex` \| `vinyl_acrylic` \| `alkyd` \| `waterborne_alkyd` \| `urethane_acrylic` \| `elastomeric` \| `dtm_acrylic` \| `bonding_acrylic` \| `epoxy_2k` \| `polyurethane_2k` \| `shellac` \| `silicate` \| `silicone` \| `acrylic_stain` \| `oil_stain` | `acrylic_latex` |
| `interior` | `yes` / `no` | `no` |
| `exterior` | `yes` / `no` | `yes` |
| `sheens` | `flat` \| `matte` \| `eggshell` \| `satin` \| `semi_gloss` \| `gloss` | `flat \| satin` |
| `price_per_gallon` | Your cost, CAD per gallon (3.78 L). Blank if unknown. | `89.99` |
| `coverage_sqft_per_gal` | ft² per US gallon (1 m²/L ≈ 40.7 ft²/gal). | `400` |
| `volume_solids_pct` | % | `40` |
| `voc_g_l` | g/L | `50` |
| `min_app_temp_c` | Minimum air/surface application temperature, °C. | `2` |
| `max_app_temp_c` | °C | `32` |
| `recoat_hours` | Hours before recoat at ~23 °C / 50 % RH. | `4` |
| `features` | `self_priming` \| `stain_blocking` \| `tannin_blocking` \| `rust_inhibitive` \| `alkali_resistant` \| `bonding` \| `chalk_binding` \| `mildew_resistant` \| `low_temp` \| `vinyl_safe` \| `breathable` \| `high_build` \| `immersion_rated` | `mildew_resistant \| low_temp` |
| `approved_substrates` | Surfaces the datasheet lists as suitable: `wood_softwood` \| `wood_cedar` \| `wood_weathered` \| `wood_pressure_treated` \| `wood_deck` \| `engineered_wood` \| `fiber_cement` \| `vinyl_siding` \| `pvc_trim` \| `aluminum` \| `galvanized` \| `steel` \| `concrete_new` \| `concrete_cured` \| `concrete_floor` \| `brick` \| `stucco` \| `drywall` \| `plaster` \| `laminate` | `wood_softwood \| fiber_cement` |
| `excluded_substrates` | Surfaces the datasheet says **not** to use it on (same ids). The advisor won't recommend it there. | `wood_deck \| concrete_floor` |
| `rating_flexibility` | 1–5, see below. | |
| `rating_uv` | 1–5 | `5` |
| `rating_moisture` | 1–5 | |
| `rating_abrasion` | 1–5 (scrub / wear) | |
| `rating_mildew` | 1–5 | |
| `rating_breathability` | 1–5 (vapour permeability) | |
| `notes` | Key limitations, 1–3 sentences. | `Not for floors or decks.` |
| `datasheet_url` | Direct link to the **technical** data sheet PDF (TDS / FT), never the safety data sheet (SDS / FDS). | `https://…_TDS.pdf` |
| `active` | `yes` / `no` (default yes) | `yes` |

### Ratings (1–5)

Relative to the market: 3 = typical for its chemistry, 5 = best in class. **Leave blank unless the
datasheet supports it** (stated resistance, warranty length, volume solids, scrub cycles, elongation %,
perm rating). Blank ratings use the chemistry's typical value, which is better than a guess.

### What not to put in the file

- **No compatibility percentages** ("holds 88 % over oil"). The app calculates those from the
  compatibility rules and the specs above. Manufacturers don't publish them.
- No colours, can sizes, SDS hazard data or mixing instructions.

## Message for a Claude session that builds the file

Paste this into the session that is collecting the datasheets:

> Please output the product data as **one CSV file in this exact format** so I can import it into my
> compatibility app.
>
> - First row (column names, in this order):
>   `brand,name,product_line,code,category,chemistry,interior,exterior,sheens,price_per_gallon,coverage_sqft_per_gal,volume_solids_pct,voc_g_l,min_app_temp_c,max_app_temp_c,recoat_hours,features,approved_substrates,excluded_substrates,rating_flexibility,rating_uv,rating_moisture,rating_abrasion,rating_mildew,rating_breathability,notes,datasheet_url,active`
> - One row per product (list sheens in the `sheens` cell, not one row per sheen). UTF-8, comma
>   separated, quote cells that contain commas.
> - Use exactly these brand spellings on every row: `Benjamin Moore`, `Sherwin-Williams`, `Peintures MF`.
> - `category`: finish | primer | primer_finish. "Paint & primer" products are `finish` with the
>   `self_priming` feature.
> - `chemistry`: one of acrylic_latex | vinyl_acrylic | alkyd | waterborne_alkyd | urethane_acrylic |
>   elastomeric | dtm_acrylic | bonding_acrylic | epoxy_2k | polyurethane_2k | shellac | silicate |
>   silicone | acrylic_stain | oil_stain (closest match; 1-part "pre-catalyzed" epoxies → epoxy_2k
>   with "1-part" in notes).
> - `interior` / `exterior` / `active`: yes or no.
> - Multi-value cells (`sheens`, `features`, `approved_substrates`, `excluded_substrates`) separated with `|`, using only these ids:
>   - sheens: flat | matte | eggshell | satin | semi_gloss | gloss
>   - features: self_priming | stain_blocking | tannin_blocking | rust_inhibitive | alkali_resistant |
>     bonding | chalk_binding | mildew_resistant | low_temp | vinyl_safe | breathable | high_build | immersion_rated
>   - approved_substrates (only surfaces the datasheet lists) and excluded_substrates (surfaces it says not to
>     use it on): wood_softwood | wood_cedar | wood_weathered |
>     wood_pressure_treated | wood_deck | engineered_wood | fiber_cement | vinyl_siding | pvc_trim | aluminum |
>     galvanized | steel | concrete_new | concrete_cured | concrete_floor | brick | stucco | drywall | plaster | laminate
> - Numbers only, metric: temperatures in °C, coverage in ft² per US gallon, VOC in g/L, recoat in hours.
> - `price_per_gallon`: leave blank (I'll add my prices).
> - `rating_*` columns: 1–5 **only when the datasheet gives evidence**, otherwise blank. Do not estimate.
> - `notes`: 1–3 sentences of limitations from the datasheet (e.g. "Not for horizontal surfaces").
> - `datasheet_url`: the direct link to the **technical data sheet PDF** (TDS/FT), never the SDS/FDS.
> - Leave a cell blank rather than guessing. Do **not** include compatibility percentages; my app
>   computes those.
