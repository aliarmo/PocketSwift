import { createServer } from 'node:http'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8 } from 'fflate'

test('Swift → WASI → interactive preview and portable exports', { timeout: 120000 }, async (t) => {
  const port = 19000 + (process.pid % 10000)
  const origin = 'http://127.0.0.1:' + port
  const mock = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    const input = JSON.parse(body).messages[1].content
    const content = input.split('\nRequested change:')[0].replace('cups = 3', 'cups = 5')
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  }).listen(0, '127.0.0.1')
  await once(mock, 'listening')
  t.after(() => mock.close())
  const env = {
    ...process.env,
    PORT: String(port),
    ORIGIN: origin,
    HOST: '127.0.0.1',
    // Do not depend on an agent installation on this machine.
    POCKET_CLAUDE: process.env.POCKET_CLAUDE || '/nonexistent/claude',
    POCKET_CODEX: process.env.POCKET_CODEX || '/nonexistent/codex',
    OPENAI_API_KEY: 'test-only',
    OPENAI_BASE_URL: 'http://127.0.0.1:' + mock.address().port,
  }
  const server = spawn(process.execPath, ['server.js'], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => server.kill())
  await once(server.stdout, 'data')
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 } })
  page.setDefaultTimeout(20000)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const see = (text) => page.locator('#screen').getByText(text, { exact: true }).waitFor()
  await page.goto(origin)
  await page.waitForFunction(()=>document.querySelector('#status.live, #error:not([hidden])'),null,{timeout:90000})
  assert.equal(await page.isVisible('#error'),false,(await page.textContent('#error')).slice(0,800))
  await see('750 ml')
  const bars = await page
    .locator('#screen [style*="opacity"]')
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().height))
  assert.equal(bars.length, 8)
  assert.ok(bars.every((n) => n > 20))
  await click('+ Add 250 ml')
  await see('1000 ml')
  await page.selectOption('#device', 'iPad')
  await click('Rotate')
  await see('1000 ml')
  await click('Undo last glass')
  await see('750 ml')
  await page.selectOption('#device', 'iPhone')
  await click('Rotate')
  const code = await page.inputValue('#source')
  await page.fill('#source', code + '\ninvalid code')
  await click('Run')
  await page.waitForSelector('#error:visible')
  await click('+ Add 250 ml')
  await see('1000 ml')
  const changed = code.replace('cups = 3', 'cups = 5')
  await page.fill('#source', code)
  await page.fill('#prompt', 'Start with five cups')
  await click('Draft')
  await page.waitForFunction(() => document.querySelector('#source').value.includes('cups = 5'))
  await see('1000 ml')
  await click('Run')
  await see('1250 ml')
  const download = page.waitForEvent('download')
  await click('↓ Xcode ZIP')
  const files = unzipSync(await readFile(await (await download).path()))
  assert.equal(strFromU8(files['Pocket/App.swift']), changed)
  assert.ok(files['Pocket/Pocket.xcodeproj/project.pbxproj'])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.selectOption('#example', 'Kit')
  await see('House keys')
  for (const name of ['Phone', 'Wallet']) await page.getByRole('switch', { name }).click()
  await see('All set!')
  await click('Restart')
  await see('Before you leave…')
  await click('Code')
  await page.locator('#source').waitFor()
  const r = await fetch(origin + '/compile', {
    method: 'POST',
    headers: { origin: 'https://example.com', 'content-type': 'application/json' },
    body: '{}',
  })
  assert.equal(r.status, 403)
  execFileSync(process.execPath, ['offline.js'], { env })

  // Verify keyed identity, nested state, focus, selection and scroll through real WASM.
  await page.setViewportSize({ width: 1320, height: 900 })
  await page.selectOption('#example', 'Queue')
  const ui = page.locator('#screen')
  const input = ui.getByPlaceholder('New book')
  await input.waitFor()
  const book = ui.getByRole('switch', { name: 'Invisible Cities' })
  const first = await book.elementHandle()
  await book.click()
  await see('Finished')
  const scroll = ui.locator('[data-view=scroll]')
  await scroll.evaluate((el) => (el.scrollTop = 80))
  await input.focus()
  await input.pressSequentially('read')
  await input.press('ArrowLeft')
  await page.keyboard.insertText('一🌿')
  await see('Adding: rea一🌿d')
  assert.deepEqual(
    await input.evaluate((el) => [
      el === document.activeElement,
      el.selectionStart,
      el.selectionEnd,
    ]),
    [true, 6, 6],
  )
  assert.equal(await scroll.evaluate((el) => el.scrollTop), 80)
  await click('Reverse')
  await page.waitForFunction(
    () => document.querySelector('[role=switch]').textContent === 'The Time Machine',
  )
  assert.equal(
    await first.evaluate((el) => el.isConnected && el.getAttribute('aria-checked') === 'true'),
    true,
  )
  await click('Add')
  await page.waitForFunction(
    () => document.querySelector('[role=switch]').textContent === 'rea一🌿d',
  )
  assert.equal(await input.inputValue(), '')
  assert.equal(await ui.getByRole('button', { name: 'Add' }).isDisabled(), true)
  assert.equal(await book.getAttribute('aria-checked'), 'true')
  await book.click()
  await page.waitForFunction(
    () => !document.querySelector('#screen').textContent.includes('Finished'),
  )

  await page.selectOption('#example', 'Orbit')
  const canvas = ui.locator('canvas')
  await canvas.waitFor()
  await page.waitForFunction(() => document.querySelector('#screen canvas')?.height > 300)
  const frame = await canvas.evaluate((c) => c.toDataURL())
  await page.waitForFunction(
    (before) => document.querySelector('#screen canvas').toDataURL() !== before,
    frame,
  )
  await click('Pause')
  await see('Play')
  const pixel = (u, v) =>
    canvas.evaluate(
      (c, [x, y]) =>
        Array.from(c.getContext('2d').getImageData(c.width * x, c.height * y, 1, 1).data),
      [u, v],
    )
  const yellow = await pixel(0.5, 0.5)
  assert.deepEqual(yellow, [255, 204, 0, 255])
  const box = await canvas.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 4, { steps: 8 })
  await page.mouse.up()
  await page.waitForFunction(() => {
    const c = document.querySelector('#screen canvas')
    return c.getContext('2d').getImageData(c.width / 4, c.height / 4, 1, 1).data[1] === 204
  })
  await ui.getByRole('slider').press('ArrowRight')
  await see('125%')
  const fill = await ui
    .getByRole('slider')
    .evaluate((el) => Number(el.style.getPropertyValue('--fraction')))
  assert.ok(Math.abs(fill - 1 / 2.75) < 0.0001)
  await page.selectOption('#device', 'iPad')
  await click('Rotate')
  await page.waitForFunction(() => document.querySelector('#screen canvas').width > 1000)
  await see('Play')
  await click('Reset')
  await see('100%')
  assert.deepEqual(await pixel(0.5, 0.5), yellow)
  await click('Play')
  await see('Pause')

  await page.fill('#source', await readFile('tests/fixtures/Library.swift', 'utf8'))
  await click('Run')
  await see('Explore')
  await ui.getByLabel('Category').selectOption({ label: 'Travel' })
  await click('See books')
  await see('Guides')
  assert.equal(await ui.getByText('Explore').isVisible(), false)
  await click('‹ Back')
  await see('Explore')
  assert.equal(await ui.getByLabel('Category').inputValue(), 'Travel')
  await click('More')
  await see('About the library')
  await click('Done')
  await ui.getByRole('dialog').waitFor({ state: 'detached' })

  const drawing = await readFile('tests/fixtures/Drawing.swift', 'utf8')
  await page.selectOption('#device', 'iPhone')
  await click('Rotate')
  await page.fill('#source', drawing)
  await click('Run')
  await see('Simplify')
  const layer = ui.locator('[data-view=canvas] canvas')
  await page.waitForFunction(
    () => document.querySelector('[data-view=canvas] canvas')?.width === 200,
  )
  const hasGL = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))
  if (hasGL) {
    assert.equal(await layer.evaluate((c) => !!c.getContext('webgl2')), true)
  }
  await click('Simplify')
  await see('Fill')
  const rgba = (x, y) =>
    layer.evaluate(
      (c, [x, y]) => Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data),
      [x, y],
    )
  assert.deepEqual(await rgba(100, 100), [52, 199, 89, 255])
  const target = ui.locator('[data-view=gesture]')
  const handle = await target.boundingBox()
  await page.mouse.move(handle.x + 12, handle.y + 12)
  await page.mouse.down()
  await page.mouse.move(handle.x + 52, handle.y + 18)
  await page.waitForFunction(
    () => document.querySelector('[data-view=offset]').style.transform !== 'translate(0px, 0px)',
  )
  await page.mouse.up()
  await page.waitForFunction(
    () => document.querySelector('[data-view=offset]').style.transform === 'translate(0px, 0px)',
  )
  // Simulate unavailable WebGL even on hosts where the instanced path succeeded.
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : original.call(this, kind, ...args)
    }
  })
  await click('Fill')
  await see('Simplify')
  assert.deepEqual(await rgba(4, 4), [255, 45, 85, 255])

  await page.context().setOffline(true)
  await page.goto(pathToFileURL('dist/PocketSwift.html').href)
  await see('750 ml')
  await click('+ Add 250 ml')
  await see('1000 ml')
  await page.selectOption('#device', 'Foldable')
  await click('Fold')
  await page.setViewportSize({ width: 320, height: 720 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  await see('1000 ml')
  assert.equal(await ui.evaluate((n) => n.style.width), '345px')
  await page.selectOption('#zoom', '1')
  await click('Rotate')
  assert.equal(await ui.evaluate((n) => n.style.width), '780px')
  await click('Restart')
  await see('750 ml')
  assert.equal(await ui.evaluate((n) => n.style.width), '780px')
})
