import { describe, expect, it } from 'vitest'
import { isFatSecretReport, readFatSecret } from '@/lib/import/fatsecret'
import { mapMeal, readExport } from '@/lib/import/parse'

// The same two days, as FatSecret writes them in English and in Italian (names made up).
const EN = `#-------------------------------------------
# Food Diary Report - Detailed Report,"Sunday, November 1, 2026","Monday, November 2, 2026"
#-------------------------------------------

#-------------------------------------------
# Period Summary
#-------------------------------------------
Daily Average,Cals ( kcal),Fat( g),Carbs( g),Prot( g)
Total,1000,30.5,100.2,50.1
Breakfast,300,10,40,12
Lunch,400,12,30,25
Dinner,300,8.5,30.2,13.1
Snacks/Other,0,0,0,0

#-------------------------------------------
# Report Details
#-------------------------------------------
Date,Cals ( kcal),Fat( g),Sat( g),Carbs( g),Fiber( g),Sugar( g),Prot( g),Sod( mg),Chol( mg),Potassium( mg)

"Sunday, November 1, 2026",600,20.5,6.429,70,4.2,12.5,30,640,50,900
 Breakfast,300,10,2.429,40,2.8,9,12,86,14,298
  Oat milk,95,3.29,2.029,9.65,0,10.36,6.66,86,14,298
   200 g
  Rusks,205,6.71,0.4,30.35,2.8,,5.34,,,
"   4 x 1 rusk, 34 g"
 Dinner,300,10.5,4,30,1.4,3.5,18,554,36,602
  Cooked rice,300,10.5,4,30,1.4,3.5,18,554,36,602
   150 g

"Monday, November 2, 2026",1200,2,1,10,1,1,5,1,1,1
 Snacks/Other,1200,2,1,10,1,1,5,1,1,1
  Cake,1200,2,1,10,1,1,5,1,1,1
   1 slice

Total,1800,22.5,7.429,80,5.2,13.5,35,640,50,900
`
const IT = `#-------------------------------------------
# Food Diary Report - Detailed Report,"domenica, novembre 1, 2026","lunedì, novembre 2, 2026"
#-------------------------------------------

#-------------------------------------------
# Period Summary
#-------------------------------------------
Media Giornaliera,Cal ( kcal),Gras( g),Carb( g),Prot( g)
Totale,1000,"30,5","100,2","50,1"
Colazione,300,10,40,12
Pranzo,400,12,30,25
Cena,300,"8,5","30,2","13,1"
Snacks/Altro,0,0,0,0

#-------------------------------------------
# Report Details
#-------------------------------------------
Data,Cal ( kcal),Gras( g),Sat( g),Carb( g),Fibre( g),Zucch( g),Prot( g),Sod( mg),Coles( mg),Potassio( mg)

"domenica, novembre 1, 2026",600,"20,5","6,429",70,"4,2","12,5",30,640,50,900
 Colazione,300,10,"2,429",40,"2,8",9,12,86,14,298
  Oat milk,95,"3,29","2,029","9,65",0,"10,36","6,66",86,14,298
   200 g
  Rusks,205,"6,71","0,4","30,35","2,8",,"5,34",,,
"   4 x 1 rusk, 34 g"
 Cena,300,"10,5",4,30,"1,4","3,5",18,554,36,602
  Cooked rice,300,"10,5",4,30,"1,4","3,5",18,554,36,602
   150 g

"lunedì, novembre 2, 2026",1200,2,1,10,1,1,5,1,1,1
 Snacks/Altro,1200,2,1,10,1,1,5,1,1,1
  Cake,1200,2,1,10,1,1,5,1,1,1
   1 slice

Totale,1800,"22,5","7,429",80,"5,2","13,5",35,640,50,900
`

describe('FatSecret detailed report', () => {
  it('is recognised by its heading, not by the language of the columns', () => {
    expect(isFatSecretReport(EN)).toBe(true)
    expect(isFatSecretReport(IT)).toBe(true)
    expect(isFatSecretReport('Date,Calories\n2026-01-01,100\n')).toBe(false)
  })

  it('reads days, meals, foods, amounts and nutrients', () => {
    const p = readExport(EN)!
    expect(p.app).toBe('fatsecret')
    expect(p.kind).toBe('food')
    expect(p.foods).toHaveLength(4)
    expect(p.foods[0]).toEqual({
      date: '2026-11-01',
      meal: 'Breakfast',
      name: 'Oat milk',
      amount: '200 g',
      nutrients: { energy: 95, fat: 3.29, saturated_fat: 2.029, carbohydrate: 9.65, fibre: 0, sugars: 10.36, protein: 6.66, sodium: 86, cholesterol: 14, potassium: 298 },
    })
    // an amount with a comma in it is quoted, and still belongs to the food above it
    expect(p.foods[1].amount).toBe('4 x 1 rusk, 34 g')
    expect(p.foods.map((f) => f.meal)).toEqual(['Breakfast', 'Breakfast', 'Dinner', 'Snacks'])
    expect(p.foods[3].date).toBe('2026-11-02')
    // the closing Total line of the period is not a row of the diary
    expect(p.skipped).toBe(0)
    expect(p.foods.reduce((a, f) => a + (f.nutrients.energy ?? 0), 0)).toBe(1800)
  })

  it('leaves out what the report does not state instead of making it zero', () => {
    const rusks = readExport(EN)!.foods[1]
    expect(rusks.nutrients.energy).toBe(205)
    expect(rusks.nutrients).not.toHaveProperty('sugars')
    expect(rusks.nutrients).not.toHaveProperty('sodium')
  })

  it('gives the same rows in Italian, with decimal commas (2,429 is not 2429)', () => {
    const en = readExport(EN)!
    const it = readExport(IT)!
    expect(it.app).toBe('fatsecret')
    expect(it.foods).toEqual(en.foods)
    expect(it.foods[0].nutrients.saturated_fat).toBe(2.029)
  })

  it('takes the meals from the order of the Period Summary, so any language works', () => {
    const slots = [{ id: 'breakfast', name: 'Breakfast' }, { id: 'lunch', name: 'Lunch' }, { id: 'dinner', name: 'Dinner' }, { id: 'snacks', name: 'Snacks' }]
    const it = readExport(IT)!
    expect(it.foods.map((f) => mapMeal(f.meal, slots))).toEqual(['breakfast', 'breakfast', 'dinner', 'snacks'])
  })

  it('reads the month in other languages', () => {
    const es = EN.replace(/Sunday, November 1/g, 'domingo, noviembre 1').replace(/Monday, November 2/g, 'lunes, noviembre 2')
    const de = EN.replace(/Sunday, November 1/g, 'Sonntag, November 1').replace(/Monday, November 2/g, 'Montag, November 2')
    const ru = EN.replace(/Sunday, November 1/g, 'воскресенье, ноября 1').replace(/Monday, November 2/g, 'понедельник, ноября 2')
    for (const text of [es, de, ru]) expect(readExport(text)!.foods.map((f) => f.date)).toEqual(['2026-11-01', '2026-11-01', '2026-11-01', '2026-11-02'])
  })

  it('puts a month word that two languages spell differently on the right month, by the weekday', () => {
    // 5 October 2026 is a Monday; Croatian "listopad" is October, Polish "listopad" is November
    const hr = EN.replace(/Sunday, November 1/g, 'ponedjeljak, listopad 5').replace(/Monday, November 2/g, 'ponedjeljak, listopad 5')
    expect(readExport(hr)!.foods.map((f) => f.date)).toEqual(['2026-10-05', '2026-10-05', '2026-10-05', '2026-10-05'])
    // 5 November 2026 is a Thursday, so the same word with "czwartek" is the Polish month
    const unclear = EN.replace(/Sunday, November 1/g, 'czwartek, listopad 5').replace(/Monday, November 2/g, 'czwartek, listopad 5')
    expect(readExport(unclear)!.foods.map((f) => f.date)).toEqual(['2026-11-05', '2026-11-05', '2026-11-05', '2026-11-05'])
    // a weekday that fits neither: nothing can settle the month, and the file is refused
    const nonsense = EN.replace(/Sunday, November 1/g, 'wtorek, listopad 5').replace(/Monday, November 2/g, 'wtorek, listopad 5')
    expect(readFatSecret(nonsense)).toBeNull()
  })

  it('does not take a food called like a date for a day', () => {
    const tricky = EN.replace('  Cake,1200', '  "Brand, Formula 1, 2026",1200')
    const p = readExport(tricky)!
    expect(p.foods.at(-1)).toMatchObject({ name: 'Brand, Formula 1, 2026', date: '2026-11-02' })
    expect(p.skipped).toBe(0)
  })

  it('skips a day that does not exist instead of handing it to the database', () => {
    const bad = EN.replace(/Monday, November 2/g, 'Monday, November 31')
    const p = readExport(bad)!
    expect(p.foods.map((f) => f.date)).toEqual(['2026-11-01', '2026-11-01', '2026-11-01'])
    expect(p.skipped).toBe(2)
    expect(readExport(EN.replace(/Sunday, November 1/g, 'Tuesday, February 29').replace(/2026/g, '2028'))!.foods[0].date).toBe('2028-02-29')
  })

  it('does not guess when the columns are not the ones it knows', () => {
    expect(readFatSecret(EN.replace('Potassium( mg)', 'Potassium( g)'))).toBeNull()
    expect(readFatSecret(EN.replace(/Sunday, November 1/g, 'gibberish, wordnotamonth 1'))).toBeNull()
  })
})

describe('FatSecret summary report', () => {
  it('reads Fats and Proteins like Fat and Protein', () => {
    const p = readExport('Date,Calories,Carbohydrates,Fats,Proteins\n5/16/2022,1343,207.30,29.13,61.62\n')!
    expect(p.foods[0].nutrients).toEqual({ energy: 1343, carbohydrate: 207.3, fat: 29.13, protein: 61.62 })
  })
})
