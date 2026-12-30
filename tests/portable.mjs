// Optional three-engine check of the exact static artifact. Run after
// npm run showcase and installing Playwright's WebKit and Firefox binaries.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir, mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { chromium, webkit, firefox } from 'playwright-core'
import { checkEmbed } from './embedded.js'

const url = pathToFileURL(process.argv[2] || 'dist/play/index.html')
for (const engine of [chromium, webkit, firefox]) {
  test('offline file in ' + engine.name(), { timeout: 90000 }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'pocket-portable-'))
    let browser
    t.after(async () => {
      await browser?.close()
      await rm(dir, { recursive: true, force: true })
    })
    const options =
      engine === chromium
        ? process.env.CHROME_PATH
          ? { executablePath: process.env.CHROME_PATH }
          : { channel: 'chrome' }
        : {}
    if (process.platform === 'darwin' && engine === firefox) {
      // Keep Firefox application support files in the test folder too.
      // An isolated browser profile alone still reads the macOS home directory.
      await mkdir(join(dir, 'Library/Application Support/Firefox/Profiles'), { recursive: true })
      await mkdir(join(dir, 'Library/Caches'))
      await mkdir(join(dir, 'Downloads'))
      const scratch = join(dir, 'tmp')
      await mkdir(scratch)
      options.env = { ...process.env, CFFIXED_USER_HOME: dir, HOME: dir, TMPDIR: scratch }
    }
    browser = await engine.launch(options)
    const page = await browser.newPage({
      offline: true,
      viewport: { width: 390, height: 844 },
      locale: 'en-US',
      hasTouch: true,
    })
    const failures = []
    page.setDefaultTimeout(12000)
    page.on('pageerror', (e) => failures.push(e.message))
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) failures.push(r.url())
    })
    const screen = page.locator('#screen')
    const see = (text) => screen.getByText(text, { exact: true }).waitFor()
    const load = async (href) => {
      await page.goto(href)
      await page.waitForFunction(
        () =>
          document.querySelector('#load').hidden ||
          document.querySelector('#load').textContent !== 'Loading Swift…',
      )
      assert.ok(
        await page.locator('#load').isHidden(),
        (await page.innerText('#load')).slice(0, 400),
      )
      await see('Pause')
    }
    await load(url.href)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
    await screen.getByRole('button', { name: 'Pause' }).tap()
    await see('Play')
    await page.getByRole('button', { name: 'Tidal', exact: true }).tap()
    await see('Tidal pool')
    await page.getByRole('slider', { name: 'Petals', exact: true }).press('ArrowRight')
    await see('8 petals · 62 layers')
    await see('Play')
    await page.click('#viewSource')
    assert.match(await page.textContent('#sheet pre'), /let petals = 8\b/)
    await page.click('#closeSheet')
    const png = page.waitForEvent('download')
    await page.click('#card')
    const data = await readFile(await (await png).path())
    assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [2160, 3840])
    assert.ok(data.subarray(0, 128).includes('B1-5-35-Q-1'))
    await page.click('#reset')
    await see('7 petals · 62 layers')
    await page.click('#remix')
    await page
      .locator('#sheet input[type=file]')
      .setInputFiles({ name: 'art.png', mimeType: 'image/png', buffer: data })
    await see('8 petals · 62 layers')
    await see('Tidal pool')
    await see('Play')
    await page.click('#remix')
    await page.fill('#artworkCode', 'B1-4-35-Q-0')
    await page.press('#artworkCode', 'Enter')
    await see('Solar flare')
    assert.ok(await page.locator('#sheet').isHidden())
    await page.click('#remix')
    await page.fill('#artworkCode', 'B1-5-35-Q-1')
    await page.getByRole('button', { name: 'Apply', exact: true }).click()
    await see('Tidal pool')
    await see('Play')
    await page.click('#share')
    const html = page.waitForEvent('download')
    await page.locator('#sheet button.filled').click()
    const copy = join(dir, 'reopen.html')
    await (await html).saveAs(copy)
    await page.setViewportSize({ width: 1280, height: 820 })
    await load(pathToFileURL(copy).href)
    await see('Tidal pool')
    await see('8 petals · 62 layers')
    await page.click('#restart')
    await see('8 petals · 62 layers')
    await page.click('#language')
    assert.ok(await page.getByRole('button', { name: '分享' }).isVisible())
    assert.deepEqual(failures, [])
    await page.context().close()
    await checkEmbed(browser, await readFile(url))
    console.log(engine.name(), browser.version())
  })
}
