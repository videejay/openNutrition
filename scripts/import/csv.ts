// Import a food table of your own from CSV: one food per row, a header row, values per 100 g.
//
//   npm run import:csv -- foods.csv --name="Indian Food Composition Tables 2017" --license=CC-BY-4.0 \
//     [--id=ifct] [--attribution="National Institute of Nutrition, Hyderabad"] [--url=https://...] \
//     [--per=g|ml|serving] [--lang=en] [--dry-run]
//   npm run import:csv -- --delete --id=ifct [--dry-run]
//
// Columns are matched loosely (see src/modules/sources/csv.ts and docs/data-sources.md): name is
// required; brand, category, barcode, serving (g), energy in kcal or kJ, protein, carbs, fat,
// saturated fat, sugars, fibre, salt or sodium (mg), and any nutrient by its code. Rerunning
// updates the same foods; --delete takes the whole table out again (diary entries keep their
// numbers, they carry their own copy).
import path from 'node:path'
import { repos } from '../../src/db/store'
import { delimiterOf, mapHeader, normalizeCsvRow, splitLine, type CsvDataset } from '../../src/modules/sources/csv'
import { args, FoodBatcher, finishRun, openDb, readLines, startRun } from './lib'

const { positional, flags } = args()
const dry = flags['dry-run'] === 'true'
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)

function usage(msg: string): never {
  console.error(`${msg}\n\nusage: npm run import:csv -- <file.csv> --name="Table name" --license=<licence> [--id=short-id] [--attribution=...] [--url=...] [--per=g|ml|serving] [--lang=en] [--dry-run]\n       npm run import:csv -- --delete --id=<short-id> [--dry-run]`)
  process.exit(1)
}

if (flags.delete === 'true') {
  const id = flags.id
  if (!id || !/^[a-z0-9-]{1,24}$/.test(id)) usage('--delete needs the table\'s --id')
  const { db, close } = await openDb()
  try {
    const n = await repos(db).foods.csvTable(id, !dry)
    console.log(`${dry ? 'Would delete' : 'Deleted'} ${n} foods of the table "${id}".`)
  } finally {
    await close()
  }
  process.exit(0)
}

const file = positional[0]
if (!file) usage('Which file?')
if (!flags.name) usage('--name is required: the table\'s name, shown with every food')
if (!flags.license) usage('--license is required: under which licence the table may be used (CC-BY-4.0, CC0-1.0, ...). Only import tables you may share with the people on this server.')
const per = (flags.per ?? 'g') as CsvDataset['per']
if (!['g', 'ml', 'serving'].includes(per)) usage('--per is g, ml or serving')
const ds: CsvDataset = {
  id: flags.id ?? slug(flags.name),
  name: flags.name,
  license: flags.license,
  attribution: flags.attribution ?? '',
  url: flags.url ?? null,
  per,
  language: flags.lang ?? null,
}
if (!/^[a-z0-9-]{1,24}$/.test(ds.id)) usage('--id: lower-case letters, digits and dashes, at most 24')

let map: ReturnType<typeof mapHeader> | null = null
let sep = ','
const rows: NonNullable<ReturnType<typeof normalizeCsvRow>>[] = []
let skipped = 0
for await (const line of readLines(file)) {
  if (!line.trim()) continue
  if (!map) {
    sep = delimiterOf(line)
    map = mapHeader(splitLine(line, sep))
    continue
  }
  const f = normalizeCsvRow(splitLine(line, sep), map, ds, sep !== ',')
  if (f) rows.push(f)
  else skipped++
}
if (!map) usage(`${file} is empty`)
console.log(`Columns used: ${[...new Set(map.values())].join(', ')}`)
console.log(`${rows.length} foods, ${skipped} rows skipped (no name or no numbers).`)
if (dry) {
  for (const f of rows.slice(0, 5)) console.log(`  ${f.name}: ${JSON.stringify(f.nutrients)}`)
  console.log('Dry run: nothing written.')
  process.exit(0)
}

const { db, close } = await openDb()
const runId = await startRun(db, 'csv', path.basename(file), ds.id)
const batch = new FoodBatcher(db, runId)
try {
  for (const f of rows) await batch.add(f)
  await batch.flush()
  await finishRun(db, runId, batch.stats)
  console.log(`\n"${ds.name}" imported as table "${ds.id}": ${JSON.stringify(batch.stats)}. Remove it again with: npm run import:csv -- --delete --id=${ds.id}`)
} catch (e) {
  await finishRun(db, runId, batch.stats, (e as Error).message)
  throw e
} finally {
  await close()
}
