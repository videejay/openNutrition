import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as search } from '@/app/api/v1/foods/route'
import { GET as sources } from '@/app/api/v1/sources/route'
import { upsertFoods } from '@/modules/foods/service'
import { delimiterOf, mapHeader, normalizeCsvRow, splitLine } from '@/modules/sources/csv'

let h: Awaited<ReturnType<typeof freshDb>>
let ola: Awaited<ReturnType<typeof signUp>>
beforeAll(async () => {
  h = await freshDb()
  ola = await signUp('ola')
  const head = 'Name,kcal,Protein,Carbs,Fat'
  const map = mapHeader(splitLine(head, delimiterOf(head)))
  const ds = { id: 'ifct', name: 'Indian Food Composition Tables', license: 'CC-BY-4.0', attribution: 'NIN Hyderabad', url: 'https://example.test/ifct', per: 'g' as const }
  await upsertFoods(h.db, ['Idli,132,4.5,27,0.4', 'Coconut chutney,250,3,8,23'].map((l) => normalizeCsvRow(splitLine(l, ','), map, ds, false)!))
})
afterAll(() => h.close())

describe('an imported CSV table', () => {
  it('is searchable like any other source', async () => {
    const r = await call(search, 'GET', '/x?q=idli', { cookie: ola.cookie })
    expect(r.json.items[0]).toMatchObject({ name: 'Idli', source: 'csv', license: 'CC-BY-4.0' })
  })
  it('is listed with its licence on the about page', async () => {
    const r = await call(sources, 'GET', '/x', {})
    const t = r.json.sources.filter((s: { id: string }) => s.id === 'csv')
    expect(t).toEqual([{ id: 'csv', name: 'Indian Food Composition Tables', live: false, license: { id: 'CC-BY-4.0', name: 'CC-BY-4.0', url: 'https://example.test/ifct', attribution: 'Indian Food Composition Tables: NIN Hyderabad', redistributable: true } }])
  })
})
