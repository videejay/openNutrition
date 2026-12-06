// Insulin log (optional, settings.insulin): doses as the person logged them. A record only; nothing
// here calculates, checks or suggests a dose.
import { z } from 'zod'
import type { Db } from '@/db'
import type { insulinDoses } from '@/db/schema'
import { repos } from '@/db/store'
import { INSULIN_KINDS, type InsulinDose } from '@/lib/insulin'
import { notFound } from '@/server/http'

const fields = {
  date: z.iso.date(),
  takenAt: z.iso.datetime({ offset: true }),
  /** up to 2 decimals (pens dose in 0.5 units, pumps finer) */
  units: z.number().positive().max(300).transform((v) => Math.round(v * 100) / 100),
  kind: z.enum(INSULIN_KINDS),
  insulin: z.string().trim().max(60).nullable().optional().transform((v) => v || null),
  /** mg/dL */
  glucose: z.number().min(10).max(1000).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional().transform((v) => v || null),
}

export const doseSchema = z.object(fields)
export const dosePatchSchema = z.object(fields).partial().refine((p) => Object.keys(p).length > 0, 'Nothing to change')

const dto = (r: typeof insulinDoses.$inferSelect): InsulinDose => ({
  id: r.id,
  date: r.date,
  takenAt: r.takenAt.toISOString(),
  units: r.units,
  kind: r.kind,
  insulin: r.insulin,
  glucose: r.glucose,
  note: r.note,
  source: r.source,
})

export async function listDoses(db: Db, userId: string, from: string, to: string): Promise<InsulinDose[]> {
  return (await repos(db).insulin.between(userId, from, to)).map(dto)
}

export async function addDose(db: Db, userId: string, input: z.infer<typeof doseSchema>): Promise<InsulinDose> {
  return dto(await repos(db).insulin.add({ userId, ...input, takenAt: new Date(input.takenAt), glucose: input.glucose ?? null }))
}

export async function updateDose(db: Db, userId: string, id: string, input: z.infer<typeof dosePatchSchema>): Promise<InsulinDose> {
  if (!z.uuid().safeParse(id).success) throw notFound('dose')
  const { takenAt, ...rest } = input
  const row = await repos(db).insulin.update(userId, id, { ...rest, ...(takenAt ? { takenAt: new Date(takenAt) } : {}) })
  if (!row) throw notFound('dose')
  return dto(row)
}

export async function deleteDose(db: Db, userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound('dose')
  if (!(await repos(db).insulin.remove(userId, id))) throw notFound('dose')
}

/**
 * Doses read from Apple Health on the phone (lib/client/healthSync.ts): each sample once, by its id
 * there. A dose with that id already here (read before, or deleted after it was read) is left alone.
 */
export const healthDosesSchema = z.object({
  items: z
    .array(
      z.object({
        externalId: z.string().trim().min(1).max(100),
        date: z.iso.date(),
        takenAt: z.iso.datetime({ offset: true }),
        units: fields.units,
        kind: z.enum(INSULIN_KINDS),
      }),
    )
    .max(2000),
})

export async function addHealthDoses(db: Db, userId: string, input: z.infer<typeof healthDosesSchema>): Promise<{ added: number }> {
  const added = await repos(db).insulin.addFromHealth(
    userId,
    input.items.map((i) => ({ date: i.date, takenAt: new Date(i.takenAt), units: i.units, kind: i.kind, externalId: i.externalId })),
  )
  return { added }
}
