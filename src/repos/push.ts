// Push subscriptions, and the reads the reminder loops make (who turned which reminder on, what
// was logged today).
import { and, between, count, eq, inArray, isNotNull, ne, sum } from 'drizzle-orm'
import type { UserSettings } from '@/db/schema'
import type { RepoCtx } from '.'

/** The reminders that live in users.settings as { enabled: true, … } or as a plain true. */
export type ReminderFlag = 'waterReminders' | 'fasting' | 'logReminder' | 'proteinNudge' | 'weighInReminder' | 'supplementReminders' | 'weeklySummary'
const NESTED: ReminderFlag[] = ['waterReminders', 'fasting', 'logReminder', 'proteinNudge', 'weighInReminder']

export function pushRepo({ db, dialect, t }: RepoCtx) {
  const s = t.pushSubscriptions
  const u = t.users
  const d = t.diaryEntries
  const reminderOn = (flag: ReminderFlag) => {
    const on = NESTED.includes(flag) ? dialect.jsonIsTrue(u.settings, flag, 'enabled') : dialect.jsonIsTrue(u.settings, flag)
    return flag === 'fasting' ? and(on, isNotNull(dialect.jsonText(u.settings, 'fasting', 'startedAt'))) : on
  }
  return {
    subscribe: (v: { userId: string; endpoint: string; p256dh: string; auth: string; userAgent: string | null }) =>
      dialect.upsert(db, s, v, { target: s.endpoint, set: { userId: v.userId, p256dh: v.p256dh, auth: v.auth } }),
    async unsubscribe(userId: string, endpoint: string) {
      await db.delete(s).where(and(eq(s.userId, userId), eq(s.endpoint, endpoint)))
    },
    async count(userId: string): Promise<number> {
      const [r] = await db.select({ n: count() }).from(s).where(eq(s.userId, userId))
      return Number(r?.n ?? 0)
    },
    subscriptions: (userId: string) => db.select().from(s).where(eq(s.userId, userId)),
    async removeSubscriptions(ids: string[]) {
      if (ids.length) await db.delete(s).where(inArray(s.id, ids))
    },
    async settingsOf(userId: string): Promise<UserSettings | null> {
      const [r] = await db.select({ settings: u.settings }).from(u).where(eq(u.id, userId))
      return r?.settings ?? null
    },
    async setTimezone(user: { id: string; settings: UserSettings }, timezone: string) {
      await db.update(u).set({ settings: { ...user.settings, timezone } }).where(eq(u.id, user.id))
    },
    /** Everyone who turned the reminder on (for the fast: who also has one running). */
    usersWith: (flag: ReminderFlag) => db.select({ id: u.id, locale: u.locale, settings: u.settings, unitSystem: u.unitSystem }).from(u).where(reminderOn(flag)),
    /** The same, as whole user rows (the supplement stack needs the user). */
    fullUsersWith: (flag: ReminderFlag) => db.select().from(u).where(reminderOn(flag)),
    dayEntries: (userId: string, date: string) =>
      db
        .select({ mealSlot: d.mealSlot, name: d.name, snapshot: d.snapshot, amount: d.amount, unit: d.unit, equivalentQuantity: d.equivalentQuantity, equivalentUnit: d.equivalentUnit, nutrients: d.nutrients })
        .from(d)
        .where(and(eq(d.userId, userId), eq(d.date, date))),
    async anyEntry(userId: string, date: string): Promise<boolean> {
      const [r] = await db.select({ id: d.id }).from(d).where(and(eq(d.userId, userId), eq(d.date, date))).limit(1)
      return !!r
    },
    /** The day's food (not drinks): the nutrients of each entry. */
    foodNutrients: (userId: string, date: string, drinksSlot: string) =>
      db.select({ nutrients: d.nutrients }).from(d).where(and(eq(d.userId, userId), eq(d.date, date), ne(d.mealSlot, drinksSlot))),
    async anyWeight(userId: string, date: string): Promise<boolean> {
      const w = t.bodyWeights
      const [r] = await db.select({ id: w.id }).from(w).where(and(eq(w.userId, userId), eq(w.date, date))).limit(1)
      return !!r
    },
    /** Energy and protein per logged day between from and to (inclusive). */
    async dailyTotals(userId: string, from: string, to: string): Promise<{ date: string; kcal: number | null; protein: number | null }[]> {
      const rows = await db
        .select({ date: d.date, kcal: sum(dialect.jsonNum(d.nutrients, 'energy')), protein: sum(dialect.jsonNum(d.nutrients, 'protein')) })
        .from(d)
        .where(and(eq(d.userId, userId), between(d.date, from, to)))
        .groupBy(d.date)
      return rows.map((r) => ({ date: r.date, kcal: r.kcal == null ? null : Number(r.kcal), protein: r.protein == null ? null : Number(r.protein) }))
    },
  }
}
