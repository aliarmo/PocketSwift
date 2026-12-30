// Run against a freshly started PocketSwift process to measure cache misses.
// This launches a clean page per project and times the first UI commit,
// including HTTP time. Only the first build of a given program can be cold.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const base = process.argv[2] || 'http://127.0.0.1:4173'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  for (const example of [
    'Tide',
    'Prism',
    'Daybook',
    'Orbit',
    'FieldNotes',
    'Queue',
    'Swatches',
    'Kit',
    'Relay',
    'Closet',
    'Bloom',
  ]) {
    const page = await browser.newPage()
    page.setDefaultTimeout(90000)
    const ready = async () => {
      await page.waitForFunction(() => document.querySelector('#status.live, #error:not([hidden])'))
      assert.equal(
        await page.isVisible('#error'),
        false,
        (await page.innerText('#error')).slice(0, 300),
      )
      return Number((await page.innerText('#metrics')).match(/(\d+) ms/)[1])
    }
    await page.goto(base + '/?example=' + example)
    const first = await ready()
    const { gzip, wasm, http } = await page.evaluate(() => {
      const entry = performance
        .getEntriesByType('resource')
        .find((e) => e.name.endsWith('/compile'))
      return {
        gzip: entry.encodedBodySize,
        wasm: entry.decodedBodySize,
        http: Math.round(entry.duration),
      }
    })
    const cached = [],
      restart = []
    for (let i = 0; i < 3; i++) {
      await page.reload()
      cached.push(await ready())
      await page.click('#restart')
      restart.push(await ready())
    }
    const median = (xs) => xs.sort((a, b) => a - b)[1]
    const requests = await page.evaluate(
      () =>
        performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/compile')).length,
    )
    assert.equal(requests, 1, 'Restart issued a second build request')
    console.log(
      JSON.stringify({
        example,
        first,
        http,
        cached: median(cached),
        restart: median(restart),
        gzip,
        wasm,
      }),
    )
    await page.close()
  }
} finally {
  await browser.close()
}
