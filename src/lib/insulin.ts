// Insulin log: the kinds of dose and the day totals. Shared by the server and the app; nothing here
// computes or suggests a dose.

export const INSULIN_KINDS = ['bolus', 'basal', 'mixed', 'correction'] as const
export type InsulinKind = (typeof INSULIN_KINDS)[number]

export interface InsulinDose {
  id: string
  date: string
  takenAt: string
  units: number
  kind: InsulinKind
  insulin: string | null
  glucose: number | null
  note: string | null
  /** 'health': read from Apple Health, not logged here */
  source: 'manual' | 'health'
}

export interface InsulinDay {
  date: string
  total: number
  byKind: Partial<Record<InsulinKind, number>>
  doses: InsulinDose[]
}

const round = (v: number) => Math.round(v * 100) / 100

/** Doses grouped per day, newest day first and the latest dose first within a day, with the units added up. */
export function insulinDays(doses: InsulinDose[]): InsulinDay[] {
  const days = new Map<string, InsulinDay>()
  for (const d of doses) {
    const day = days.get(d.date) ?? { date: d.date, total: 0, byKind: {}, doses: [] }
    day.total = round(day.total + d.units)
    day.byKind[d.kind] = round((day.byKind[d.kind] ?? 0) + d.units)
    day.doses.push(d)
    days.set(d.date, day)
  }
  const out = [...days.values()].sort((a, b) => b.date.localeCompare(a.date))
  for (const day of out) day.doses.sort((a, b) => b.takenAt.localeCompare(a.takenAt))
  return out
}
