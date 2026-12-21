// The smallest phones (320 px): nothing pokes out sideways and no value is cut to "…".
import { expect, test } from '@playwright/test'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86400_000))

test.use({ viewport: { width: 320, height: 640 } })

test('320 px: every main screen fits and keeps its values whole', async ({ page }) => {
  test.setTimeout(120_000)
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `small-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Small' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true, profile: { goal: 'lose', sex: 'female', birthYear: 1994, heightCm: 168, everyday: 'mixed', trainingDays: 3 } } } })
  await page.request.put('/api/v1/me/targets', { data: { effectiveFrom: daysAgo(30), targets: { energy: 1900, protein: 120 } } })
  for (let i = 1; i <= 14; i++) {
    await page.request.post('/api/v1/diary/entries', { data: { date: daysAgo(i), mealSlot: 'lunch', custom: { name: 'Chicken rice bowl', nutrients: { energy: 1800 + (i % 4) * 60, protein: 110.5, carbohydrate: 210.5, fat: 60.5 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
    await page.request.post('/api/v1/body-weights', { data: { date: daysAgo(i), weightKg: 70 + i * 0.05 } })
  }

  for (const path of ['/', '/stats', '/calendar', '/checkin', '/nutrients', '/supplements', '/foods', '/settings', '/settings/targets', '/settings/photos']) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const problems = await page.evaluate(() => {
      const out: string[] = []
      const vw = document.documentElement.clientWidth
      if (document.documentElement.scrollWidth > vw) out.push(`page is ${document.documentElement.scrollWidth}px wide`)
      // values and per-week labels are where a cut hides meaning ("Lose 0.5 kg a w…", "Week 39 · 7/…")
      for (const el of document.querySelectorAll<HTMLElement>('.lrow-v, .mrow.per .nm')) {
        if (el.offsetParent === null) continue
        if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) out.push(`cut: ${el.innerText.trim()}`)
      }
      return out
    })
    expect.soft(problems, path).toEqual([])
  }

  // the sheets: Track's four tiles, the drink kinds, the macros of an entry
  const cut = (sel: string) =>
    page.evaluate((sel) => {
      const out: string[] = []
      for (const el of document.querySelectorAll<HTMLElement>(sel)) {
        const r = el.getBoundingClientRect()
        const box = el.parentElement!.getBoundingClientRect()
        if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2 || r.right > box.right + 1 || r.left < box.left - 1) out.push(el.innerText.trim())
      }
      return out
    }, sel)
  await page.goto('/')
  await page.getByRole('button', { name: 'Track' }).click()
  await expect(page.getByRole('dialog').getByText('Supplement', { exact: true })).toBeVisible()
  expect.soft(await cut('[role=dialog] .grid-cols-4 button > span:last-child'), 'Track tiles').toEqual([])
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Other' }).first().click()
  await expect(page.getByRole('radio', { name: /Energy drink/ })).toBeVisible()
  expect.soft(await cut('.dk-n'), 'drink kinds').toEqual([])
  await page.keyboard.press('Escape')
  await page.goto(`/?date=${daysAgo(1)}`)
  await page.locator('section[aria-label="Lunch"]').getByText('Chicken rice bowl').click()
  await expect(page.getByRole('dialog').locator('.fs-macro-v').first()).toBeVisible()
  expect.soft(await cut('.fs-macro-v'), 'entry macros').toEqual([])
})

test('320 px in German and French: the longer words still fit', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `lang-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Lang' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  await page.request.post('/api/v1/body-weights', { data: { date: daysAgo(1), weightKg: 70 } })
  for (const locale of ['de', 'fr']) {
    await page.request.patch('/api/v1/me', { data: { locale } })
    for (const path of ['/', '/stats', '/foods', '/settings', '/supplements']) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      const wide = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth
        // anything past the right edge that is not inside a sideways scroller (chips, heatmap)
        const scrolls = (el: HTMLElement) => {
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true
          return false
        }
        return [...document.querySelectorAll<HTMLElement>('main *')]
          .filter((el) => el.getBoundingClientRect().right > vw + 1 && getComputedStyle(el).position !== 'fixed' && !scrolls(el))
          .map((el) => el.innerText.trim().slice(0, 40))
      })
      expect.soft(wide, `${locale} ${path}`).toEqual([])
    }
  }
})

// html/body clip sideways overflow, so scrollWidth never shows it; an iPhone does scroll it.
// So each element's edges are measured, at the largest text size where it pinches most.
test('largest text: nothing pokes past the screen edge', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.addInitScript(() => localStorage.setItem('on-display', JSON.stringify({ text: 'largest', motion: 'system' })))
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `edge-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Edge' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  for (const path of ['/', `/?date=${daysAgo(1)}`, '/calendar?view=month', '/stats', '/supplements', '/foods', '/settings']) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const out = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth
      const scrolls = (el: Element) => {
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true
        return false
      }
      return Array.from(document.body.querySelectorAll('*'))
        .filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 0.5 || b.left < -0.5) && !scrolls(el) })
        .map((el) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className)}`)
        .slice(0, 5)
    })
    expect.soft(out, path).toEqual([])
  }
})
