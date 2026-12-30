import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import test from 'node:test'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright-core'
import { designs } from '../scripts/designs.mjs'

test(
  'a recipient can choose, try and share all four designs from an extracted kit',
  { timeout: 120000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'pocket-launch-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const files = unzipSync(await readFile('dist/PocketSwift-Launch.zip'))
    const manifest = Buffer.from(files['PocketSwift-Launch/SHA256SUMS'])
      .toString()
      .trim()
      .split('\n')
    assert.equal(manifest.length, Object.keys(files).length - 1)
    for (const entry of manifest) {
      const [hash, path] = entry.split('  ')
      assert.match(path, /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/)
      assert.ok(!path.includes('..'))
      const bytes = files['PocketSwift-Launch/' + path]
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, path)
      const destination = join(dir, path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, bytes)
    }
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    )
    t.after(() => browser.close())
    const context = await browser.newContext({ locale: 'zh-CN', offline: true })
    const errors = []
    context.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
    const page = await context.newPage()
    // Mock the launcher clipboard only. New tabs run the actual player.
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (s) => {
            window.localCopy = s
          },
        },
      }),
    )
    page.setDefaultTimeout(10000)
    for (const path of ['dist/Launch.html', join(dir, 'index.html')]) {
      await page.goto(pathToFileURL(path).href)
      await page.waitForFunction(
        () =>
          [...document.images].every((el) => el.naturalWidth > 0) &&
          [...document.querySelectorAll('video')].every((el) => el.videoWidth > 0),
      )
      for (const href of await page.evaluate(() => [...document.links].map((a) => a.href))) {
        assert.equal(new URL(href).protocol, 'file:')
        assert.ok((await readFile(fileURLToPath(href))).length > 1500, href)
      }
    }
    const draft = page.locator('#post')
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
    for (const lang of ['zh-CN', 'en']) {
      assert.equal(await page.locator('html').getAttribute('lang'), lang)
      for (const width of [320, 390, 760, 830, 1440]) {
        await page.setViewportSize({ width, height: 920 })
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      }
      await page.click('#language')
    }
    for (const raw of [
      'http://127.0.0.1:4174/play',
      'https://somebody:secret@example.com/',
      'https://example.com/?token=secret',
      'invalid',
    ]) {
      await page.fill('#url', raw)
      assert.ok(await page.isDisabled('#copy'))
      assert.ok(!(await draft.innerText()).includes('secret'))
    }
    await page.fill('#url', 'https://demo.example.org/play/#unused')
    for (const [index, [name, code]] of designs.entries()) {
      await page.click('[data-design="' + name + '"]')
      const expected = [
        '7 petals · 62 layers',
        '8 petals · 62 layers',
        '12 petals · 62 layers',
        '5 petals · 88 layers',
      ][index]
      for (const [target, kind] of [
        ['card', 'card'],
        ['paper', 'wallpaper'],
      ]) {
        const event = context.waitForEvent('page', { timeout: 9000 })
        await page.click('#' + target)
        const image = await event
        await image.waitForFunction(() => document.images[0]?.naturalWidth > 0)
        assert.ok(image.url().endsWith('/' + kind + '-' + name + '.png'))
        const bytes = await readFile(fileURLToPath(image.url()))
        assert.ok(bytes.subarray(0, 128).includes(code))
        await image.close()
      }
      for (const topic of ['en', 'tech', 'zh']) {
        await page.click('[data-topic="' + topic + '"]')
        const post = await draft.innerText()
        assert.ok(post.includes(code))
        assert.ok(
          post.endsWith(
            'https://demo.example.org/play/#v1.' + code.slice(3).toLowerCase().replaceAll('-', '.'),
          ),
        )
        await page.click('#copy')
        assert.equal(await page.evaluate(() => window.localCopy), post)
      }
      await page.click('#code')
      assert.equal(await page.evaluate(() => window.localCopy), code)
      const opened = context.waitForEvent('page')
      await page.click(index % 2 ? '#open' : '#live')
      const demo = await opened
      await demo.locator('#screen').getByText(expected, { exact: true }).waitFor({ timeout: 14000 })
      await demo.click('#share')
      assert.equal(await demo.innerText('.remix-code strong'), code)
      await demo.close()
    }
    for (const link of await page.locator('.files a').all()) {
      const event = page.waitForEvent('download')
      await link.click()
      const saved = await event
      const output = await readFile(await saved.path())
      assert.ok(output.equals(await readFile(fileURLToPath(await link.evaluate((a) => a.href)))))
    }
    for (const video of await page.locator('video').all()) {
      await video.evaluate((v) => v.play())
      await page.waitForFunction(
        () => Array.from(document.querySelectorAll('video')).filter((v) => !v.paused).length === 1,
      )
    }
    assert.deepEqual(errors, [])
  },
)
