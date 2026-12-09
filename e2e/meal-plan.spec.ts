// Meal plan: yesterday's breakfast planned for every day from its meal menu, then ticked off on Today.
import { expect, test } from '@playwright/test'

const iso = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test('plan a meal and tick it off', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `plan-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Plan' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true, gettingStartedDone: true } } })
  await page.request.post('/api/v1/diary/entries', { data: { date: iso(-1), mealSlot: 'breakfast', custom: { name: 'Overnight oats', nutrients: { energy: 420, protein: 22 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })

  await page.goto(`/?date=${iso(-1)}`)
  await page.locator('section[aria-label="Breakfast"]').getByRole('button', { name: 'More' }).click()
  const sheet = page.getByRole('dialog')
  for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
    const chip = sheet.getByRole('button', { name: d, exact: true })
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click()
  }
  await sheet.locator('#meal-name').fill('Usual breakfast')
  await sheet.getByRole('button', { name: 'Plan it' }).click()
  await expect(page.getByText('Planned. It shows up on Today on its days.')).toBeVisible()

  await page.goto('/')
  const tick = page.getByRole('button', { name: 'Eaten: log Usual breakfast' })
  await expect(tick).toBeVisible()
  await tick.click()
  await expect(page.getByText('Usual breakfast logged')).toBeVisible()
  await expect(tick).toHaveCount(0)
  await expect(page.locator('section[aria-label="Breakfast"]').getByRole('button', { name: /Overnight oats/ })).toBeVisible()

  await page.goto('/settings/plan')
  await expect(page.getByText('Breakfast · every day')).toBeVisible()
})
