// Run against a dedicated local server. The timer includes the worker round-trip and DOM commit, not paint.
import { chromium } from 'playwright-core'
const origin = process.argv[2] || 'http://127.0.0.1:4173'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage()
  await page.goto(origin)
  await page.getByText('750 ml', { exact: true }).waitFor()
  // Agent opens first when Claude Code is available. The baseline has no such switch.
  if (!(await page.isVisible('#source'))) await page.click('#sourceMode')
  console.log('Chrome', browser.version(), origin)
  for (const rows of [10, 500, 2000]) {
    const source = String.raw`import SwiftUI
@main struct Bench: App { var body: some Scene { WindowGroup { Board() } } }
struct Board: View {
    @State var count = 0
    var body: some View {
        VStack {
            Button("Increment") { count += 1 }
            Text("Value \(count)")
            ScrollView {
                VStack {
                    ForEach(0..<${rows}, id: \.self) { i in
                        Text("Row \(i)").padding(2)
                    }
                }
            }
        }
    }
}`
    await page.fill('#source', source)
    const start = Date.now()
    await page.click('#run')
    await page.waitForFunction(
      () =>
        document.querySelector('#error:not([hidden])') ||
        document.querySelector('#screen')?.innerText.includes('Value 0'),
    )
    if (await page.isVisible('#error')) throw Error(await page.innerText('#error'))
    const launchMs = Date.now() - start
    const result = await page.evaluate(async () => {
      const screen = document.querySelector('#screen')
      const original = screen.querySelector('button')
      const durations = []
      let added = 0,
        removed = 0,
        i = 0
      await new Promise((resolve, reject) => {
        let start
        const watchdog = setTimeout(() => reject(Error('missing commit')), 60000)
        function next() {
          const btn = screen.querySelector('button')
          start = performance.now()
          btn.click()
        }
        const observer = new MutationObserver((records) => {
          const elapsed = performance.now() - start
          if (i++ >= 15) {
            durations.push(elapsed)
            for (const r of records) {
              for (const node of r.addedNodes)
                if (node.nodeType === 1) added += 1 + node.querySelectorAll('*').length
              for (const node of r.removedNodes)
                if (node.nodeType === 1) removed += 1 + node.querySelectorAll('*').length
            }
          }
          if (i < 115) return next()
          clearTimeout(watchdog)
          observer.disconnect()
          if (!screen.textContent.includes('Value 115')) reject(Error('wrong final counter'))
          resolve()
        })
        observer.observe(screen, { subtree: true, childList: true, characterData: true })
        next()
      })
      durations.sort((a, b) => a - b)
      return {
        p50: durations[49],
        p95: durations[94],
        added,
        removed,
        reused: original === screen.querySelector('button'),
      }
    })
    console.log(JSON.stringify({ rows, launchMs, ...result }))
  }
} finally {
  await browser.close()
}
