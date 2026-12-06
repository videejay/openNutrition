'use client'
// "How your numbers are calculated": every formula the app uses, filled in with this person's own
// values, and where each one comes from. Nothing here is a setting; it explains the settings.
import { useApp } from '@/components/AppProvider'
import { Header, Row, Section } from '@/components/ui'
import { useApi } from '@/lib/client/api'
import { localISO } from '@/lib/client/format'
import { suggestTargets } from '@/lib/targets'
import type { Targets } from '@/lib/client/types'

interface CheckIn {
  ready: boolean
  trendKg: number | null
  estimate: { tdee: number; prior: number; confidence: number }
  pace: { kgPerWeek: number; reached: boolean; pctPerWeek?: number; taper?: number; fullKgPerWeek?: number }
}

const PROTEIN_PER_KG = { lose: 2.0, maintain: 1.6, gain: 1.8, recomp: 2.0 } as const
const EVERYDAY = { sitting: 1.25, mixed: 1.4, active: 1.6 } as const

// the papers and tables behind the numbers; citations stay as published
const SOURCES: { what: 'rest' | 'kcalPerKg' | 'pace' | 'protein' | 'perMeal' | 'fibre' | 'water' | 'refs'; cite: string; href?: string }[] = [
  { what: 'rest', cite: 'Mifflin MD, St Jeor ST, et al. A new predictive equation for resting energy expenditure in healthy individuals. Am J Clin Nutr. 1990;51(2):241-247.' },
  { what: 'kcalPerKg', cite: 'Hall KD. What is the required energy deficit per unit weight loss? Int J Obes. 2008;32(3):573-576.' },
  { what: 'pace', cite: 'Garthe I, Raastad T, et al. Effect of two different weight-loss rates on body composition and strength and power-related performance in elite athletes. Int J Sport Nutr Exerc Metab. 2011;21(2):97-104.' },
  { what: 'pace', cite: 'Helms ER, Aragon AA, Fitschen PJ. Evidence-based recommendations for natural bodybuilding contest preparation: nutrition and supplementation. J Int Soc Sports Nutr. 2014;11:20.' },
  { what: 'protein', cite: 'Morton RW, Murphy KT, et al. A systematic review, meta-analysis and meta-regression of the effect of protein supplementation on resistance training-induced gains in muscle mass and strength in healthy adults. Br J Sports Med. 2018;52(6):376-384.' },
  { what: 'perMeal', cite: 'Schoenfeld BJ, Aragon AA. How much protein can the body use in a single meal for muscle-building? J Int Soc Sports Nutr. 2018;15:10.' },
  { what: 'fibre', cite: 'Institute of Medicine. Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty Acids, Cholesterol, Protein, and Amino Acids. National Academies Press; 2005.' },
  { what: 'water', cite: 'EFSA Panel on Dietetic Products, Nutrition and Allergies. Scientific Opinion on Dietary Reference Values for water. EFSA Journal. 2010;8(3):1459.' },
  { what: 'refs', cite: 'National Institutes of Health, Office of Dietary Supplements. Nutrient Recommendations and Databases (Dietary Reference Intakes).', href: 'https://ods.od.nih.gov/HealthInformation/nutrientrecommendations.aspx' },
]

export default function HowPage() {
  const { t, fmt, user } = useApp()
  const today = localISO()
  const ci = useApi<CheckIn>(`/api/v1/checkin?date=${today}`)
  const tg = useApi<{ current: Targets | null; base?: Targets | null }>('/api/v1/me/targets')
  const p = user.settings.profile
  const kg = ci.data?.trendKg ?? null
  const year = Number(today.slice(0, 4))
  const sug = p && kg ? suggestTargets({ ...p, weightKg: kg }, year) : null
  const n = (v: number, d = 0) => fmt.num(v, d)
  const kcal = (v: number) => `${fmt.energyNum(v)} ${fmt.energyUnit}`
  const targets = tg.data?.base ?? tg.data?.current ?? null
  const sex = p ? (p.sex === 'other' && p.calcAs ? p.calcAs : p.sex) : null
  const sexTerm = sex === 'male' ? 5 : sex === 'female' ? -161 : -78
  const factor = p ? Math.min(2.1, EVERYDAY[p.everyday] + 0.05 * Math.min(7, Math.max(0, p.trainingDays))) : null
  const pace = ci.data?.pace
  const perKg = user.settings.macroPerKg
  const measured = ci.data?.ready ? ci.data.estimate : null

  return (
    <>
      <Header title={t('how.title')} back={{ label: t('settings.targets'), to: '/settings/targets' }} />
      <p className="muted mb-4 px-1">{t('how.intro')}</p>

      <Section title={t('how.rest')} footer={p?.restingKcal ? t('how.restMeasured') : t('how.restNote')}>
        {p?.restingKcal && sug ? (
          <div className="lrow !block"><p className="how-v num"><b>{kcal(sug.bmr)}</b></p></div>
        ) : (
        <div className="lrow !block">
          <p className="how-f num">10 × kg + 6.25 × cm − 5 × {t('how.age')} {sexTerm < 0 ? '−' : '+'} {Math.abs(sexTerm)}</p>
          {p && kg && sug ? (
            <p className="how-v num">
              10 × {n(kg, 1)} + 6.25 × {n(p.heightCm)} − 5 × {Math.min(100, Math.max(14, year - p.birthYear))} {sexTerm < 0 ? '−' : '+'} {Math.abs(sexTerm)} = <b>{kcal(sug.bmr)}</b>
            </p>
          ) : (
            <p className="small muted mt-1">{t('how.needProfile')}</p>
          )}
        </div>
        )}
      </Section>

      <Section title={t('how.day')} footer={t('how.dayNote')}>
        <div className="lrow !block">
          <p className="how-f">{t('how.dayFormula')}</p>
          {sug && factor && <p className="how-v num">{kcal(sug.bmr)} × {n(factor, 2)} = <b>{kcal(sug.tdee)}</b></p>}
        </div>
        <div className="lrow !block">
          <p className="how-f">{t('how.measured')}</p>
          <p className="how-v num">
            {measured ? <>{t('how.measuredNow')} <b>{kcal(measured.tdee)}</b> · {t('how.confidence', { pct: Math.round(measured.confidence * 100) })}</> : <span className="muted">{t('how.measuredWait')}</span>}
          </p>
        </div>
      </Section>

      <Section title={t('how.goal')} footer={t('how.goalNote')}>
        <div className="lrow !block">
          <p className="how-f">{t('how.goalFormula')}</p>
          {pace && pace.kgPerWeek !== 0 && (
            <p className="how-v num">
              {n(pace.kgPerWeek, 2)} kg × 7 700 ÷ 7 = <b>{pace.kgPerWeek > 0 ? '+' : '−'}{kcal(Math.abs(Math.round((pace.kgPerWeek * 7700) / 7)))}</b> {t('how.perDay')}
            </p>
          )}
          {pace?.reached && <p className="how-v">{t('checkin.reached')}</p>}
        </div>
        <div className="lrow !block">
          <p className="how-f">{t('how.taper')}</p>
          {pace?.taper !== undefined && pace.fullKgPerWeek !== undefined && (
            <p className="how-v num">{t('how.taperNow', { full: n(Math.abs(pace.fullKgPerWeek), 2), now: n(Math.abs(pace.kgPerWeek), 2) })}</p>
          )}
        </div>
      </Section>

      <Section title={t('how.macros')} footer={t('how.macrosNote')}>
        <div className="lrow !block">
          <p className="how-f">{perKg ? t('how.macrosPerKg') : t('how.macrosDefault')}</p>
          {kg && (perKg?.protein || p) && (
            <p className="how-v num">
              {t('nutrient.protein')}: {n(perKg?.protein ?? PROTEIN_PER_KG[p!.goal], 1)} g × {n(kg, 1)} kg = <b>{n(Math.round(((perKg?.protein ?? PROTEIN_PER_KG[p!.goal]) * kg) / 5) * 5)} g</b>
            </p>
          )}
          {targets?.energy !== undefined && targets.protein !== undefined && targets.fat !== undefined && (
            <p className="how-v num">
              {t('nutrient.carbohydrate')}: ({n(targets.energy)} kcal − {n(targets.protein)} × 4 − {n(targets.fat)} × 9) ÷ 4 = <b>{n(Math.max(0, Math.round((targets.energy - targets.protein * 4 - targets.fat * 9) / 4)))} g</b>
            </p>
          )}
        </div>
        <div className="lrow !block">
          <p className="how-f">{t('how.fibreWater')}</p>
        </div>
      </Section>

      <Section title={t('how.training')}>
        <div className="lrow !block"><p className="how-f">{t('how.trainingText')}</p></div>
      </Section>

      <Section title={t('how.refs')}>
        <div className="lrow !block"><p className="how-f">{t('how.refsText')}</p></div>
        <Row icon="leaf" tint="var(--green)" title={t('nutr.title')} chevron href="/nutrients" />
      </Section>

      <Section title={t('how.sources')} footer={t('how.disclaimer')}>
        {SOURCES.map((s, i) => (
          <div key={i} className="lrow !block">
            <p className="small dim">{t(`how.src.${s.what}`)}</p>
            <p className="small mt-0.5">{s.href ? <a className="text-acc-ink" href={s.href} target="_blank" rel="noreferrer noopener">{s.cite}</a> : s.cite}</p>
          </div>
        ))}
      </Section>
    </>
  )
}
