// Measure input → the updated Swift scene, not time to move a native HTML
// slider. The final rAF is a scheduling boundary, not display scan-out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from '../tests/playground.js'

test(
  'Bloom updates across one Swift instance without a compiler or network',
  { timeout: 120000 },
  async (t) => {
    const { page, origin, click, see } = await playground(t)
    const workers = [],
      network = []
    page.on('worker', (w) => workers.push(w))
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) network.push(r.url())
    })
    for (const [name, path] of [
      ['Editor', '/?example=Bloom'],
      ['Play', '/play'],
    ]) {
      await page.goto(origin + path)
      await see('Solar flare')
      await click('Pause')
      await see('Play')
      const initial = workers.at(-1)
      await page.context().setOffline(true)
      const before = network.length
      const metrics = await page.evaluate(async () => {
        const slider = document.querySelector('input[type=range][aria-label=Petals]')
        const screen = document.querySelector('#screen')
        const drawing = () => screen.querySelector('[data-view=canvas]').drawing
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
        const samples = []
        const n = 60,
          warmup = 8
        await frame()
        await frame()
        for (let i = 0; i < n + warmup; i++) {
          await wait(5 + ((i * 11) % 19))
          const tick = (i * 5) % 13
          const label = tick + 3 + ' petals'
          const old = drawing()
          let start
          const commit = new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              observer.disconnect()
              reject(Error('Missing Swift update for ' + label))
            }, 2000)
            const observer = new MutationObserver(() => {
              if (!screen.textContent.includes(label) || old === drawing()) return
              const end = performance.now()
              clearTimeout(timer)
              observer.disconnect()
              resolve(end)
            })
            observer.observe(screen, { subtree: true, characterData: true, childList: true })
          })
          slider.value = tick
          const event = new Event('input', { bubbles: true })
          start = performance.now()
          slider.dispatchEvent(event)
          const end = await commit
          await frame()
          if (i >= warmup)
            samples.push({ scene: end - start, nextFrame: performance.now() - start })
        }
        function stats(key) {
          const timings = samples.map((s) => s[key]).sort((a, b) => a - b)
          const percentile = (p) => Number(timings[Math.ceil(timings.length * p) - 1].toFixed(2))
          return { p50: percentile(0.5), p95: percentile(0.95) }
        }
        return { samples: n, scene: stats('scene'), nextFrame: stats('nextFrame') }
      })
      assert.equal(workers.at(-1), initial)
      assert.equal(page.workers().length, 1)
      assert.deepEqual(network.slice(before), [])
      await see('Play')
      if (name === 'Editor') assert.match(await page.inputValue('#source'), /let petals = 13\b/)
      console.log(JSON.stringify({ name, ...metrics, unit: 'ms', network: 0, workers: 1 }))
      await page.context().setOffline(false)
    }
  },
)
