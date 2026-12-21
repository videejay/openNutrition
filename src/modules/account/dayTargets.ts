// Server side of training-day targets: one resolver per request that knows which days are training
// days (weekdays, or openGym's done workouts and plan, then any day swapped by hand) and adjusts
// that day's targets.
import { z } from 'zod'
import type { Db } from '@/db'
import type { MacroTargets } from '@/db/schema'
import { repos } from '@/db/store'
import { adjustForDay, isTrainingDay, setDaySwap, swappedDay, trainingPerWeek, type DayTargetsConf } from '@/lib/dayTargets'
import { HttpError } from '@/server/http'
import type { User } from '@/server/session'

export type DayResolver = (t: MacroTargets | null, date: string) => { targets: MacroTargets | null; delta: number; training: boolean | null; swapped: boolean }

type OpenGymDays = { done: Set<string>; plan: Record<string, string> } | null

/** openGym's done workouts and plan, when the training days follow openGym and it is linked. */
async function openGymDays(db: Db, userId: string, conf: DayTargetsConf): Promise<OpenGymDays> {
  if (conf.source !== 'opengym') return null
  const link = await repos(db).account.opengymTraining(userId)
  return link ? { done: new Set(link.workouts.map((w) => w.d)), plan: link.plan } : null
}

export async function dayTargetsResolver(db: Db, user: User): Promise<DayResolver> {
  const conf = user.settings.dayTargets
  if (!conf?.enabled) return (t) => ({ targets: t, delta: 0, training: null, swapped: false })
  const og = await openGymDays(db, user.id, conf)
  // per week stays the schedule's, swaps or not (see swappedDay in lib/dayTargets.ts)
  const perWeek = trainingPerWeek(conf, og, user.settings.profile?.trainingDays ?? 3)
  const swaps = user.settings.daySwaps ?? {}
  return (t, date) => {
    const scheduled = isTrainingDay(conf, date, og)
    const training = swappedDay(scheduled, swaps[date])
    return { ...adjustForDay(t, conf, training, perWeek, date), training, swapped: training !== scheduled }
  }
}

export const daySwapSchema = z.object({ date: z.iso.date(), kind: z.enum(['train', 'rest']).nullable() })

/** Swap one day to a training or rest day, or back to the schedule (kind null). */
export async function swapDay(db: Db, user: User, input: z.infer<typeof daySwapSchema>): Promise<{ training: boolean; swapped: boolean }> {
  const conf = user.settings.dayTargets
  if (!conf?.enabled || conf.source === 'custom') throw new HttpError(409, 'no_schedule', 'Training days are off or follow your own week')
  const scheduled = isTrainingDay(conf, input.date, await openGymDays(db, user.id, conf)) === true
  const daySwaps = setDaySwap(user.settings.daySwaps, input.date, input.kind, scheduled)
  await repos(db).account.updateUser(user.id, { settings: { ...user.settings, daySwaps }, updatedAt: new Date() })
  const training = swappedDay(scheduled, daySwaps[input.date]) === true
  return { training, swapped: training !== scheduled }
}
