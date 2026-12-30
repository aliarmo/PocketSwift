// Run an author page and a reader's article on distinct HTTPS origins.
// Both are fulfilled from memory. Never contact the hosts or follow GitHub.
import assert from 'node:assert/strict'
const home = 'https://demo.example.org/public/demo/'
const article = 'https://notes.example.net/posts/one'
const recipe = '#v1.5.35.q.1'
export async function checkEmbed(browser, html, { published = false, shots = '' } = {}) {
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 970, height: 780 },
  })
  const unexpected = [],
    errors = []
  let snippet = ''
  try {
    context.on('page', (p) => p.on('pageerror', (err) => errors.push(err.message)))
    await context.route('**/*', (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (!url.protocol.startsWith('http')) return route.continue()
      if (url.origin + url.pathname === home) {
        if (url.searchParams.has('embed') && req.headers().referer) errors.push('referrer sent')
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
      }
      if (req.url() === article)
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body:
            '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{display:block}</style>' +
            snippet,
        })
      unexpected.push(req.url())
      return route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    const see = (frame, name) => frame.locator('#screen').getByText(name, { exact: true }).waitFor()
    await page.goto(home + '?secret=unrelated' + recipe)
    await see(page, '8 petals · 62 layers')
    await see(page, 'Tidal pool')
    if (published) {
      assert.equal(await page.getAttribute('link[rel=canonical]', 'href'), home)
      assert.equal(
        await page.getAttribute('meta[property="og:image"]', 'content'),
        home + 'cover.png',
      )
      assert.equal(
        await page.getAttribute('#editHere', 'href'),
        'https://github.com/OWNER/PocketSwift',
      )
    }
    await page.click('#share')
    await page.locator('summary').click()
    snippet = await page.locator('.embed-option code').textContent()
    assert.ok(!snippet.includes('secret') && !snippet.includes('unrelated'))
    assert.ok(snippet.length < 900)
    await page.goto(article)
    const frame = page.frameLocator('iframe')
    const embedURL = await page.getAttribute('iframe', 'src')
    assert.equal(embedURL, home + '?embed=1' + recipe)
    assert.ok(!(await page.getAttribute('iframe', 'sandbox')).includes('allow-same-origin'))
    await see(frame, '8 petals · 62 layers')
    await frame.locator('#screen').getByRole('button', { name: 'Pause', exact: true }).click()
    await see(frame, 'Play')
    assert.ok(!(await frame.locator('#share').isVisible()))
    assert.equal(await frame.locator('body').evaluate(() => self.origin), 'null')
    const petals = frame.locator('input[type=range][aria-label="Petals"]')
    await petals.press('ArrowRight')
    await see(frame, '9 petals · 62 layers')
    await see(frame, 'Play')
    const link = frame.locator('#editHere')
    assert.equal(await link.getAttribute('href'), home + '#v1.6.35.q.1')
    for (const width of [960, 680, 600, 575, 551, 550, 390, 320]) {
      await page.setViewportSize({ width, height: 735 })
      await page.waitForFunction((w) => document.querySelector('iframe').clientWidth === w, width)
      const metrics = await frame.locator('body').evaluate(async (body) => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        const screen = document.querySelector('#screen').getBoundingClientRect()
        return [
          innerWidth,
          innerHeight,
          document.documentElement.scrollWidth,
          document.documentElement.scrollHeight,
          screen.width,
          screen.height,
          screen.bottom,
          body.querySelector('.mix').scrollHeight,
          body.querySelector('.mix').clientHeight,
        ]
      })
      const [w, h, sw, sh, appWidth, appHeight, last, total, visible] = metrics
      if (shots) await page.locator('iframe').screenshot({ path: shots + width + '.png' })
      const note = browser.browserType().name() + ' ' + metrics.join('/')
      assert.ok(sw <= w + 1 && sh <= h + 1 && w === width, note)
      assert.ok(appWidth > 130 && appHeight > 285 && last <= h + 1, note)
      assert.ok(total <= visible + 2, note)
    }
    const opened = context.waitForEvent('page', { timeout: 9000 })
    await link.click()
    const full = await opened
    full.setDefaultTimeout(15000)
    await see(full, '9 petals · 62 layers')
    await see(full, 'Tidal pool')
    assert.equal(full.url(), home + '#v1.6.35.q.1')
    assert.equal(await full.evaluate(() => window.opener), null)
    assert.ok(await full.locator('#share').isVisible())
    await full.click('#viewSource')
    assert.match(await full.innerText('#sheetBody pre'), /let petals = 9\b/)
    assert.deepEqual(errors, [])
    assert.deepEqual(unexpected, [])
  } finally {
    await context.close()
  }
}
