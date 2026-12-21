# Backup and restore

What to back up:

1. **The database**, PostgreSQL or MariaDB (everything except photos).
2. The **`/data` volume** (`uploads/meal-photos`), only if users keep meal photos.

## PostgreSQL with Docker Compose

```bash
# backup (consistent, while running)
docker compose exec -T db pg_dump -U opennutrition -d opennutrition -Fc > opennutrition-$(date +%F).dump

# restore into an empty database
docker compose stop app
docker compose exec -T db dropdb -U opennutrition opennutrition
docker compose exec -T db createdb -U opennutrition opennutrition
docker compose exec -T db pg_restore -U opennutrition -d opennutrition < opennutrition-2026-10-10.dump
docker compose start app
```

Automate it (cron or a systemd timer), keep several generations, and copy them off the machine. Test a restore
now and then into a scratch database.

## MariaDB

```bash
# backup (consistent for InnoDB, while running)
mariadb-dump --single-transaction --routines -h db.example.org -u opennutrition -p opennutrition > opennutrition-$(date +%F).sql

# restore into an empty database (created with CHARACTER SET utf8mb4 COLLATE utf8mb4_bin)
docker compose -f docker-compose.mariadb.yml stop app
mariadb -h db.example.org -u opennutrition -p opennutrition < opennutrition-2026-10-10.sql
docker compose -f docker-compose.mariadb.yml start app
```

With the bundled MariaDB (`--profile mariadb`), run the same inside its container:
`docker compose -f docker-compose.mariadb.yml exec -T mariadb mariadb-dump --single-transaction -u opennutrition -p"$MARIADB_PASSWORD" opennutrition > backup.sql`.
The dump includes Liquibase's ledger (`DATABASECHANGELOG`), so a restored database knows which migrations it has.

## Photos

```bash
docker run --rm -v opennutrition_uploads:/data -v "$PWD":/backup alpine tar czf /backup/uploads-$(date +%F).tgz -C /data .
```

## PGlite (development)

Stop the server and copy the `DATABASE_URL` directory (e.g. `./data/pglite`). Never copy it while running.

## Per-user export

Users can download all their data as JSON in Settings (`/api/v1/me/export`). It is a portability format, not a
restore mechanism for the whole server.

## Upgrades

Pull or build the new image and restart; migrations run on start (`AUTO_MIGRATE=true` in the image) or with
`docker compose --profile tools run --rm tools npm run db:migrate`. Back up before upgrading. If you migrate
with the tools container, stop the app first (`docker compose stop app`) and start the new one afterwards:
some migrations repair existing rows (0018 refolds search keys, 0019 keeps Chinese names in them), and an old
app still writing in between would store rows the repair has already passed. The same goes for an import still
running from the old tools image (`npm run import:off` and the others): stopping the app does not stop it, so let
it finish or stop it before migrating, and run later imports with the new image.

`AUTO_MIGRATE=false` in `.env` overrides the image (Compose reads `.env` into the app). Until 0.3.2 the
`.env.example` shipped with `false`, so a server set up from it never migrated on start, and 0.3.2's new column
broke the diary ("column saved_meal_id does not exist"). Fix: change it to `AUTO_MIGRATE=true` (or delete the
line) and `docker compose up -d`, or run the `db:migrate` command above once per upgrade.
