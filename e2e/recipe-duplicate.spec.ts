// Duplicate a recipe: the copy starts from it, can be changed, and leaves the original alone.
import { expect, test } from '@playwright/test'

test('duplicate a recipe', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `dup-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Copier' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  const food = async (name: string) => (await (await page.request.post('/api/v1/foods', { data: { name, basisUnit: 'g', nutrients: { energy: 200 } } })).json()).food.id as string
  const made = await page.request.post('/api/v1/recipes', { data: { name: 'Sunday ragu', servings: 4, ingredients: [{ foodId: await food('Ragu beef'), amount: 300, unit: 'g' }, { foodId: await food('Ragu tomato'), amount: 200, unit: 'g' }] } })
  expect(made.status()).toBe(201)
  const id = (await made.json()).recipe.id as string

  await page.goto(`/recipes/${id}`)
  await page.getByRole('button', { name: 'Duplicate' }).click()
  await expect(page).toHaveURL(/\/recipes\/new\?copy=/)
  await expect(page.locator('#r-name')).toHaveValue('Sunday ragu (copy)')
  await expect(page.locator('#r-serv')).toHaveValue('4')
  await expect(page.getByText('Ragu beef')).toBeVisible()
  await expect(page.getByText('Ragu tomato')).toBeVisible()
  // nothing is saved until Save
  expect((await (await page.request.get('/api/v1/recipes')).json()).items).toHaveLength(1)
  await page.locator('#r-name').fill('Weekday ragu')
  await page.getByRole('button', { name: 'Save' }).click()

  await expect.poll(async () => (await (await page.request.get('/api/v1/recipes')).json()).items.map((x: { name: string; servings: number; ingredients: { amount: number }[] }) => [x.name, x.servings, x.ingredients.map((i) => i.amount)]).sort()).toEqual([
    ['Sunday ragu', 4, [300, 200]],
    ['Weekday ragu', 4, [300, 200]],
  ])
})

test('Duplicate under Log when a recipe is opened in the list', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `dups-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Sheet' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  const food = (await (await page.request.post('/api/v1/foods', { data: { name: 'Sheet rice', basisUnit: 'g', nutrients: { energy: 130 } } })).json()).food.id as string
  await page.request.post('/api/v1/recipes', { data: { name: 'Sheet risotto', servings: 2, ingredients: [{ foodId: food, amount: 200, unit: 'g' }] } })
  await page.goto('/foods')
  await page.getByRole('radio', { name: 'Recipes' }).click()
  await page.getByRole('button', { name: /^Sheet risotto/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: /^Log/ })).toBeVisible()
  await dialog.getByRole('link', { name: 'Duplicate' }).click()
  await expect(page).toHaveURL(/\/recipes\/new\?copy=/)
  await expect(page.locator('#r-name')).toHaveValue('Sheet risotto (copy)')

  // a long name keeps the marker, and an ingredient whose food is gone is shown instead of dropping out
  const gone = (await (await page.request.post('/api/v1/foods', { data: { name: 'Gone saffron', basisUnit: 'g', nutrients: { energy: 300 } } })).json()).food.id as string
  const long = await page.request.post('/api/v1/recipes', { data: { name: `${'x'.repeat(112)}🍕yyyy`, servings: 2, ingredients: [{ foodId: food, amount: 200, unit: 'g' }, { foodId: gone, amount: 5, unit: 'g' }] } })
  expect(long.status()).toBe(201)
  expect((await page.request.delete(`/api/v1/foods/${gone}`)).ok()).toBe(true)
  await page.goto(`/recipes/new?copy=${(await long.json()).recipe.id}`)
  await expect(page.locator('#r-name')).toHaveValue(`${'x'.repeat(112)} (copy)`)
  await expect(page.getByText('Not matched yet')).toBeVisible()
  await expect(page.getByText('5 g Gone saffron')).toBeVisible()
  // its replacement takes the same quantity
  await page.request.post('/api/v1/foods', { data: { name: 'Gone saffron spare', basisUnit: 'g', nutrients: { energy: 310 } } })
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Gone saffron spare/ }).click()
  await expect(page.getByRole('textbox', { name: 'Amount' }).last()).toHaveValue('5')
})
