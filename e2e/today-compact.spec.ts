// Today made shorter (drakwen): goals next to the rings (the default; can be switched off), and the supplements
// card folds to one line, remembered on the device.
import { expect, test } from '@playwright/test'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

test('compact overview and a foldable supplements card', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `compact-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Compact' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  const today = iso(new Date())
  await page.request.put('/api/v1/me/targets', { data: { effectiveFrom: today, targets: { energy: 2400, protein: 150, carbohydrate: 260, fat: 75 } } })
  await page.request.post('/api/v1/diary/entries', { data: { date: today, mealSlot: 'breakfast', custom: { name: 'Porridge', nutrients: { energy: 600, protein: 30, carbohydrate: 80, fat: 15 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
  const sup = await page.request.post('/api/v1/supplements', { data: { brand: 'Acme', name: 'Creatine', category: 'other', form: 'powder', servingQuantity: 5, servingUnit: 'g', ingredients: [] } })
  expect(sup.status()).toBeLessThan(300)
  const all = [0, 1, 2, 3, 4, 5, 6]
  await page.request.post('/api/v1/stack', { data: { supplementId: (await sup.json()).supplement.id, schedule: { times: ['08:00', '20:00'], days: all, servings: 1 } } })

  // switched off: the goals in the grid under the rings, as before 0.3.3
  expect((await page.request.patch('/api/v1/me', { data: { settings: { overview: { tiles: [], compact: false } } } })).ok()).toBe(true)
  await page.goto('/')
  await expect(page.locator('.ov-stats .ov-stat')).toHaveCount(3)
  await expect(page.locator('.ov-side')).toHaveCount(0)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/today-usual.png` })

  // compact, the default: energy, protein, carbs and fat beside the rings, no grid and no fat bar below
  expect((await page.request.patch('/api/v1/me', { data: { settings: { overview: null } } })).ok()).toBe(true)
  await page.goto('/')
  await expect(page.locator('.ov-side .ov-stat')).toHaveCount(4)
  await expect(page.locator('.ov-stats')).toHaveCount(0)
  await expect(page.locator('.ov-side')).toContainText('600')
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/today-compact.png` })

  // supplements fold to one line and stay folded after a reload
  const head = page.getByRole('button', { name: /Supplements today/ })
  await expect(head).toContainText('0 of 2')
  await expect(page.getByRole('button', { name: 'Take' }).first()).toBeVisible()
  await head.click()
  await expect(head).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: 'Take' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: /Supplements today/ })).toHaveAttribute('aria-expanded', 'false')
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/today-folded.png`, fullPage: true })
})
