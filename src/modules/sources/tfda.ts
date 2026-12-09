// Taiwan Food Nutrient Database (食品營養成分資料集, Food and Drug Administration, Ministry of Health and
// Welfare, Taiwan). Open Government Data License, version 1.0: free use, including commercial, with the
// attribution notice the licence prescribes (kept in every record's attribution).
//
// The download (https://data.gov.tw/dataset/8543) is one long CSV: a row per food and nutrient
// ("分析項"), with the food's columns repeated on each row. An empty "每100克含量" is unknown.
// The import script reads the rows and passes each food's rows here.

import type { NutrientCode, NutrientFlags, NutrientMap } from '@/lib/nutrients/registry'
import { energyLooksInconsistent } from '@/lib/nutrients/calc'
import { LICENSES } from './licenses'
import type { NormalizedFood } from './types'

/** The CSV columns this import reads (the header row names them). */
export const TFDA_COLUMNS = ['食品分類', '整合編號', '樣品名稱', '俗名', '樣品英文名稱', '內容物描述', '分析項', '每100克含量'] as const
export type TfdaRow = Record<(typeof TFDA_COLUMNS)[number], string>

/** 分析項 -> [code, factor to the canonical unit, flag]. All values are per 100 g of the edible part. */
const TFDA_NUTRIENTS: Record<string, [NutrientCode, number, 'estimated'?]> = {
  // 修正熱量 counts dietary fibre at 2 kcal/g (as Taiwan's labels do); 熱量 is the fallback
  修正熱量: ['energy', 1],
  粗蛋白: ['protein', 1],
  粗脂肪: ['fat', 1],
  // total carbohydrate, fibre included (like USDA's "by difference"); fibre is its own value
  總碳水化合物: ['carbohydrate', 1],
  膳食纖維: ['fibre', 1],
  糖質總量: ['sugars', 1],
  飽和脂肪: ['saturated_fat', 1],
  脂肪酸M總量: ['monounsaturated_fat', 0.001],
  脂肪酸P總量: ['polyunsaturated_fat', 0.001],
  反式脂肪: ['trans_fat', 0.001],
  // 18:3 is not split into alpha- and gamma-linolenic acid; in food it is almost all ALA
  '次亞麻油酸(18:3)': ['omega3_ala', 0.001, 'estimated'],
  '廿碳五烯酸(20:5)': ['omega3_epa', 1],
  '廿二碳六烯酸(22:6)': ['omega3_dha', 1],
  膽固醇: ['cholesterol', 1],
  鈉: ['sodium', 1],
  鉀: ['potassium', 1],
  鈣: ['calcium', 1],
  鎂: ['magnesium', 1],
  磷: ['phosphorus', 1],
  鐵: ['iron', 1],
  鋅: ['zinc', 1],
  銅: ['copper', 1],
  錳: ['manganese', 1],
  // retinol equivalents (RE) count carotenoids at a higher rate than RAE: an estimate of RAE
  '視網醇當量(RE)': ['vitamin_a', 1, 'estimated'],
  維生素B1: ['vitamin_b1', 1],
  維生素B2: ['vitamin_b2', 1],
  菸鹼素: ['vitamin_b3', 1],
  維生素B6: ['vitamin_b6', 1],
  葉酸: ['vitamin_b9', 1],
  維生素B12: ['vitamin_b12', 1],
  維生素C: ['vitamin_c', 1],
  '維生素D總量(ug)': ['vitamin_d', 1],
  'α-維生素E當量(α-TE)': ['vitamin_e', 1],
  水分: ['water', 1],
  酒精含量: ['alcohol', 1],
}
/** vitamin K is given as K1 and two forms of K2: the food's vitamin K is their sum */
const VITAMIN_K = ['維生素K1', '維生素K2(MK-4)', '維生素K2(MK-7)']

/** Split one CSV line (quoted fields, "" for a quote inside one). The file has no line breaks inside fields. */
export function parseCsvLine(line: string): string[] {
  if (line.startsWith('\uFEFF')) line = line.slice(1) // the byte-order mark before the first header cell
  const out: string[] = []
  let i = 0
  while (i <= line.length) {
    if (line[i] === '"') {
      let s = ''
      i++
      while (i < line.length) {
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            s += '"'
            i += 2
            continue
          }
          i++
          break
        }
        s += line[i++]
      }
      out.push(s)
      i++ // the comma after the closing quote
    } else {
      const end = line.indexOf(',', i)
      const stop = end < 0 ? line.length : end
      out.push(line.slice(i, stop))
      i = stop + 1
    }
  }
  return out
}

/** Column positions in the header row; throws when the file is not this dataset. */
export function mapTfdaHeader(header: string[]): Record<(typeof TFDA_COLUMNS)[number], number> {
  const h = header.map((c) => c.replace(/^﻿/, '').trim())
  const m = Object.fromEntries(TFDA_COLUMNS.map((c) => [c, h.indexOf(c)])) as Record<(typeof TFDA_COLUMNS)[number], number>
  const missing = TFDA_COLUMNS.filter((c) => m[c] < 0)
  if (missing.length) throw new Error(`This does not look like the Taiwan Food Nutrient Database CSV (missing columns: ${missing.join(', ')})`)
  return m
}

function num(s: string | undefined): number | null {
  const t = (s ?? '').trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? n : null
}

const split = (s: string) =>
  s
    .split(/[;,，、]/)
    .map((x) => x.trim())
    .filter(Boolean)

/**
 * The English name says whether the sample was raw or cooked only sometimes ("Cooked rice", but "Pork:
 * cheek meat" for raw pork). The sample description always does ("樣品狀態:生"), and the photo match
 * needs it: a cooked dish should not find a raw ingredient's numbers by accident.
 */
function withState(english: string, description: string): string {
  if (/\b(raw|cooked|boiled|fried|steamed|baked|roasted|grilled|stewed|dried|frozen|canned)\b/i.test(english)) return english
  const state = /樣品狀態:\s*([^;,]+)/.exec(description)?.[1] ?? ''
  if (/^生/.test(state)) return `${english}, raw`
  if (/^熟/.test(state)) return `${english}, cooked`
  return english
}

/**
 * One food from its rows (all rows share 整合編號). The English name, where there is one, is the
 * record's name, so a photo described in English finds it; the Chinese name is names['zh-TW'].
 */
export function normalizeTfdaFood(rows: TfdaRow[], version: string | null): NormalizedFood | null {
  const first = rows[0]
  const id = first?.整合編號.trim()
  const zh = first?.樣品名稱.trim()
  if (!id || !zh) return null
  const values = new Map(rows.map((r) => [r.分析項.trim(), num(r.每100克含量)]))

  const nutrients: NutrientMap = {}
  const flags: NutrientFlags = {}
  for (const [item, [code, factor, flag]] of Object.entries(TFDA_NUTRIENTS)) {
    const v = values.get(item)
    if (v === null || v === undefined) continue
    nutrients[code] = Math.round(v * factor * 10000) / 10000
    if (flag) flags[code] = flag
  }
  if (nutrients.energy === undefined) {
    const kcal = values.get('熱量')
    if (kcal !== null && kcal !== undefined) nutrients.energy = kcal
  }
  const k = VITAMIN_K.map((item) => values.get(item) ?? null)
  if (k.some((v) => v !== null)) {
    nutrients.vitamin_k = k.reduce<number>((a, v) => a + (v ?? 0), 0)
    if (k.some((v) => v === null)) flags.vitamin_k = 'partial'
  }
  if (Object.keys(nutrients).length === 0) return null

  // "Lean pork: fillet; Boneless loin; loin": the first is the name, the rest are synonyms. Commas stay
  // inside a name ("Dumpling: pork, cooked").
  const englishNames = first.樣品英文名稱
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  const name = englishNames.length ? withState(englishNames[0], first.內容物描述) : zh
  const synonyms = [...englishNames.slice(1), ...split(first.俗名)].filter((s) => s !== zh && s !== name)

  const quality: string[] = []
  if (energyLooksInconsistent(nutrients)) quality.push('energy_inconsistent')
  return {
    source: 'tfda',
    sourceId: id,
    name: name.slice(0, 200),
    names: { 'zh-TW': zh.slice(0, 200) },
    brand: null,
    category: first.食品分類.trim() || null,
    barcode: null,
    barcodeAliases: [],
    basisUnit: 'g',
    nutrients,
    nutrientFlags: flags,
    density: null,
    servings: [],
    defaultServingId: null,
    packageQuantity: null,
    packageUnit: null,
    ingredientsText: null,
    imageUrl: null,
    imageLicense: null,
    license: LICENSES.tfda.id,
    attribution: tfdaAttribution(version),
    sourceUrl: 'https://consumer.fda.gov.tw/Food/TFND.aspx?nodeID=178',
    language: englishNames.length ? 'en' : 'zh-TW',
    qualityFlags: quality,
    synonyms,
    sourceUpdatedAt: null,
  }
}

/**
 * The notice the Open Government Data License requires on every use: agency, year, dataset name and
 * version, the release statement and the licence link (附件 顯名聲明).
 */
export function tfdaAttribution(version: string | null): string {
  const year = /^(\d{4})/.exec(version ?? '')?.[1]
  const dataset = ['衛生福利部食品藥物管理署', year, '食品營養成分資料集', version ? `(${version})` : null].filter(Boolean).join(' ')
  return `${dataset}. ${LICENSES.tfda.attribution}`
}
