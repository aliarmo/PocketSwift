import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from './playground.js'

test(
  'Swift Tasks and actors wake on demand, cancel on id and visibility changes',
  { timeout: 90000 },
  async (t) => {
    const { page, ui, origin, click, see, ready } = await playground(t)
    await page.addInitScript(() => {
      window.wakes = 0
      const send = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (data, ...args) {
        if (data.phase === 14) window.wakes++
        return send.call(this, data, ...args)
      }
    })
    await page.goto(origin)
    await see('750 ml')
    await page.locator('#openFiles').setInputFiles('tests/fixtures/Async.swift')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await page.click('#run')
    await ready()
    page.setDefaultTimeout(5500)
    await see('Loading 1')
    await click('Next')
    await see('Cancelled 1')
    await see('Loaded 2')
    await click('Next')
    await see('Loading 3')
    await click('Hide')
    await see('Cancelled 2')
    await click('Run task')
    await see('Count 1')
    await click('Run task')
    await see('Count 2')
    await page.waitForTimeout(710)
    assert.ok(!(await ui.innerText()).includes('Loaded 3'))
    await click('Show')
    await see('Loaded 3')
    const wakes = await page.evaluate(() => window.wakes)
    assert.ok(wakes > 0)
    await page.waitForTimeout(150)
    assert.equal(await page.evaluate(() => window.wakes), wakes)
    await page.click('#restart')
    await ready()
    await see('Count 0')
    await see('Cancelled 0')
  },
)
