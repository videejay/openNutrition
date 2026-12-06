import { contributionSchema, deleteContribution, foodDto, getFood, updateContribution } from '@/modules/foods/service'
import { withUser, type Params } from '@/server/api'
import { body, json, route } from '@/server/http'

export const GET = route<Params<{ id: string }>>(async (req, { params }) => {
  const { db, user } = await withUser(req)
  const { id } = await params
  return json({ food: foodDto(await getFood(db, user.id, id)) })
})

/** Change a product you added (an admin may change any added product). */
export const PUT = route<Params<{ id: string }>>(async (req, { params }) => {
  const { db, user } = await withUser(req)
  const { id } = await params
  return json({ food: foodDto(await updateContribution(db, user, id, await body(req, contributionSchema))) })
})

export const DELETE = route<Params<{ id: string }>>(async (req, { params }) => {
  const { db, user } = await withUser(req)
  await deleteContribution(db, user, (await params).id)
  return json({ ok: true })
})
