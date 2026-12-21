// The edge swipe back with real touch events (CDP, as a finger on an Android phone): the page it
// returns to is visible underneath while the finger moves, a short swipe springs back, a long one
// lands on that page at the scroll position it was left at. The back button and the browser's
// back come back to the same spot too.
import { expect, test, type CDPSession, type Page } from '@playwright/test'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86400_000))

test.use({ reducedMotion: 'no-preference' })

async function account(page: Page) {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `swipe-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Swipe' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  await page.request.put('/api/v1/me/targets', { data: { effectiveFrom: daysAgo(30), targets: { energy: 1900, protein: 120 } } })
  for (let i = 1; i <= 10; i++) await page.request.post('/api/v1/diary/entries', { data: { date: daysAgo(i), mealSlot: 'lunch', custom: { name: 'Chicken rice bowl', nutrients: { energy: 1800 + i * 20, protein: 110, carbohydrate: 210, fat: 60 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
}

/** Stats, scrolled down to the link, then into Vitamins and minerals. Returns Stats' scroll position. */
async function statsThenNutrients(page: Page) {
  await page.goto('/stats')
  const link = page.locator('.app-stack a[href="/nutrients"]')
  await expect(link).toBeVisible()
  await page.waitForLoadState('networkidle')
  // scrolled down to the link (where it sits depends on the card order); the charts may still be
  // growing the page, so until the position stays the same twice
  let y = -1
  await expect
    .poll(async () => {
      const now = await page.evaluate(async () => {
        document.querySelector('.app-stack a[href="/nutrients"]')!.scrollIntoView({ block: 'center' })
        await new Promise((r) => setTimeout(r, 150))
        return Math.round(window.scrollY)
      })
      const same = now === y && now > 0
      y = now
      return same
    })
    .toBe(true)
  await link.click()
  await expect(page).toHaveURL(/\/nutrients$/)
  await expect(page.locator('.app-stack h1')).toHaveText('Vitamins and minerals')
  await page.waitForTimeout(500) // the push has landed
  return y
}

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })

test('edge swipe: the previous page shows underneath, springs back when short, lands where it was left', async ({ page }) => {
  test.setTimeout(90_000)
  await account(page)
  const y = await statsThenNutrients(page)
  const cdp = await page.context().newCDPSession(page)

  // a short swipe: Stats is underneath while the finger is down, then everything goes back
  await touch(cdp, 'touchStart', 5, 420)
  for (const x of [20, 40, 70, 90]) {
    await touch(cdp, 'touchMove', x, 421)
    await page.waitForTimeout(30)
  }
  const under = page.locator('.page-layer.under')
  await expect(under).toHaveCount(1)
  await expect(under).toHaveAttribute('data-path', '/stats')
  expect(await under.evaluate((el) => getComputedStyle(el).visibility)).toBe('visible')
  // the current page follows the finger
  const moved = await page.locator('.app-stack > .page').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)
  expect(moved).toBeGreaterThan(60)
  await page.waitForTimeout(250) // slow: no flick
  await touch(cdp, 'touchEnd')
  await page.waitForTimeout(400)
  await expect(page).toHaveURL(/\/nutrients$/)
  await expect(page.locator('.page-layer')).toHaveCount(0)

  // a long swipe goes back, to Stats as it was left
  await touch(cdp, 'touchStart', 5, 420)
  for (const x of [20, 60, 120, 180, 240, 280]) {
    await touch(cdp, 'touchMove', x, 421)
    await page.waitForTimeout(30)
  }
  await touch(cdp, 'touchEnd')
  await expect(page).toHaveURL(/\/stats$/)
  await expect(page.locator('.page-layer')).toHaveCount(0)
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(4)
  await expect(page.locator('.app-stack h1')).toHaveText('Stats')
  // nothing was left behind: one page, interactive
  await expect(page.locator('.app-stack > .page')).toHaveCount(1)
  await page.locator('.app-stack a[href="/nutrients"]').click()
  await expect(page).toHaveURL(/\/nutrients$/)
})

test('a tab root has no back swipe, and a swipe that starts away from the edge is not one', async ({ page }) => {
  await account(page)
  await page.goto('/stats')
  await expect(page.locator('.app-stack h1')).toHaveText('Stats')
  const cdp = await page.context().newCDPSession(page)
  await touch(cdp, 'touchStart', 5, 420)
  for (const x of [40, 120, 240]) await touch(cdp, 'touchMove', x, 421)
  await touch(cdp, 'touchEnd')
  await page.waitForTimeout(400)
  await expect(page).toHaveURL(/\/stats$/)
  await expect(page.locator('.page-layer')).toHaveCount(0)
})

test('the back button and the browser back land where the page was left', async ({ page }) => {
  await account(page)
  let y = await statsThenNutrients(page)
  await page.locator('.app-stack [data-back]').click()
  await expect(page).toHaveURL(/\/stats$/)
  await expect(page.locator('.page-layer')).toHaveCount(0)
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(4)

  y = await statsThenNutrients(page)
  await page.goBack()
  await expect(page).toHaveURL(/\/stats$/)
  await expect(page.locator('.page-layer')).toHaveCount(0)
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(4)

  // tabs replace each other: switching adds no history to walk back through
  const len = await page.evaluate(() => history.length)
  await page.getByRole('navigation').getByRole('link', { name: 'Foods' }).click()
  await expect(page).toHaveURL(/\/foods$/)
  await page.getByRole('navigation').getByRole('link', { name: 'Supplements' }).click()
  await expect(page).toHaveURL(/\/supplements$/)
  expect(await page.evaluate(() => history.length)).toBe(len)
})

test('opened directly, back goes up to the parent and stays in the app', async ({ page }) => {
  await account(page)
  await page.goto('/checkin')
  await page.locator('.app-stack [data-back]').click()
  await expect(page).toHaveURL(/\/stats$/)
})
