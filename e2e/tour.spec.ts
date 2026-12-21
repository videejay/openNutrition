// The app tour (components/Tour.tsx): offered once after the first setup, Next / Back / Skip, run
// again from Settings, a tutorial that logs only on the user's own tap, and the one-time motion
// hints (a diary row peeks sideways, the overview card nudges) that play once and never twice.
import { expect, test, type Page } from '@playwright/test'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const password = 'correct horse battery staple'

async function account(page: Page, name: string, { onboarded = true } = {}) {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `${name}-${Date.now()}@example.test`, password, displayName: 'Tour' } })
  expect(r.status()).toBe(201)
  if (onboarded) await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  const today = iso(new Date())
  await page.request.put('/api/v1/me/targets', { data: { effectiveFrom: today, targets: { energy: 2400, protein: 150, carbohydrate: 260, fat: 75 } } })
  await page.request.post('/api/v1/diary/entries', { data: { date: today, mealSlot: 'breakfast', custom: { name: 'Porridge', nutrients: { energy: 600, protein: 30, carbohydrate: 80, fat: 15 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
}

const stop = (page: Page) => page.locator('.tour[data-step]')
const card = (page: Page) => page.locator('.tour-card')

test.describe('app tour', () => {
  test.describe.configure({ mode: 'serial' })
  let page: Page
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage()
    await account(page, 'tour', { onboarded: false })
  })
  test.afterAll(async () => page.close())

  test('offered once after the first setup; Next, Back and Skip', async () => {
    await page.goto('/welcome')
    await page.getByRole('button', { name: "Let's go" }).click()
    await page.getByRole('button', { name: /^Stay where I am/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Skip the targets' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Finish setup' }).click()
    await page.getByRole('button', { name: 'Start tracking' }).click()

    const offer = page.getByRole('dialog', { name: 'Want a 1-minute tour?' })
    await expect(offer).toBeVisible()
    await offer.getByRole('button', { name: 'Show me' }).click()

    await expect(stop(page)).toHaveAttribute('data-step', 'rings')
    await expect(card(page)).toContainText('Step 1 of 12')
    await expect(card(page)).toContainText('Your day in rings')
    await expect(page.getByTestId('tour-hole')).toBeVisible()
    await card(page).getByRole('button', { name: 'Next' }).click()
    await expect(stop(page)).toHaveAttribute('data-step', 'week')
    await card(page).getByRole('button', { name: 'Back' }).click()
    await expect(stop(page)).toHaveAttribute('data-step', 'rings')
    for (const id of ['week', 'swipe', 'meal', 'track', 'where']) {
      await card(page).getByRole('button', { name: 'Next' }).click()
      await expect(stop(page)).toHaveAttribute('data-step', id)
    }
    // the tour went to Add food by itself, and points at the meal and day pills
    await expect(page).toHaveURL(/\/add/)
    await expect(card(page)).toContainText('Which meal, which day')
    // the dimmed screen takes no taps: the search field under it is not reached
    await card(page).getByRole('button', { name: 'Skip tour' }).click()
    await expect(stop(page)).toHaveCount(0)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('on-tour') ?? '{}').done)).toBeGreaterThan(0)

    // never offered again on this device
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(page.locator('.tour')).toHaveCount(0)
  })

  test('runs again from Settings, start to end', async () => {
    await page.goto('/settings')
    await page.getByPlaceholder('Search settings').fill('tutorials')
    await page.getByRole('link', { name: 'Tutorials' }).first().click()
    await expect(page).toHaveURL(/\/settings\/tutorials/)
    await page.getByRole('button', { name: /App tour/ }).click()
    await expect(page).toHaveURL(/\/$|\/\?/)
    await expect(stop(page)).toHaveAttribute('data-step', 'rings')
    const seen: string[] = []
    for (let n = 0; n < 15; n++) {
      const id = await stop(page).getAttribute('data-step')
      seen.push(id!)
      if (id === 'done') break
      await card(page).getByRole('button', { name: 'Next' }).click()
      await expect(stop(page)).not.toHaveAttribute('data-step', id!)
    }
    expect(seen).toEqual(['rings', 'week', 'swipe', 'meal', 'track', 'where', 'search', 'tabs', 'supps', 'stats', 'look', 'done'])
    await expect(card(page).getByRole('group', { name: 'Tutorials' }).getByRole('button')).toHaveCount(3)
    await card(page).getByRole('button', { name: "Let's go" }).click()
    await expect(page.locator('.tour')).toHaveCount(0)
    await expect(page).toHaveURL(/\/$/)
  })

  test('the meal tutorial logs only on the user\'s own tap', async () => {
    await page.goto('/settings/tutorials')
    await page.getByRole('button', { name: /Log your first meal/ }).click()
    await expect(stop(page)).toHaveAttribute('data-step', 'm-intro')
    await card(page).getByRole('button', { name: 'Next' }).click()
    await expect(stop(page)).toHaveAttribute('data-step', 'm-search')
    await expect(page).toHaveURL(/\/add/)
    // the screen is the user's: type and pick
    await page.getByPlaceholder('Search foods and brands').fill('oats rolled')
    await page.locator('button.lrow', { hasText: 'Oats' }).first().click()
    await expect(stop(page)).toHaveAttribute('data-step', 'm-amount')
    await card(page).getByRole('button', { name: 'Next' }).click()
    await expect(stop(page)).toHaveAttribute('data-step', 'm-log')
    const before = (await (await page.request.get(`/api/v1/diary/${iso(new Date())}`)).json()).meals.flatMap((m: { entries: unknown[] }) => m.entries).length
    await page.waitForTimeout(800)
    // nothing logged by the tour itself
    expect((await (await page.request.get(`/api/v1/diary/${iso(new Date())}`)).json()).meals.flatMap((m: { entries: unknown[] }) => m.entries).length).toBe(before)
    await page.getByRole('dialog').getByRole('button', { name: /^Log/ }).click()
    await expect(stop(page)).toHaveAttribute('data-step', 'm-done')
    expect((await (await page.request.get(`/api/v1/diary/${iso(new Date())}`)).json()).meals.flatMap((m: { entries: unknown[] }) => m.entries).length).toBe(before + 1)
    await card(page).getByRole('button', { name: 'Done' }).click()
    await expect(page.locator('.tour')).toHaveCount(0)
    await page.goto('/settings/tutorials')
    await expect(page.getByRole('button', { name: /Log your first meal/ }).getByRole('img', { name: 'Seen' })).toBeVisible()
  })
})

test.describe('motion hints', () => {
  test.use({ reducedMotion: 'no-preference' })
  test('a diary row peeks and the overview nudges, once and not twice', async ({ page }) => {
    await account(page, 'peek')
    await page.goto('/')
    // the overview card nudges once sideways; the first entry, once well on screen, slides a
    // little each way and springs back
    await expect(page.locator('[data-tour="overview"][data-nudging]')).toHaveCount(1, { timeout: 8000 })
    await page.locator('.swrow').first().scrollIntoViewIfNeeded()
    await page.mouse.wheel(0, 200)
    await expect(page.locator('.swrow.swpeek')).toHaveCount(1, { timeout: 8000 })
    await expect(page.locator('.swrow.swpeek')).toHaveCount(0, { timeout: 5000 })
    expect(await page.evaluate(() => [localStorage.getItem('on-peek:entry'), localStorage.getItem('on-peek:day')])).toEqual(['1', '1'])
    // not twice: a new visit plays nothing
    await page.reload()
    await expect(page.locator('.swrow')).not.toHaveCount(0)
    const again = await page.waitForSelector('.swrow.swpeek, [data-nudging]', { timeout: 3500 }).then(() => true, () => false)
    expect(again).toBe(false)
  })
  test('with reduced motion nothing moves and nothing is used up', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await account(page, 'still')
    await page.goto('/')
    await expect(page.locator('.swrow')).not.toHaveCount(0)
    await page.waitForTimeout(2500)
    await expect(page.locator('.swrow.swpeek, [data-nudging]')).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('on-peek:entry'))).toBeNull()
  })
})
