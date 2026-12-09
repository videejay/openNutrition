# Known limitations and manual setup

## Manual setup an operator must do

- Set `POSTGRES_PASSWORD` (or `MARIADB_URL` with `docker-compose.mariadb.yml`), `APP_URL` and `OFF_USER_AGENT` (with a contact address) in `.env`.
- Run `npm run db:seed` (tools container) once for the bundled USDA foods and supplement labels.
- For Swiss foods: download the FSVO workbook and run the Swiss importer (not bundled, see data-sources.md).
- For a large packaged-food catalogue: import a filtered Open Food Facts dump; otherwise products are fetched
  live on first scan.
- For AI photos: run Ollama and pull a vision model (docs/ai-ollama.md).
- Set `PRIVACY_OPERATOR`, `PRIVACY_CONTACT` and `PRIVACY_BACKUP_RETENTION` so the privacy notice says who runs the server.
- Put the app behind HTTPS (camera access requires a secure context, except on localhost).
- Schedule database backups.

## Limitations

- **Offline**: the PWA shows the last loaded screens and data offline and queues food, drinks, supplement
  intakes and weigh-ins (outbox per user, retried with an idempotency key). Creating recipes, products or
  supplements, editing settings and searching beyond the cached results still need a connection.
- **Single process state**: rate limits and the barcode miss cache are in memory per process.
- **Search** is trigram-based on name and brand, plus a German to English word list
  (`src/modules/foods/terms.ts`), so "Haferflocken" finds oats. Ranking prefers plain everyday forms and
  what you log often, but it is a heuristic: a rare query can still put an odd match first.
- **Barcode scanning on iOS** depends on the browser; where the camera is unavailable, manual entry works.
  UPC-E without a format hint is treated as EAN-8 when its check digit is valid as EAN-8.
- **Supplement chemistry** covers 19 exactly defined compounds. Other forms keep their compound weight with
  "elemental amount unknown" until a user enters the label's elemental value.
- **IU conversions**: only vitamin D. Vitamin A and E IU values are kept but not added to totals.
- **Recipes** snapshot their ingredients when saved; editing a catalogue food later does not update existing
  recipes until the recipe is saved again.
- **Moderation** is simple: approve or reject contributions; no edit history or voting.
- **Charts** are custom SVG with tooltips and table views; no zooming or export.
- **Languages**: English, German, French, Italian, Spanish, Portuguese, Vietnamese, Simplified Chinese and Traditional Chinese (Taiwan). Add one by copying `src/i18n/de.ts`
  and listing it in `src/i18n/locales.ts`; the compiler and `tests/unit/i18n.test.ts` catch missing keys.
- **Native apps**: none yet; the PWA installs on Android and iOS.
- **Name**: "OpenNutrition" is also used by an unrelated open dataset project. Check before publishing under
  this name.
- **Shared code with openGym**: the apps share a visual language but no code package yet.
