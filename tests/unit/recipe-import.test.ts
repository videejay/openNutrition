import { describe, expect, it } from 'vitest'
import { parseIngredientLine, recipeFromHtml } from '@/lib/import/recipe'
import { isPrivateAddress } from '@/server/publicFetch'

const PAGE = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":["Recipe"],"name":"Chicken &amp; rice bowl","recipeYield":["4 servings"],"recipeIngredient":["500 g chicken breast, diced","2 cups rice","1 ½ tbsp olive oil","3 eggs","Salt and pepper to taste"]}]}</script></head><body></body></html>`

describe('recipe pages', () => {
  it('reads a schema.org Recipe out of the page, even inside @graph', () => {
    expect(recipeFromHtml(PAGE, 'https://x.example/r')).toEqual({ name: 'Chicken & rice bowl', servings: 4, url: 'https://x.example/r', ingredients: ['500 g chicken breast, diced', '2 cups rice', '1 ½ tbsp olive oil', '3 eggs', 'Salt and pepper to taste'] })
    expect(recipeFromHtml('<html>no recipe</html>')).toBeNull()
  })
  it('splits lines into amount, unit and food, in English and German', () => {
    expect(parseIngredientLine('500 g chicken breast, diced')).toMatchObject({ amount: 500, unit: 'g', food: 'chicken breast' })
    expect(parseIngredientLine('1 ½ tbsp olive oil')).toMatchObject({ amount: 1.5, unit: 'tbsp', food: 'olive oil' })
    expect(parseIngredientLine('1 1/2 cups rolled oats')).toMatchObject({ amount: 1.5, unit: 'cup', food: 'rolled oats' })
    expect(parseIngredientLine('3 eggs')).toMatchObject({ amount: 3, unit: null, food: 'eggs' })
    expect(parseIngredientLine('0,5 kg Kartoffeln')).toMatchObject({ amount: 500, unit: 'g', food: 'Kartoffeln' })
    expect(parseIngredientLine('2 EL Olivenöl')).toMatchObject({ amount: 2, unit: 'tbsp', food: 'Olivenöl' })
    expect(parseIngredientLine('200ml milk')).toMatchObject({ amount: 200, unit: 'ml', food: 'milk' })
    expect(parseIngredientLine('a banana')).toMatchObject({ amount: 1, unit: null, food: 'banana' })
    expect(parseIngredientLine('zwei Eier')).toMatchObject({ amount: 2, unit: null, food: 'Eier' })
    expect(parseIngredientLine('une banane')).toMatchObject({ amount: 1, food: 'banane' })
    expect(parseIngredientLine('dos huevos')).toMatchObject({ amount: 2, food: 'huevos' })
    expect(parseIngredientLine('200 g de arroz')).toMatchObject({ amount: 200, unit: 'g', food: 'de arroz' })
    expect(parseIngredientLine('Salt and pepper to taste')).toMatchObject({ amount: null, unit: null, food: 'Salt and pepper' })
  })
  it('understands Vietnamese units, classifiers and number words', () => {
    // the classifier (quả, tô, ...) is not part of the food's name: the count stays a count
    expect(parseIngredientLine('2 quả trứng')).toMatchObject({ amount: 2, unit: null, food: 'trứng' })
    expect(parseIngredientLine('1 tô phở bò')).toMatchObject({ amount: 1, unit: null, food: 'phở bò' })
    expect(parseIngredientLine('một quả chuối')).toMatchObject({ amount: 1, unit: null, food: 'chuối' })
    expect(parseIngredientLine('nửa cốc sữa')).toMatchObject({ amount: 0.5, unit: 'cup', food: 'sữa' })
    expect(parseIngredientLine('2 thìa canh dầu ô liu')).toMatchObject({ amount: 2, unit: 'tbsp', food: 'dầu ô liu' })
    expect(parseIngredientLine('1 thìa cà phê đường')).toMatchObject({ amount: 1, unit: 'tsp', food: 'đường' })
    expect(parseIngredientLine('200 g ức gà')).toMatchObject({ amount: 200, unit: 'g', food: 'ức gà' })
    // a classifier that starts a food's own name stays, and without a count nothing is dropped
    expect(parseIngredientLine('500 g trái cây')).toMatchObject({ amount: 500, unit: 'g', food: 'trái cây' })
    expect(parseIngredientLine('2 củ cải')).toMatchObject({ amount: 2, unit: null, food: 'củ cải' })
    expect(parseIngredientLine('1 củ sen')).toMatchObject({ amount: 1, food: 'củ sen' })
    expect(parseIngredientLine('trái cây')).toMatchObject({ amount: null, food: 'trái cây' })
    expect(parseIngredientLine('quả trứng')).toMatchObject({ amount: null, food: 'quả trứng' })
  })
})

describe('public fetch guard', () => {
  it('refuses private, loopback and link-local addresses, including IPv4 hidden in IPv6', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.159', '172.20.0.5', '169.254.169.254', '100.64.0.1', '::1', '::', 'fd12::1', 'fe80::1', 'fec0::1', '::ffff:192.168.0.1', '0.0.0.0',
      '::ffff:7f00:1', '::ffff:a00:1', '::7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::1', '2002:c0a8:101::1', '::ffff:c0a8:101', 'not-an-ip'])
      expect(isPrivateAddress(ip), ip).toBe(true)
    for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700::1111', '::ffff:5db8:d822', '2002:5db8:d822::1']) expect(isPrivateAddress(ip), ip).toBe(false)
  })
  it('refuses private hosts in links before any connection', async () => {
    const { fetchPublicText } = await import('@/server/publicFetch')
    for (const u of ['http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]:3000/', 'http://localhost:3000/', 'http://router.home/', 'file:///etc/passwd', 'http://user:pw@example.com/'])
      await expect(fetchPublicText(u), u).rejects.toMatchObject({ status: 400 })
  })
})
