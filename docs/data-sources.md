# Data sources and licensing

Every catalogue record keeps: provider, provider record id, barcode and aliases, brand, name, category,
serving information, nutrients with units and per-nutrient quality flags, licence id, attribution text,
source URL, image URL and image licence, import time, import run, source update time, completeness and quality
flags (`no_nutrition_data`, `per_serving_only`, `energy_inconsistent`). Records are never merged because their
names look alike; duplicate candidates (same barcode across sources, or same normalised name + brand with
energy within 10 %) are listed for a moderator, who can link them (`duplicate_of`).

| Source | Use | Licence | In this repo |
| --- | --- | --- | --- |
| Open Food Facts | packaged foods, barcodes | data ODbL 1.0, images CC BY-SA 3.0 | test fixtures only |
| USDA FoodData Central | generic foods, detailed nutrients | public domain / CC0 | Foundation Foods 2026-04 (`seed/`) |
| Swiss Food Composition Database (FSVO) | Swiss generic foods | free use incl. commercial, with source acknowledgement | not bundled; import the workbook |
| NIH Dietary Supplement Label Database | supplement labels | US government work, public domain | 14 labels (`seed/dsld/`) |
| Community contributions | missing products | stored on your server | none |

## Open Food Facts

- **Live**: barcode lookups (after the local catalogue misses) and explicit "Search Open Food Facts".
  With a preferred country (Settings, Open Food Facts) there is a second button that searches only the products
  filed under that country; barcode lookups are never filtered.
  Requests send `OFF_USER_AGENT` (set a contact address), stay below 100 product reads and 10 searches per
  minute (enforced client side), time out after `OFF_TIMEOUT_MS`, and misses are cached for 10 minutes.
  Found products are stored in the catalogue with their attribution.
- **Bulk**: download `openfoodfacts-products.jsonl.gz` from https://world.openfoodfacts.org/data and filter:
  `npm run import:off -- ./imports/openfoodfacts-products.jsonl.gz --country=switzerland`.
- **Licence duties**: ODbL requires attribution (shown on every product) and that a *publicly distributed*
  derived database is shared under ODbL. Product photos are CC BY-SA and load from OFF's servers; the app shows
  the image licence next to the photo.
- Values per 100 g are used; liquids are detected from the package unit and stored per 100 ml. kcal derived
  from kJ and sodium derived from salt are flagged `derived`.

## USDA FoodData Central

- Bulk JSON downloads from https://fdc.nal.usda.gov/download-datasets (Foundation, SR Legacy, Survey/FNDDS,
  Branded). The importer streams the file, so the multi-GB Branded download works in constant memory:
  `npm run import:usda -- ./imports/FoodData_Central_sr_legacy_food_json_2018-04.json`.
- Optional live search with a free API key (`USDA_ENABLED=true`, `USDA_API_KEY`).
- Nutrient ids are mapped in `src/modules/sources/usda.ts`; energy prefers 1008, then the Atwater values.
  Densities come only from measured volume portions ("1 cup = 244 g").

## Swiss Food Composition Database

- Download `Schweizer_Nahrwertdatenbank.xlsx` from https://naehrwertdaten.ch/en/downloads/ and run
  `npm run import:swiss -- ./imports/Schweizer_Nahrwertdatenbank.xlsx`. Both sheets (generic foods and branded
  products) are imported. "k.A." stays unknown, "Sp." and "<x" become trace (0 with the `trace` flag), values
  marked "Schätzung" get the `estimated` flag, density is kept.
- Terms: free of charge, commercial use allowed, subject to acknowledgement of the source. The acknowledgement
  (including the database version) is stored on every record. The workbook itself is not redistributed here.

## NIH DSLD

- In the app: "Search the NIH label database" and import a label. From the command line:
  `npm run import:dsld -- --query="magnesium glycinate" --limit=25` or `--ids=…` or `--dir=./seed/dsld`.
- US Supplement Facts declare vitamins and minerals as the nutrient amount, so mineral/vitamin rows are stored
  as declared elemental amounts. Non-nutrient ingredients keep their amount but do not add to nutrient totals.

## Refreshing datasets

1. Download the new file into `./imports` (Compose mounts it read-only into the tools container).
2. Run the importer again. Records are updated in place by `(source, source_id)`; nothing is duplicated.
3. Check `import_runs` for counts and errors. Diary history is unaffected (snapshots).

## Commercial barcode APIs

`src/modules/sources/registry.ts` exposes `registerCommercialProvider(name, factory)`. Implement the
`FoodSourceAdapter` interface (`lookupBarcode`), set `persistable: false` unless your contract allows storing
and showing results to other users, register it and set `COMMERCIAL_BARCODE_PROVIDER=<name>`. Non-persistable
results are logged from a snapshot without entering the shared catalogue. No commercial adapter ships with
openNutrition.
