'use client'
// A nutrition table that never hides the difference between known, estimated and missing.
import type { NutrientCode, NutrientFlags, NutrientMap } from '@/lib/nutrients/registry'
import { NUTRIENTS } from '@/lib/nutrients/registry'
import type { MessageKey } from '@/i18n'
import { useApp } from './AppProvider'

const FLAG_KEY: Record<string, MessageKey> = {
  trace: 'food.trace',
  derived: 'food.derived',
  calculated: 'food.calculated',
  estimated: 'food.estimated',
  partial: 'food.partial',
}

export function flagLabel(t: (k: MessageKey) => string, flag: string | undefined) {
  return flag && FLAG_KEY[flag] ? t(FLAG_KEY[flag]) : null
}

/** what belongs under carbs and under fat, shown right below its macro and indented (#13) */
const CARB_PARTS: NutrientCode[] = ['fibre', 'sugars', 'starch']
const FAT_PARTS: NutrientCode[] = ['saturated_fat', 'monounsaturated_fat', 'polyunsaturated_fat', 'trans_fat', 'omega3_ala', 'omega3_epa', 'omega3_dha']
const INDENT = new Set<NutrientCode>([...CARB_PARTS, ...FAT_PARTS])

/** The registry order, with each macro's parts moved directly below it. */
export function displayOrder(codes: NutrientCode[]): NutrientCode[] {
  const rest = codes.filter((c) => !INDENT.has(c))
  const out: NutrientCode[] = []
  for (const c of rest) {
    out.push(c)
    if (c === 'carbohydrate') out.push(...CARB_PARTS.filter((p) => codes.includes(p)))
    if (c === 'fat') out.push(...FAT_PARTS.filter((p) => codes.includes(p)))
  }
  // parts whose macro is not in the list still show, at the end
  for (const c of codes) if (!out.includes(c)) out.push(c)
  return out
}

export function NutrientRows({ nutrients, flags = {}, codes, showMissing = true }: { nutrients: NutrientMap; flags?: NutrientFlags; codes?: NutrientCode[]; showMissing?: boolean }) {
  const { t, fmt } = useApp()
  const list = displayOrder((codes ?? NUTRIENTS.map((n) => n.code as NutrientCode)).filter((c) => c !== 'water'))
  const known = list.filter((c) => nutrients[c] !== undefined)
  const missingCore = list.filter((c) => nutrients[c] === undefined && NUTRIENTS.find((n) => n.code === c && 'core' in n && n.core))
  return (
    <div>
      <dl className="text-[0.9375rem]">
        {known.map((c) => {
          const flag = flagLabel(t, flags[c])
          return (
            <div key={c} className="flex justify-between gap-3 py-[7px] hair">
              <dt className={INDENT.has(c) ? 'ps-3 muted' : ''}>{t(`nutrient.${c}` as MessageKey)}</dt>
              <dd className="num text-end">
                {flags[c] === 'trace' ? <span className="muted">{t('food.trace')}</span> : fmt.nutrient(c, nutrients[c]!)}
                {flag && flags[c] !== 'trace' && <span className={'ms-2 tag ' + (flags[c] === 'partial' ? 'warn' : 'info')}>{flag}</span>}
              </dd>
            </div>
          )
        })}
      </dl>
      {showMissing && missingCore.length > 0 && (
        <p className="small miss mt-2">{t('food.missingValues', { list: missingCore.map((c) => t(`nutrient.${c}` as MessageKey)).join(', ') })}</p>
      )}
    </div>
  )
}
