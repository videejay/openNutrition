import { config } from '@/server/config'
import { json } from '@/server/http'
import { getDb } from '@/db'
import { repos } from '@/db/store'
import { LICENSES } from '@/modules/sources/licenses'

/** Food tables a server admin imported from CSV (npm run import:csv), each with its own licence. */
async function csvTables() {
  // the public about page never fails over this list: no database, no tables
  try {
    const db = await getDb()
    const rows = await repos(db).foods.csvTables(20)
    return rows.map((r) => ({
      id: 'csv',
      name: r.attribution.split(': ')[0],
      live: false,
      license: { id: r.license, name: r.license, url: r.url ?? '', attribution: r.attribution, redistributable: true },
    }))
  } catch {
    return []
  }
}

/** Which data sources this server uses, with their licences. Public: shown on the about page. */
export async function GET() {
  const c = config()
  return json({
    sources: [
      { id: 'off', name: 'Open Food Facts', live: c.OFF_ENABLED, license: LICENSES.off },
      { id: 'usda', name: 'USDA FoodData Central', live: c.USDA_ENABLED && !!c.USDA_API_KEY, license: LICENSES.usda },
      { id: 'swiss', name: 'Swiss Food Composition Database', live: false, license: LICENSES.swiss },
      { id: 'tfda', name: 'Taiwan Food Nutrient Database', live: false, license: LICENSES.tfda },
      ...(await csvTables()),
      { id: 'dsld', name: 'NIH Dietary Supplement Label Database', live: c.DSLD_ENABLED, license: LICENSES.dsld },
      { id: 'user', name: 'Community contributions', live: false, license: LICENSES.user },
    ],
    operator: {
      name: c.PRIVACY_OPERATOR?.trim() || null,
      contact: c.PRIVACY_CONTACT?.trim() || null,
      backupRetention: c.PRIVACY_BACKUP_RETENTION?.trim() || null,
    },
    ai: { provider: c.AI_PROVIDER, thirdParty: c.AI_IS_THIRD_PARTY || c.AI_PROVIDER === 'openai-compatible' },
  })
}
