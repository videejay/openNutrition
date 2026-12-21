// Add food shows what is left of the day's targets, so logging needs no trip back to Today.
import { expect, test } from '@playwright/test'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

test('add food: what is left of the day, and over in orange', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `left-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Left' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  const today = iso(new Date())
  await page.request.put('/api/v1/me/targets', { data: { effectiveFrom: today, targets: { energy: 2000, protein: 120, carbohydrate: 200, fat: 60 } } })
  await page.request.post('/api/v1/diary/entries', { data: { date: today, mealSlot: 'breakfast', custom: { name: 'Big brunch', nutrients: { energy: 1500, protein: 30, carbohydrate: 150, fat: 70 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
  await page.goto(`/add?date=${today}&meal=lunch`)
  const left = page.locator('.add-left')
  await expect(left).toContainText('Left')
  await expect(left).toContainText('500 kcal')
  await expect(left).toContainText('P 90 g')
  await expect(left).toContainText('C 50 g')
  await expect(left.locator('.over')).toHaveText('F +10 g')
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/add-left.png` })
})
