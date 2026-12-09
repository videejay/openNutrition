// Rows for six foods from 衛生福利部食品藥物管理署 食品營養成分資料集 (2026-10-05), in tests/fixtures/tfda-sample.csv.
// 此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。
// https://data.gov.tw/license
import { readFileSync } from 'node:fs'
import { mapTfdaHeader, parseCsvLine, TFDA_COLUMNS, type TfdaRow } from '@/modules/sources/tfda'

export function tfdaSample(): Map<string, TfdaRow[]> {
  const [header, ...lines] = readFileSync(new URL('./fixtures/tfda-sample.csv', import.meta.url), 'utf8').split(/\r?\n/).filter(Boolean)
  const m = mapTfdaHeader(parseCsvLine(header))
  const byFood = new Map<string, TfdaRow[]>()
  for (const line of lines) {
    const cells = parseCsvLine(line)
    const row = Object.fromEntries(TFDA_COLUMNS.map((c) => [c, cells[m[c]] ?? ''])) as TfdaRow
    byFood.set(row.整合編號, [...(byFood.get(row.整合編號) ?? []), row])
  }
  return byFood
}
