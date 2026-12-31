import { mkdir, readFile, readdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const mockPortal = `http://127.0.0.1:${Number(process.env.LISTENIFY_TEST_PORT ?? 4273) + 1}/purchase-code/`
const viewports = [
  { width: 1440, height: 1000, name: 'desktop' },
  { width: 1280, height: 900, name: 'laptop' },
  { width: 768, height: 1024, name: 'tablet' },
  { width: 390, height: 844, name: 'mobile' },
  { width: 320, height: 800, name: 'small-mobile' },
] as const

test('Pages assets, plans, download links and internal destinations', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('response', response => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`)
  })

  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your music. In your hands.')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://dylans2010.github.io/listenify/')
  expect((await page.request.get('./assets/listenify-social.jpg')).ok()).toBe(true)
  await expect(page.getByRole('figure').getByText(/Now Playing concept/)).toBeVisible()

  const brokenHashes = await page.locator('a[href^="#"]').evaluateAll(anchors => anchors
    .map(anchor => anchor.getAttribute('href')!.slice(1))
    .filter(id => !document.getElementById(id)))
  expect(brokenHashes).toEqual([])

  await page.getByRole('link', { name: 'Download Listenify' }).click()
  await expect(page).toHaveURL(/#download$/)
  const ios = page.getByRole('article', { name: 'iPhone & iPad' })
  const mac = page.getByRole('article', { name: 'Mac' })
  await expect(ios.getByText('iOS or iPadOS 18+', { exact: false })).toBeVisible()
  await expect(ios.getByText('requires signing', { exact: false })).toBeVisible()
  await expect(mac.getByText('macOS 26+', { exact: false })).toBeVisible()
  await expect(ios.getByRole('link', { name: 'Download iPhone & iPad IPA' })).toHaveAttribute('href',
    'https://github.com/dylans2010/Opentune/releases/download/v2.0.3/Listenify-2.0.3.ipa')
  await expect(mac.getByRole('link', { name: 'Download Mac ZIP' })).toHaveAttribute('href',
    'https://github.com/dylans2010/Opentune/releases/download/v2.0.2/Listenify-2.0.2-macOS.zip')
  await ios.getByText('Installation requirements').click()
  await expect(ios.getByRole('link', { name: 'DxSign' })).toHaveAttribute('href', 'https://dxsign.cc/purchase?register=1')

  const plans = page.getByRole('region', { name: 'Compare memberships.' })
  await expect(plans.getByRole('article')).toHaveCount(5)
  for (const [name, price, limit] of [
    ['Plus', '$1.99', '1 device'], ['Pro', '$3.99', '1 device'], ['Premium', '$5.99', '2 devices'],
    ['Unlimited', '$8.99', '5 devices'], ['One', '$11.99', '10 devices'],
  ]) {
    const row = plans.getByRole('article', { name: `Listenify ${name}` })
    await expect(row.getByText(price, { exact: false })).toBeVisible()
    await expect(row.getByText(`Up to ${limit}`)).toBeVisible()
  }
  await expect(plans.getByRole('link', { name: 'View plans on Patreon' })).toHaveAttribute('href', 'https://www.patreon.com/c/buy_listenify/membership')
  await plans.getByRole('link', { name: 'Purchase-code portal' }).click()
  await expect(page.getByRole('heading', { name: 'Open your purchase link' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to site' }).click()
  await expect(page).toHaveURL(/\/listenify\/$/)
  expect(errors).toEqual([])
})

test('sample library filters locally, handles empty results and restores keyboard focus', async ({ page }) => {
  await page.goto('./#features')
  const search = page.getByRole('searchbox', { name: 'Search the sample library' })
  const tracks = page.getByRole('list', { name: 'Sample tracks' })
  await expect(tracks.getByRole('listitem')).toHaveCount(3)
  await search.fill('ferry static')
  await expect(tracks.getByRole('listitem')).toHaveCount(1)
  await expect(tracks).toContainText('Night Ferry')
  await search.fill('no matching track')
  await expect(page.getByRole('status')).toHaveText('0 tracks')
  await expect(page.getByText('No matches. Try a track title or artist.')).toBeVisible()
  await search.press('Tab')
  await expect(page.getByRole('button', { name: 'Clear search' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('')
  await expect(tracks.getByRole('listitem')).toHaveCount(3)
})

test('mobile menu follows keyboard focus and the reduced-motion preference', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  const menu = page.getByRole('button', { name: 'Menu' })
  await menu.focus()
  await page.keyboard.press('Space')
  await expect(page.getByRole('button', { name: 'Close' })).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Tab')
  const nav = page.getByRole('navigation', { name: 'Primary' })
  await expect(nav.getByRole('link', { name: 'Features' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Enter')
  await nav.getByRole('link', { name: 'Download' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#download')).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto')
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})

test('a release link is available with JavaScript disabled', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false })
  try {
    await page.goto('./')
    await expect(page.getByRole('link', { name: 'View Listenify releases on GitHub' })).toHaveAttribute('href',
      'https://github.com/dylans2010/Opentune/releases')
  } finally {
    await page.close()
  }
})

test('both routes fit every required viewport and icon previews are keyboard usable', async ({ page }) => {
  const capture = process.env.LISTENIFY_SCREENSHOTS
  if (capture) await mkdir(capture, { recursive: true })
  for (const { width, height, name } of viewports) {
    await page.setViewportSize({ width, height })
    for (const [path, route] of [['./', 'site'], ['./purchase-code/', 'portal']]) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const overflow = await page.evaluate(() => {
        const viewport = document.documentElement.clientWidth
        const pageOverflow = document.documentElement.scrollWidth - viewport
        return {
          page: pageOverflow,
          sources: pageOverflow > 0 ? [...document.body.querySelectorAll('*')]
            .filter(element => element.getBoundingClientRect().right > viewport + 0.25)
            .slice(0, 10)
            .map(element => ({
              element: element.tagName,
              parent: element.parentElement?.className,
              right: Math.round(element.getBoundingClientRect().right),
            })) : [],
          elements: [...document.querySelectorAll('main :is(h1, h2, h3, a, button, .hero-preview)')]
            .filter(element => element.getClientRects().length > 0)
            .filter(element => {
              const { left, right } = element.getBoundingClientRect()
              return left < -1 || right > viewport + 1
            }).map(element => element.textContent?.trim()),
        }
      })
      expect(overflow, `${route} at ${width}px`).toEqual({ page: 0, sources: [], elements: [] })
      if (capture) {
        await page.locator('img[loading="lazy"]').evaluateAll(images => images.forEach(img => img.removeAttribute('loading')))
        await page.locator('img').evaluateAll(images => Promise.all(images.map(img => (img as HTMLImageElement).decode())))
        await page.screenshot({ path: `${capture}/${route}-${name}.jpg`, fullPage: true, quality: 87, animations: 'disabled' })
        if (route === 'site') await page.screenshot({ path: `${capture}/hero-${name}.jpg`, quality: 91, animations: 'disabled' })
      }
    }
  }
  await page.goto('./')
  const aurora = page.getByRole('button', { name: 'Aurora' })
  await aurora.focus()
  await page.keyboard.press('Enter')
  await expect(aurora).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Previewing Aurora')).toBeVisible()
})

test('production scrubs purchase keys on direct load and ships no development mock', async ({ page }) => {
  const exchanges: string[] = []
  page.on('request', request => {
    if (request.url().includes('/functions/v1/')) exchanges.push(request.url())
  })
  for (const keyLocation of ['#temp_key=fragment-fixture', '?temp_key=query-fixture']) {
    await page.goto('./purchase-code/' + keyLocation)
    await expect(page).toHaveTitle('Purchase code | Listenify')
    await expect(page).toHaveURL(/\/purchase-code\/$/)
    await expect(page.getByRole('alert')).toHaveText(/currently unavailable/)
    await expect(page.locator('.portal-code')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Open your purchase link' })).toBeVisible()
  }
  await page.goto('./purchase-code/index.html')
  await expect(page.getByRole('heading', { name: 'Open your purchase link' })).toBeVisible()
  expect(exchanges).toEqual([])
  const assets = await readdir('docs/assets')
  for (const file of assets.filter(name => name.endsWith('.js'))) {
    expect(await readFile(`docs/assets/${file}`, 'utf8')).not.toMatch(/Development preview|mock-record-|mock-key-|generateMockCode|VITE_FULFILLMENT_MOCK/)
  }
})

test('development mock issues and replaces codes within its device allowance', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(mockPortal + '#temp_key=local-preview-fixture')
  await expect(page).toHaveURL(mockPortal)
  await expect(page.getByRole('note')).toContainText('Development preview')
  await expect(page.getByRole('heading', { name: 'Activation code for device 1 of 3' })).toBeVisible()
  const code = page.locator('.portal-code')
  await expect(code).toBeFocused()
  const initial = await code.textContent()
  await page.getByRole('button', { name: 'Copy code' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(initial)
  const replace = page.getByRole('button', { name: 'Replace with a new code' })
  await replace.click()
  await expect(page.getByRole('button', { name: 'Keep my current code' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(replace).toBeFocused()
  await expect(code).toHaveText(initial!)
  await replace.click()
  await page.getByRole('button', { name: 'Replace code', exact: true }).click()
  await expect(code).not.toHaveText(initial!)
  await page.getByRole('button', { name: /2 left/ }).click()
  await expect(page.getByRole('heading', { name: 'Activation code for device 2 of 3' })).toBeVisible()
  await page.getByRole('button', { name: /1 left/ }).click()
  await expect(page.getByRole('heading', { name: 'Activation code for device 3 of 3' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Claim code for another device/ })).toHaveCount(0)
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, ''])
  expect(errors).toEqual([])
  if (process.env.LISTENIFY_SCREENSHOTS) {
    await page.screenshot({ path: `${process.env.LISTENIFY_SCREENSHOTS}/portal-mock-mobile.jpg`, fullPage: true, quality: 87 })
  }
})

test('development mock shows actionable expired and used link messages', async ({ page }) => {
  for (const [scenario, message] of [
    ['expired', 'This purchase link has expired.'],
    ['used', 'This purchase link was already used.'],
  ]) {
    await page.goto(`${mockPortal}?scenario=${scenario}#temp_key=local-preview-fixture`)
    await expect(page).toHaveURL(`${mockPortal}?scenario=${scenario}`)
    await expect(page.getByRole('alert')).toContainText(message)
    await expect(page.getByRole('link', { name: 'Get help' })).toBeVisible()
    await expect(page.locator('.portal-code')).toHaveCount(0)
  }
})
