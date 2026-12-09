// Import the Taiwan Food Nutrient Database (食品營養成分資料集) CSV.
//
//   npm run import:tfda -- ./imports/20_2.csv [--version=2026-10-05]
//
// Download the CSV from https://data.gov.tw/dataset/8543 (a ZIP with one file, 20_2.csv) and unzip it.
// Open Government Data License, version 1.0 (https://data.gov.tw/license): free use, including commercial,
// with the licence's attribution notice, which every record keeps. --version names the release in that
// notice; without it, the date the CSV file was last changed (the ZIP keeps the publisher's date).
import { statSync } from 'node:fs'
import path from 'node:path'
import { mapTfdaHeader, normalizeTfdaFood, parseCsvLine, TFDA_COLUMNS, type TfdaRow } from '../../src/modules/sources/tfda'
import { args, FoodBatcher, finishRun, openDb, readLines, startRun } from './lib'

const { positional, flags } = args()
const file = positional[0]
if (!file) {
  console.error('usage: npm run import:tfda -- <20_2.csv> [--version=YYYY-MM-DD]')
  process.exit(1)
}
const version = flags.version ?? statSync(file).mtime.toISOString().slice(0, 10)

// the CSV repeats each food on every nutrient row: collect the rows by food (about 2 200 foods)
const byFood = new Map<string, TfdaRow[]>()
let map: ReturnType<typeof mapTfdaHeader> | null = null
for await (const line of readLines(file)) {
  const cells = parseCsvLine(line)
  if (!map) {
    map = mapTfdaHeader(cells)
    continue
  }
  const m = map
  const row = Object.fromEntries(TFDA_COLUMNS.map((c) => [c, cells[m[c]] ?? ''])) as TfdaRow
  const id = row.整合編號.trim()
  if (!id) continue
  const list = byFood.get(id)
  if (list) list.push(row)
  else byFood.set(id, [row])
}
if (!map) throw new Error(`${file} is empty`)

const { db, close } = await openDb()
const runId = await startRun(db, 'tfda', path.basename(file), version)
const batch = new FoodBatcher(db, runId)
try {
  for (const rows of byFood.values()) await batch.add(normalizeTfdaFood(rows, version))
  await batch.flush()
  await finishRun(db, runId, batch.stats)
  console.log(`\nTaiwan Food Nutrient Database import done (${version}): ${JSON.stringify(batch.stats)}`)
} catch (e) {
  await finishRun(db, runId, batch.stats, (e as Error).message)
  throw e
} finally {
  await close()
}
