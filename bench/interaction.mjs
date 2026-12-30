import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { playground } from '../tests/playground.js'

// Use the same pointer release and the same visual signal on both paths.
// Sampling on rAF includes frame scheduling and canvas readback. It does
// not measure the physical display or time spent holding down a button.
test('Linked input to changed pixels in Browser and iOS', { timeout: 1200000 }, async (t) => {
  const { page, ui, origin, ready, see } = await playground(t, { native: true })
  await page.goto(origin)
  await see('750 ml')
  await page.fill('#source', await readFile('tests/fixtures/Panels.swift', 'utf8'))
  await page.click('#compare')
  await ready()
  await page.waitForSelector('#glass canvas[data-codec="H.264"]')
  await page.click('#linkTouches')
  await page.evaluate(() => {
    const selectors = { web: '#screen [data-view=shape] canvas', ios: '#glass canvas' }
    function isColor(side, green) {
      const c = document.querySelector(selectors[side])
      if (!c?.width || !c.height) return false
      const [r, g, b] = c.getContext('2d').getImageData(c.width * 0.25, c.height * 0.25, 1, 1).data
      return green ? g > r + 80 && g > b + 60 : r > g + 90 && r > b + 90
    }
    const samples = (window.tapSamples = [])
    window.bothRed = () => isColor('web', false) && isColor('ios', false)
    document.addEventListener(
      'pointerup',
      (event) => {
        if (!event.target.closest('#screen')) return
        const start = performance.now()
        const green = samples.length % 2 === 0
        const sample = {}
        function check() {
          for (const side of ['web', 'ios']) {
            if (!(side in sample) && isColor(side, green)) sample[side] = performance.now() - start
          }
          if ('web' in sample && 'ios' in sample) samples.push(sample)
          else if (performance.now() - start < 5000) requestAnimationFrame(check)
        }
        requestAnimationFrame(check)
      },
      true,
    )
  })
  await page.waitForFunction(() => window.bothRed(), null, { timeout: 20000 })
  const box = await ui.boundingBox()
  const warmup = 5
  const count = 30
  for (let i = 1; i <= warmup + count; i++) {
    // Vary the phase relative to the last frame to avoid measuring the
    // same point in the refresh cycle on every tap.
    await page.waitForTimeout(120 + ((i * 13) % 37))
    await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25)
    await page.waitForFunction((i) => window.tapSamples.length === i, i, { timeout: 6000 })
  }
  const measured = await page.evaluate((n) => window.tapSamples.slice(n), warmup)
  assert.equal(measured.length, count)
  for (const side of ['web', 'ios']) {
    const times = measured.map((x) => x[side]).sort((a, b) => a - b)
    const quantile = (p) => Number(times[Math.ceil(p * count) - 1].toFixed(1))
    console.log(
      JSON.stringify({ side, count, p50: quantile(0.5), p95: quantile(0.95), max: quantile(1) }),
    )
  }
})
