import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { playground, prismMaterial } from '../tests/playground.js'
import { comparisonHTML } from '../web/report.js'

// Fixed first states, identical targets on both sides. No previous interaction,
// no permission grants and no app data from the user's own simulators.
test('compare browser snapshots with iOS in logical points', { timeout: 1200000 }, async (t) => {
  const { page, origin, ready } = await playground(t, { native: true })
  // The benchmark must never photograph a user's notes or saved photos
  // from a previous manual run on a PocketSwift simulator. Keep the source
  // identical and separate only the bundle's persistent data namespace.
  await page.route(origin + '/native', (route) => {
    const body = route.request().postDataJSON()
    body.scope = 'fidelity:' + body.scope
    return route.continue({ postData: JSON.stringify(body) })
  })
  await page.setViewportSize({ width: 1560, height: 1024 })
  const dir = process.env.FRAMES || 'dist/fidelity'
  await mkdir(dir, { recursive: true })
  const examples =
    'Prism,Cobalt,Tide,Kit,Queue,FieldNotes,Closet,Daybook,Swatches,Relay,Orbit,Bloom'.split(',')
  const cases = process.env.CASES ? process.env.CASES.split(',') : examples
  const results = []
  for (const name of cases) {
    assert.ok(examples.includes(name), 'Unknown example: ' + name)
    const model = name === 'Prism' || name === 'Cobalt'
    await page.goto(origin + '/?example=' + encodeURIComponent(model ? 'Prism' : name))
    await ready()
    assert.ok(await page.isEnabled('#compare'), 'Start on a Mac with Xcode and an iOS runtime')
    if (model || name === 'Orbit' || name === 'Relay' || name === 'Bloom') {
      const source = await page.inputValue('#source')
      const flag = model ? 'spinning' : name === 'Bloom' ? 'playing' : 'running'
      assert.ok(source.includes(flag + ' = true'))
      let still = source.replace(flag + ' = true', flag + ' = false')
      // An idle TimelineView still receives its own initial date. Pin the
      // orbits to the same nonzero phase on both platforms for this run.
      if (name === 'Orbit') {
        assert.ok(still.includes('tick.date.timeIntervalSinceReferenceDate'))
        still = still.replace('tick.date.timeIntervalSinceReferenceDate', '3.25')
      }
      await page.fill(
        '#source',
        name === 'Cobalt' ? still.replace('alternate = false', 'alternate = true') : still,
      )
    }
    await page.click('#compare')
    await ready()
    await page.locator('#inspect').waitFor()
    if (model) await prismMaterial(page, name === 'Cobalt' ? 'cool' : 'warm')
    await page.waitForTimeout(1000)
    await page.click('#inspect')
    const dialog = page.locator('#inspector')
    const measurements = async () => {
      const stats = JSON.parse(await dialog.locator('output').getAttribute('data-stats'))
      assert.ok(stats.samples > 0 && stats.changed >= 0 && stats.changed <= stats.samples)
      assert.ok(Number.isFinite(stats.mean) && stats.mean >= 0 && stats.mean <= 255)
      assert.equal(stats.threshold, 32)
      return { ...stats, percent: +((stats.changed * 100) / stats.samples).toFixed(2) }
    }
    for (const mode of ['web', 'ios', 'diff']) {
      await dialog.locator('[data-layer=' + mode + ']').click()
      if (mode === 'diff') {
        await page.uncheck('#excludeBars')
        const full = await measurements()
        await page.check('#excludeBars')
        const content = await measurements()
        assert.ok(content.samples < full.samples)
        const { width, height } = await dialog
          .locator('canvas')
          .evaluate((c) => ({ width: c.width, height: c.height }))
        assert.equal(full.samples, width * height)
        const bounds = JSON.parse(await dialog.getAttribute('data-bounds'))
        results.push({ name, width, height, full, content, bounds })
        console.log(JSON.stringify(results.at(-1)))
      }
      const wait = page.waitForEvent('download')
      await page.click('#saveInspection')
      await (await wait).saveAs(dir + '/' + name + '-' + mode + '.png')
    }
    await page.click('#closeInspection')
  }
  await writeFile(join(dir, 'results.json'), JSON.stringify(results, null, 2) + '\n')
  const template = await readFile(new URL('../web/report.html', import.meta.url), 'utf8')
  for (const record of results) {
    for (const layer of ['web', 'ios', 'diff']) {
      const bytes = await readFile(join(dir, record.name + '-' + layer + '.png'))
      assert.equal(bytes.readUInt32BE(16), record.width)
      assert.equal(bytes.readUInt32BE(20), record.height)
      record[layer] = 'data:image/png;base64,' + bytes.toString('base64')
    }
  }
  const report = comparisonHTML(template, await readFile('dist/host.wasm'), results)
  const path = join(dir, 'index.html')
  await writeFile(path, report)
  // The report must be portable even after the server shuts down.
  await page.context().setOffline(true)
  await page.goto(pathToFileURL(path).href)
  assert.equal(await page.locator('nav button').count(), results.length)
  for (const [index, item] of results.entries()) {
    if (results.length > 1) await page.locator('nav button').nth(index).click()
    await page.locator('output[data-stats]').waitFor()
    const stats = JSON.parse(await page.locator('output').getAttribute('data-stats'))
    for (const key of ['samples', 'changed', 'mean', 'threshold'])
      assert.equal(stats[key], item.content[key])
    await page.fill('#threshold', '255')
    assert.equal(JSON.parse(await page.getAttribute('output', 'data-stats')).changed, 0)
    await page.click('#reset')
  }
  assert.equal(await page.innerText('#name'), results.at(-1).name)
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())))
  await page.click('#split')
  await page.locator('#cut').press('Home')
  assert.equal(await page.inputValue('#cut'), '0')
  await page.setViewportSize({ width: 360, height: 780 })
  if (results.length > 1) await page.selectOption('select', '0')
  assert.equal(await page.innerText('#name'), results[0].name)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360)
})
