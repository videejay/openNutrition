// The sticky food search fills the status-bar strip with a background that extends sat+gap above the
// search. Any content that can sit in that band must paint above the search's z-index 6, or the fill
// covers it (Android 0.3.2 cut the Settings title and the add-page meal pills). The geometry comes
// from the CSS custom properties so this spec and globals.css cannot drift apart.
import { expect, test, type Page } from '@playwright/test'

const SAT = 24 // the device that showed the bug
const FONT = '140%' // the app's largest text size, so the title and pills are at their tallest

async function register(page: Page) {
  const r = await page.request.post('/api/v1/auth/register', {
    data: { email: `header-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Header' },
  })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
}

const setSafeArea = (page: Page) =>
  page.evaluate(
    ({ sat, font }) => {
      document.documentElement.style.setProperty('--sat', `${sat}px`)
      document.documentElement.style.fontSize = font
    },
    { sat: SAT, font: FONT },
  )

async function measure(page: Page, target: 'hdr' | 'where') {
  return page.evaluate((kind) => {
    const root = getComputedStyle(document.documentElement)
    const sat = parseFloat(root.getPropertyValue('--sat'))
    const gap = parseFloat(root.getPropertyValue('--search-fill-gap'))
    const search = document.querySelector<HTMLElement>('.fb-search')!
    const s = search.getBoundingClientRect()
    const el = document.querySelector<HTMLElement>(kind === 'hdr' ? '.hdr' : '.fs-where')!
    const fill = getComputedStyle(search, '::before')
    return {
      z: Number(getComputedStyle(el).zIndex),
      searchZ: Number(getComputedStyle(search).zIndex),
      searchPosition: getComputedStyle(search).position,
      elBottom: el.getBoundingClientRect().bottom,
      fillTop: s.top - gap - sat,
      fillContent: fill.content,
      fillPosition: fill.position,
      fillTopPx: parseFloat(fill.top),
      fillHeight: parseFloat(fill.height),
      searchHeight: s.height,
      sat,
      gap,
    }
  }, target)
}

function expectAboveFill(m: Awaited<ReturnType<typeof measure>>) {
  expect(m.z).toBeGreaterThan(m.searchZ)
  expect(m.gap).toBeGreaterThan(0)
  // The fill itself is present and spans exactly sat+gap above the search: the overlap is real,
  // so only the stacking context keeps the element visible.
  expect(m.fillContent).not.toBe('none')
  expect(m.fillPosition).toBe('absolute')
  expect(m.fillTopPx).toBeCloseTo(-(m.sat + m.gap), 0)
  expect(m.fillHeight).toBeCloseTo(m.searchHeight + m.sat + m.gap, 0)
  expect(m.fillTop).toBeLessThan(m.elBottom)
}

test('the status-bar fill stays behind the header and the add-page meal pills', async ({ page }) => {
  await register(page)

  await page.goto('/settings')
  // AppProvider renders its skeleton until /api/v1/me resolves; wait for the real layout.
  await expect(page.locator('.hdr h1')).toBeVisible()
  await expect(page.locator('.fb-search')).toBeVisible()
  await setSafeArea(page)
  const settings = await measure(page, 'hdr')
  expect(settings.searchPosition).toBe('sticky')
  expectAboveFill(settings)

  // The same contract in the light theme (the default is dark).
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light'
  })
  expectAboveFill(await measure(page, 'hdr'))

  await page.evaluate(() => window.scrollTo(0, 160))
  await page.waitForFunction(() => window.scrollY >= 160)
  const scrolled = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    const sat = parseFloat(root.getPropertyValue('--sat'))
    const gap = parseFloat(root.getPropertyValue('--search-fill-gap'))
    const hdr = document.querySelector<HTMLElement>('.hdr')!
    const search = document.querySelector<HTMLElement>('.fb-search')!
    return { hdrBottom: hdr.getBoundingClientRect().bottom, searchTop: search.getBoundingClientRect().top, stuckAt: sat + gap }
  })
  expect(scrolled.searchTop).toBeCloseTo(scrolled.stuckAt, 0)
  expect(scrolled.hdrBottom).toBeLessThanOrEqual(0)

  await page.goto('/add')
  await expect(page.locator('.fs-where')).toBeVisible()
  await expect(page.locator('.fb-search')).toBeVisible()
  await setSafeArea(page)
  expectAboveFill(await measure(page, 'where'))
})
