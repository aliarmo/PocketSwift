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
  const see = (text) => page.getByText(text, { exact: true }).waitFor()
  await page.goto(origin)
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
  await click('↓ Export ZIP')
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
  await page.context().setOffline(true)
  await page.goto(pathToFileURL('dist/PocketSwift.html').href)
  await see('750 ml')
  await click('+ Add 250 ml')
  await see('1000 ml')
})
