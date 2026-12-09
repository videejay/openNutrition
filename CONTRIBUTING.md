# Contributing to openNutrition

Thanks for taking a look. openNutrition tries to stay honest about its numbers, quick to log with and
easy to run at home. Contributions that keep it that way are very welcome.

## Before you start

- **Bugs:** open an [issue](https://github.com/DuarteSantos8/openNutrition/issues) with the steps that
  show it. A fix in a pull request is even better.
- **Anything bigger than a small fix:** open an issue first and say what you want to build. That saves you
  from writing something that does not fit, and it gets you an answer on the approach before the work.
- **Quick questions:** the [Discord](https://discord.gg/e62jY6fwVb) (the openGym server, which openNutrition
  shares).

## Project layout

```
src/app/        Next.js App Router: the screens in (app)/, sign-in in (auth)/, the API in api/v1/
src/modules/    The domain, one folder per area (diary, foods, supplements, checkin, sources, ...):
                services with the rules, used by the API routes
src/components/ Shared UI (sheets, rows, rings, the tab bar)
src/lib/        Pure helpers used by both sides (units, dates, the maths behind targets)
src/i18n/       English, German, French, Italian, Spanish, Portuguese, Vietnamese, Simplified and Traditional Chinese
src/server/     Sessions, passwords, request helpers, rate limits, idempotency
src/db/         Drizzle schema, the database drivers and dialects (PostgreSQL, PGlite, MariaDB)
src/repos/      Every query of the app, by area; services call these
db/changelog/   The database schema as Liquibase changelogs (db/generated/: the SQL made from them)
local/          The on-phone app: the same server running inside the Android/iPhone app (local/README.md)
mobile/         The Capacitor shells for Android and iPhone
website/        The static site at opennutrition.ch
seed/           Bundled open food data (USDA Foundation Foods, NIH DSLD labels)
tests/, e2e/    Vitest unit and integration tests, Playwright flows
docs/           Architecture, data sources, AI setup, backups, limitations
```

[docs/architecture.md](docs/architecture.md) explains how the pieces fit together.

## Running for development

```bash
npm ci
npm run dev              # http://localhost:3000, Postgres in-process (pglite) unless DATABASE_URL says otherwise
npm run db:seed          # the bundled foods and supplement labels
npm test                 # unit and integration tests (Vitest, pglite)
TEST_DATABASE_URL=mysql://root:pw@localhost:3306/ npx vitest run tests/integration   # the same on MariaDB
npm run typecheck && npm run lint
npm run build && npm run test:e2e   # the Playwright flows run against a production build
```

## Guidelines

- **Numbers stay honest.** Unknown is not zero: a missing value stays missing, a partial total shows as
  "≥ x", an estimate is flagged. Any change to how a target or a total is calculated comes with a test.
- **Logging stays fast.** The e2e suite counts taps for the common paths. If your change adds one, say why.
- **Every text in every language.** New strings go into all nine files in `src/i18n/`. Write for people, in
  plain sentences, no em dashes. If you can't translate, put the English text in and say so in the pull
  request.
- **Both themes, both platforms.** Check what you touched in the dark and the light theme, and remember that
  Android and iPhone get the same features.
- **Nothing leaves the user's server** unless they asked for it (a barcode lookup, an AI they set up). No
  analytics, no telemetry, no third-party SDKs that phone home.
- **Dependencies are a hard sell.** Use what is already there where you can.
- **Database changes** are a new Liquibase changeset in `db/changelog/` (never edit one that has run), then
  `npm run db:gen-sql`, and a change to `src/db/schema.ts` to match. They must work on PostgreSQL and MariaDB
  and on a database that already has data in it. Queries go into `src/repos/`; what the two databases spell
  differently comes from the dialect (`src/db/dialect/`). Details: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#database-changes).
- **Click through it** in a browser (and on a phone, if it is a phone thing) before you open the pull request.

## Pull requests

- One topic per pull request, with a short description of what changes for the person using the app.
- `npm test`, `npm run typecheck` and `npm run lint` pass.
- Screenshots for anything you can see, ideally in both themes.

Before a pull request can be merged, you sign the [Contributor License Agreement](CLA.md) once, by
posting the sentence the CLA bot asks for as a comment. It covers all your contributions, past and future.
Your contribution stays available under the project's licence, AGPL-3.0-or-later.
