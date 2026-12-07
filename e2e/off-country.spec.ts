// A preferred country in Settings adds a second Open Food Facts button to the food search.
import { expect, test } from '@playwright/test'

test('choose a country, then search in it or everywhere', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `off-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Shopper' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })

  await page.goto('/settings/off')
  await page.getByRole('button', { name: /Preferred country/ }).click()
  await page.getByRole('searchbox', { name: 'Search countries' }).fill('ital')
  await page.getByRole('button', { name: 'Italy' }).click()
  await expect(page.getByRole('button', { name: /Preferred country.*Italy/ })).toBeVisible()

  await page.goto('/add')
  await page.getByRole('searchbox').first().fill('nutella')
  await expect(page.getByRole('button', { name: /Search everywhere/ })).toBeVisible()
  // hold the answer back to see the buttons while it runs: only the tapped one is loading
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/v1/foods/external-search', async (route) => {
    await held
    await route.continue()
  })
  const sent = page.waitForRequest((q) => q.url().includes('/api/v1/foods/external-search'))
  await page.getByRole('button', { name: /Search in Italy/ }).click()
  expect((await sent).postDataJSON()).toMatchObject({ provider: 'off', q: 'nutella', inMyCountry: true })
  await expect(page.getByRole('button', { name: /Loading/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: /Search everywhere/ })).toBeDisabled()
  release()
  await expect(page.getByText(/Open Food Facts · Italy/)).toBeVisible()
})
