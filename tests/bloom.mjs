// A tuned draft must take the same literals to SwiftUI on iOS and the
// browser, without a simulator-only version of the example.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { playground } from './playground.js'

test(
  'live Bloom → matching Swift literals in Compare → linked pause → portable report',
  { timeout: 600000 },
  async (t) => {
    const { origin, page, ready, see, click } = await playground(t, { native: true })
    const builds = []
    await page.route(origin + '/native', (route) => {
      const data = route.request().postDataJSON()
      data.scope = 'demo-check:Bloom'
      builds.push(data)
      return route.continue({ postData: JSON.stringify(data) })
    })
    await page.setViewportSize({ width: 1580, height: 950 })
    await page.goto(origin + '/?example=Bloom')
    await ready()
    await page.getByRole('slider', { name: 'Petals', exact: true }).press('End')
    await page.getByRole('button', { name: 'Tidal', exact: true }).click()
    await see('15 petals · 62 layers')
    await see('Tidal pool')
    const draft = await page.inputValue('#source')
    assert.doesNotMatch(draft, /PocketTuning/)
    assert.match(draft, /let petals = 15\b/)
    assert.match(draft, /let palette = 1\b/)
    await page.click('#compare')
    await ready()
    assert.equal(builds.length, 1)
    assert.deepEqual(builds[0].files, [{ name: 'Bloom.swift', source: draft }])
    assert.ok(await page.locator('#livePanel').isHidden())
    await see('Tidal pool')
    // Check the dominant ink of the actual streamed iPhone canvas.
    await page.waitForFunction(
      () => {
        const c = document.querySelector('#glass canvas')
        if (!c?.width || !c.height) return false
        const size = 128
        const ctx = document.createElement('canvas').getContext('2d')
        ctx.canvas.width = ctx.canvas.height = size
        ctx.drawImage(
          c,
          c.width * 0.1,
          c.height * 0.31,
          c.width * 0.8,
          c.height * 0.37,
          0,
          0,
          size,
          size,
        )
        const pixels = ctx.getImageData(0, 0, size, size).data
        let blue = 0
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 2] - pixels[i] > 60) blue++
        return blue > 1200
      },
      null,
      { timeout: 15000 },
    )
    await page.click('#linkTouches')
    await click('Pause')
    await see('Play')
    await page.waitForTimeout(800)
    await page.click('#inspect')
    await page.click('[data-layer=diff]')
    await page.check('#excludeBars')
    const stats = JSON.parse(await page.getAttribute('#inspector output', 'data-stats'))
    assert.ok(stats.changed > 0 && stats.mean < 18, JSON.stringify(stats))
    const saved = page.waitForEvent('download')
    await page.click('#saveReport')
    const file = await saved
    const bytes = await readFile(await file.path())
    assert.equal(file.suggestedFilename(), 'PocketSwift-Comparison.html')
    assert.ok(!bytes.includes('struct Bloom: View'))
    assert.ok(!bytes.includes('demo-check:Bloom'))
    if (process.env.BLOOM_REPORT) await file.saveAs(process.env.BLOOM_REPORT)
    await page.click('#closeInspection')
    await page.click('#web')
    await ready()
    await see('15 petals · 62 layers')
    assert.ok(await page.locator('#livePanel').isVisible())
  },
)
