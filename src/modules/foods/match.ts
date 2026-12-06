// "2 eggs", "160 g rolled oats", "a banana": one line of text to a food from the catalogue with an
// amount that food understands. Shared by recipe links and "describe your meal". No AI involved:
// the same search people use, so results are as good (and as fast) as typing it in.
import type { Db } from '@/db'
import { nutrientsFor } from '@/lib/nutrients/calc'
import { parseIngredientLine } from '@/lib/import/recipe'
import { basisFromSnapshot, snapshotFromFood } from '../diary/snapshot'
import { foodDto, searchFoods, type SearchInput } from './service'

// On a plate these are cooked; "150 g rice" in a described meal is never 150 g of dry rice.
const EATEN_COOKED = /\b(rice|reis|pasta|spaghetti|noodles?|nudeln|teigwaren|quinoa|couscous|bulgur|lentils?|linsen|beans|bohnen|potato(es)?|kartoffeln?|barley|millet)\b/i
const SAYS_RAW = /\b(raw|dry|dried|uncooked|roh|trocken|ungekocht)\b/i

/** `plate`: the line describes food as eaten (describe your meal), not a recipe ingredient. */
export async function matchLine(db: Db, userId: string, line: string, opts: { plate?: boolean; locale?: string } = {}) {
  const p = parseIngredientLine(line)
  const find = async (q: string) => (q.length >= 2 ? (await searchFoods(db, userId, { q, page: 1, pageSize: 1, complete: false } as SearchInput, opts.locale)).items[0] : undefined)
  const cookedFirst = opts.plate && EATEN_COOKED.test(p.food) && !SAYS_RAW.test(line)
  const hit = (cookedFirst ? await find(`${p.food} cooked`) : undefined) ?? (await find(p.food))
  let amount: number | null = null
  let unit = 'g'
  if (hit && p.amount !== null) {
    const basis = basisFromSnapshot(snapshotFromFood(hit))
    const fits = (u: string, a: number) => {
      try {
        nutrientsFor(basis, { amount: a, unit: u })
        return true
      } catch {
        return false
      }
    }
    // "3 eggs": a count means the food's own piece, if it has one that is not a generic portion
    const piece = hit.servings.find((s) => !/reference serving/i.test(s.label))
    if (p.unit && fits(p.unit, p.amount)) [amount, unit] = [p.amount, p.unit]
    else if (!p.unit && piece && fits(`serving:${piece.id}`, p.amount)) [amount, unit] = [p.amount, `serving:${piece.id}`]
    else if (!p.unit && hit.basisUnit === 'serving' && hit.servings[0]) [amount, unit] = [p.amount, `serving:${hit.servings[0].id}`]
  }
  return { line, query: p.food, food: hit ? foodDto(hit) : null, amount, unit }
}

/** "2 eggs, a banana and 200 g skyr" -> ["2 eggs", "a banana", "200 g skyr"] (and the same words in the other app languages). */
// "com" is Portuguese for "with" but also unaccented Vietnamese "cơm" (rice), so Vietnamese gets its own list
const SEPARATOR = /\n|;|,(?!\d)|\s+(?:and|und|with|mit|plus|et|avec|e|con|y|com|và|với|\+|&)\s+/i
const SEPARATOR_VI = /\n|;|,(?!\d)|\s+(?:and|with|plus|và|với|\+|&)\s+/i
export function splitMeal(text: string, locale?: string): string[] {
  return text
    .split(locale === 'vi' ? SEPARATOR_VI : SEPARATOR)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 20)
}
