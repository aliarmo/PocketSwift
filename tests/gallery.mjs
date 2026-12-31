// Test the ZIP a reader gets, after extracting into an isolated directory.
import { chromium } from 'playwright-core'
import { unzipSync } from 'fflate'
import { join, dirname } from 'node:path'
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { pathToFileURL, fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
test(
  'offline sample gallery, both languages, Xcode sources and every preview',
  { timeout: 240000 },
  async (t) => {
    const scratch = await mkdtemp(join(tmpdir(), 'pocket-examples-'))
    t.after(() => rm(scratch, { recursive: true, force: true }))
    const files = unzipSync(await readFile('dist/PocketSwift-Demos.zip'))
    for (const [key, data] of Object.entries(files)) {
      assert.match(key, /^PocketSwift\/(?:images\/)?[\w.-]+$/)
      assert.ok(!key.includes('..'))
      const destination = join(scratch, key)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, data)
    }
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    )
    t.after(() => browser.close())
    const page = await browser.newPage({
      offline: true,
      locale: 'en-US',
      viewport: { width: 1470, height: 980 },
    })
    const home = pathToFileURL(join(scratch, 'PocketSwift/index.html')).href
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    page.setDefaultTimeout(15000)
    await page.goto(home)
    await page.evaluate(() => Promise.all([...document.images].map((im) => im.decode())))
    assert.equal(await page.locator('article:visible').count(), 21)
    const links = await page.evaluate(() => Array.from(document.links, (a) => a.href))
    for (const link of links) {
      assert.ok(link.startsWith('file:///'))
      assert.ok((await readFile(fileURLToPath(link))).length > 200)
    }
    for (const lang of ['en', 'zh-CN']) {
      assert.equal(await page.locator('html').getAttribute('lang'), lang)
      for (const width of [1480, 1024, 780, 428, 320]) {
        await page.setViewportSize({ width, height: 900 })
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      }
      await page.click('#language')
    }
    await page.setViewportSize({ width: 1120, height: 980 })
    const zip = page.waitForEvent('download')
    await page.locator('a[href="Bloom.zip"]').click()
    const saved = await zip
    const xcode = unzipSync(await readFile(await saved.path()))
    assert.equal(
      new TextDecoder().decode(xcode['Pocket/Bloom.swift']),
      await readFile('examples/Bloom.swift', 'utf8'),
    )
    if (files['PocketSwift/Compare.html']) {
      await page.click('a[href="Compare.html"]')
      await page.locator('output[data-stats]').waitFor()
      assert.equal(await page.locator('nav button').count(), 12)
      await page.click('#split')
      await page.goto(home)
    }
    if (files['PocketSwift/Prism-iOS.mp4']) {
      await page.click('a[href="Prism-iOS.mp4"]')
      await page.waitForFunction(() => document.querySelector('video')?.videoWidth > 0)
      await page.goto(home)
    }
    for (const url of links.filter((s) => s.endsWith('.html') && !s.endsWith('Compare.html'))) {
      const file = url.split('/').at(-1)
      const link = page.locator('a[href="' + file + '"]')
      if (!(await link.locator('visible=true').count())) await page.click('#language')
      await link.locator('visible=true').click()
      const screen = page.locator('#screen')
      await screen.locator('[data-view]').first().waitFor()
      const checks = {
        'Bloom.html': ['Pause', 'Play'],
        'Closet.html': ['换个配色', '林间晨光'],
        'Daybook.html': ['New note', 'New entry'],
        'Prism.html': ['Switch finish', '01 / Cobalt'],
      }
      if (checks[file]) {
        const [before, after] = checks[file]
        await screen.getByText(before, { exact: true }).click()
        await screen.getByText(after, { exact: true }).waitFor()
      }
      console.log('Verified offline', file)
      await page.goto(home)
    }
    assert.deepEqual(errors, [])
  },
)
