// How close does photo analysis get, per model? Runs the app's own photo pipeline (the same prompt,
// the same answer format, the same catalogue matching, the first match taken as a person in a
// hurry would) over plates whose every ingredient was weighed: Nutrition5k, Google Research,
// CC BY 4.0 (https://github.com/google-research-datasets/Nutrition5k). Nothing is tuned to the
// test plates; the sample is fixed by the dish ids, so every model sees the same photos.
//
//   DATABASE_URL=pglite:<catalogue> npx tsx scripts/bench/accuracy.ts --models claude:opus,claude:sonnet --n 60
//
//   --models   claude:<model> (through Claude Code, signed in on this machine; CLAUDE_CODE_OAUTH_TOKEN if set),
//              ollama:<model>@<base url>, openai:<model>@<base url> (key in OPENAI_COMPAT_API_KEY),
//              anthropic:<model> (key in ANTHROPIC_API_KEY)
//   --n        plates (default 60)
//   --cache    where photos and finished answers are kept (default bench/.cache); a rerun only
//              asks for what is missing
//   --out      the summary (default bench/accuracy.json)
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createDb } from '../../src/db'
import { nutrientsFor } from '../../src/lib/nutrients/calc'
import { processMealPhoto } from '../../src/modules/ai/image'
import { visionProvider, type AiConfig } from '../../src/modules/ai/providers'
import { analysisJsonSchema, parseAnalysis, promptFor } from '../../src/modules/ai/schema'
import { matchCandidate } from '../../src/modules/ai/service'
import { basisFromSnapshot, snapshotFromFood } from '../../src/modules/diary/snapshot'
import { askClaudeCode } from '../../src/modules/ai/claude-code'

const BUCKET = 'https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset'
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}
const MODELS = arg('models', 'claude:sonnet').split(',').map((s) => s.trim()).filter(Boolean)
const N = Number(arg('n', '60'))
const CACHE = path.resolve(arg('cache', 'bench/.cache'))
const OUT = path.resolve(arg('out', 'bench/accuracy.json'))

interface Dish {
  id: string
  kcal: number
  grams: number
  fat: number
  carb: number
  protein: number
  ingredients: string[]
}

async function cached(file: string, url: string): Promise<Buffer | null> {
  const p = path.join(CACHE, file)
  if (existsSync(p)) return readFile(p)
  const res = await fetch(url)
  if (!res.ok) return null
  const buf = Buffer.from(await res.arrayBuffer())
  await mkdir(path.dirname(p), { recursive: true })
  await writeFile(p, buf)
  return buf
}

/** The test split's plates that are a meal (not a single garnish, not an empty scan), in id order. */
async function dishes(): Promise<Dish[]> {
  const test = new Set((await cached('rgb_test_ids.txt', `${BUCKET}/dish_ids/splits/rgb_test_ids.txt`))!.toString().split(/\s+/).filter(Boolean))
  const out: Dish[] = []
  for (const f of ['dish_metadata_cafe1.csv', 'dish_metadata_cafe2.csv']) {
    for (const line of (await cached(f, `${BUCKET}/metadata/${f}`))!.toString().split('\n')) {
      const c = line.split(',')
      if (!test.has(c[0])) continue
      const [kcal, grams, fat, carb, protein] = c.slice(1, 6).map(Number)
      const ingredients: string[] = []
      for (let i = 6; i + 1 < c.length; i += 7) ingredients.push(c[i + 1])
      if (kcal >= 150 && grams >= 100 && ingredients.length >= 2) out.push({ id: c[0], kcal, grams, fat, carb, protein, ingredients })
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id))
}

/** N plates spread evenly over the list, skipping the ones whose overhead photo is not in the bucket. */
async function sample(all: Dish[]): Promise<{ dish: Dish; jpeg: string }[]> {
  const picked: { dish: Dish; jpeg: string }[] = []
  const step = Math.max(1, Math.floor(all.length / N))
  for (let offset = 0; offset < step && picked.length < N; offset++) {
    for (let i = offset; i < all.length && picked.length < N; i += step) {
      const png = await cached(`img/${all[i].id}.png`, `${BUCKET}/imagery/realsense_overhead/${all[i].id}/rgb.png`)
      if (!png) continue
      // the photo goes through the app's own preparation, as an upload would
      picked.push({ dish: all[i], jpeg: (await processMealPhoto(png, 20 * 1048576)).toString('base64') })
    }
  }
  return picked
}

type Ask = (jpeg: string) => Promise<unknown>
const resolved = new Map<string, string>()

function asker(spec: string): Ask {
  const [kind, rest] = [spec.slice(0, spec.indexOf(':')), spec.slice(spec.indexOf(':') + 1)]
  const [model, base] = rest.split('@')
  const blank: AiConfig = { provider: 'none', ollamaBaseUrl: '', ollamaModel: '', baseUrl: '', apiKey: '', model: '', anthropicApiKey: '', anthropicModel: '', claudeCodeToken: '', claudeCodeUserId: '', claudeCodeUserIds: [], thirdParty: true }
  if (kind === 'claude') {
    return async (jpeg) => {
      const r = await askClaudeCode({ image: jpeg, prompt: promptFor('en'), schema: analysisJsonSchema, model, token: process.env.CLAUDE_CODE_OAUTH_TOKEN ?? '', timeoutMs: 180_000 })
      if ('error' in r) throw new Error(`${r.error}: ${r.message}`)
      return r.output
    }
  }
  const cfg: AiConfig =
    kind === 'ollama'
      ? { ...blank, provider: 'ollama', ollamaBaseUrl: base ?? 'http://127.0.0.1:11434', ollamaModel: model }
      : kind === 'anthropic'
        ? { ...blank, provider: 'anthropic', anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '', anthropicModel: model }
        : { ...blank, provider: 'openai-compatible', baseUrl: base ?? 'https://api.openai.com/v1', apiKey: process.env.OPENAI_COMPAT_API_KEY ?? '', model }
  const p = visionProvider(cfg)
  if (!p) throw new Error(`unknown model spec ${spec}`)
  return (jpeg) => p.analyze(jpeg, AbortSignal.timeout(kind === 'ollama' ? 900_000 : 180_000), 'en')
}

interface Row {
  model: string
  dish: string
  ok: boolean
  error?: string
  seconds: number
  /** what the app would log with the first catalogue match of every food */
  kcal?: number
  grams?: number
  foods?: number
  unmatched?: number
  names?: string[]
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN
}

async function main() {
  const { db, close } = await createDb(process.env.DATABASE_URL ?? '')
  const user = '00000000-0000-4000-8000-000000000000'
  const plates = await sample(await dishes())
  console.log(`${plates.length} plates, models: ${MODELS.join(', ')}`)
  const log = path.join(CACHE, 'answers.jsonl')
  await mkdir(CACHE, { recursive: true })
  const done = new Map<string, Row>()
  if (existsSync(log)) for (const l of (await readFile(log, 'utf8')).split('\n').filter(Boolean)) { const r = JSON.parse(l) as Row; if (r.ok) done.set(`${r.model}|${r.dish}`, r) }

  for (const spec of MODELS) {
    const ask = asker(spec)
    for (const { dish, jpeg } of plates) {
      if (done.has(`${spec}|${dish.id}`)) continue
      const t0 = Date.now()
      let row: Row
      try {
        const a = parseAnalysis(await ask(jpeg))
        let kcal = 0
        let grams = 0
        let unmatched = 0
        for (const f of a.foods) {
          grams += f.estimatedGrams ?? 0
          const [hit] = await matchCandidate(db, user, f)
          if (!hit || !f.estimatedGrams) { unmatched++; continue }
          const basis = basisFromSnapshot(snapshotFromFood(hit))
          let e: number | undefined
          for (const unit of ['g', 'ml']) {
            try { e = nutrientsFor(basis, { amount: f.estimatedGrams, unit }).nutrients.energy; break } catch { /* not that unit */ }
          }
          if (e === undefined) unmatched++
          else kcal += e
        }
        row = { model: spec, dish: dish.id, ok: true, seconds: (Date.now() - t0) / 1000, kcal: Math.round(kcal), grams: Math.round(grams), foods: a.foods.length, unmatched, names: a.foods.map((f) => f.name) }
      } catch (e) {
        row = { model: spec, dish: dish.id, ok: false, error: String((e as Error).message).slice(0, 200), seconds: (Date.now() - t0) / 1000 }
      }
      await appendFile(log, JSON.stringify(row) + '\n')
      if (row.ok) done.set(`${spec}|${dish.id}`, row)
      console.log(`${spec} ${dish.id} ${row.ok ? `${row.kcal} kcal (true ${Math.round(dish.kcal)}), ${row.grams} g (true ${Math.round(dish.grams)}), ${row.unmatched}/${row.foods} unmatched` : 'FAILED ' + row.error} ${row.seconds.toFixed(0)} s`)
    }
  }

  const summary = MODELS.map((spec) => {
    const rows = plates.map((p) => ({ p, r: done.get(`${spec}|${p.dish.id}`) })).filter((x): x is { p: (typeof plates)[number]; r: Row } => !!x.r)
    const kErr = rows.map(({ p, r }) => Math.abs(r.kcal! - p.dish.kcal) / p.dish.kcal)
    const gErr = rows.map(({ p, r }) => Math.abs(r.grams! - p.dish.grams) / p.dish.grams)
    const foods = rows.reduce((a, { r }) => a + r.foods!, 0)
    return {
      model: spec,
      answeredBy: resolved.get(spec) ?? null,
      plates: plates.length,
      answered: rows.length,
      kcalWithin20: kErr.filter((e) => e <= 0.2).length,
      kcalWithin40: kErr.filter((e) => e <= 0.4).length,
      kcalMedianErrorPct: Math.round(median(kErr) * 100),
      // too low or too high on the whole? (sum of estimates over sum of truths)
      kcalBiasPct: Math.round((rows.reduce((a, { r }) => a + r.kcal!, 0) / rows.reduce((a, { p }) => a + p.dish.kcal, 0) - 1) * 100),
      weightMedianErrorPct: Math.round(median(gErr) * 100),
      foodsNotInCatalogue: foods ? Math.round((rows.reduce((a, { r }) => a + r.unmatched!, 0) / foods) * 100) : 0,
      medianSeconds: Math.round(median(rows.map(({ r }) => r.seconds))),
    }
  })
  await mkdir(path.dirname(OUT), { recursive: true })
  await writeFile(OUT, JSON.stringify({ dataset: 'Nutrition5k (Google Research, CC BY 4.0), test split, overhead photos', measured: new Date().toISOString().slice(0, 10), plates: plates.map((p) => p.dish.id), models: summary }, null, 2) + '\n')
  console.table(summary)
  await close()
}

void main()
