// Tapping an amount selects it, so the first digit replaces the old number instead of landing after it.
import { expect, test } from '@playwright/test'

test('a tapped number field is selected: typing replaces it, and leaving it alone loses nothing', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `num-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Typist' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  await page.goto('/recipes/new')
  const servings = page.locator('#r-serv')
  await expect(servings).toHaveValue('2')
  await servings.click()
  await page.keyboard.type('5')
  await expect(servings).toHaveValue('5')
  // a tap on another field and back, without typing, keeps the value
  await page.locator('#r-cooked').click()
  await servings.click()
  await page.locator('#r-cooked').click()
  await expect(servings).toHaveValue('5')
  // reached with Tab, a later click only places the caret: what was typed is not selected again
  await page.locator('#r-name').click()
  await page.keyboard.press('Tab')
  await page.keyboard.type('12')
  await expect(servings).toHaveValue('12')
  await servings.click()
  await page.keyboard.type('3')
  await expect(servings).toHaveValue(/^(123|312|132)$/)
})
