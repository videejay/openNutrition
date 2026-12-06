import { deleteDose, dosePatchSchema, updateDose } from '@/modules/insulin/service'
import { withUser, type Params } from '@/server/api'
import { body, json, route } from '@/server/http'

export const PATCH = route<Params<{ id: string }>>(async (req, { params }) => {
  const { db, user } = await withUser(req)
  return json({ item: await updateDose(db, user.id, (await params).id, await body(req, dosePatchSchema)) })
})

export const DELETE = route<Params<{ id: string }>>(async (req, { params }) => {
  const { db, user } = await withUser(req)
  await deleteDose(db, user.id, (await params).id)
  return json({ ok: true })
})
