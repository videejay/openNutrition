// With AUTO_MIGRATE off nothing migrates, and a server whose database is behind fails only where the
// new columns are used (0.3.2: every diary query, "column saved_meal_id does not exist", Discord
// Dec 9). So say it once, loudly, with the fix, instead of leaving it to a query error.
import type { GeneratedChangelog, MigrationClient } from './types'

export async function warnIfBehind(client: MigrationClient, log?: GeneratedChangelog) {
  try {
    const { loadChangelog } = await import('./clients')
    const { pendingChangeSets } = await import('./runner')
    const n = (await pendingChangeSets(client, log ?? (await loadChangelog(client.dbms)))).length
    if (n > 0)
      console.error(
        `\n*** openNutrition: the database is ${n} migration${n === 1 ? '' : 's'} behind this version, and AUTO_MIGRATE is off. ***\n` +
          '*** Parts of the app will fail until it is migrated. Either set AUTO_MIGRATE=true (or remove AUTO_MIGRATE=false from .env) and restart, ***\n' +
          '*** or run: docker compose run --rm migrate   (npm run db:migrate outside Docker) ***\n',
      )
  } catch {
    // never stop the server over the check itself
  }
}
