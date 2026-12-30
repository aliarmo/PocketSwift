// Measure the first DOM commit of a file:// viewer with HTTP disabled. This
// includes HTML parsing, decompression, compilation, and Worker initialization.
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { stat } from 'node:fs/promises'
import assert from 'node:assert/strict'

const paths = process.argv.slice(2)
if (!paths.length) paths.push('dist/Closet.html', 'dist/Prism.html')
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  for (const file of paths) {
    const url = pathToFileURL(file).href
    const size = (await stat(file)).size
    const times = []
    for (let i = 0; i < 7; i++) {
      const page = await browser.newPage({ offline: true, viewport: { width: 900, height: 1000 } })
      const requests = [],
        errors = []
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) requests.push(r.url())
      })
      page.on('pageerror', (e) => errors.push(e.message))
      await page.addInitScript(() => {
        const observer = new MutationObserver(() => {
          const first = document.querySelector('#screen [data-view]')
          if (!first) return
          window.firstUI = performance.now()
          observer.disconnect()
        })
        observer.observe(document, { subtree: true, childList: true })
      })
      await page.goto(url)
      await page.waitForFunction(() => window.firstUI !== undefined, undefined, { timeout: 10000 })
      times.push(Math.round(await page.evaluate(() => window.firstUI)))
      await page.close()
      assert.deepEqual(errors, [])
      assert.deepEqual(requests, [])
    }
    console.log(
      JSON.stringify({ file, size, firstUI: times, median: [...times].sort((a, b) => a - b)[3] }),
    )
  }
} finally {
  await browser.close()
}
