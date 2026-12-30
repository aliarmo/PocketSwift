import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from './playground.js'

test(
  'Worker timers, cancellation and absence of polling after the view disappears',
  { timeout: 120000 },
  async (t) => {
    const { page, ui, origin, ready, click, see } = await playground(t)
    await page.addInitScript(() => {
      window.wakeups = 0
      const original = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (data, ...args) {
        if (data.phase === 14) window.wakeups++
        return original.call(this, data, ...args)
      }
    })
    await page.goto(origin)
    await see('750 ml')
    await page.locator('#openFiles').setInputFiles('tests/fixtures/Timers.swift')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await page.click('#run')
    await ready()
    await click('Start')
    await see('Finished')
    await see('Fired · 3')
    await see('Cancelled')
    await click('Subscribe')
    await page.waitForFunction(() =>
      /Received · [2-9]/.test(document.querySelector('#screen').textContent),
    )
    await click('Unsubscribe')
    await ui.getByText('Connected').waitFor({ state: 'hidden' })
    const sample = () =>
      page.evaluate(() => [window.wakeups, document.querySelector('#screen').textContent])
    await page.waitForTimeout(100)
    const stopped = await sample()
    assert.ok(stopped[0] >= 5)
    await page.waitForTimeout(250)
    assert.deepEqual(await sample(), stopped)
    await click('Subscribe')
    await page.waitForFunction((n) => window.wakeups > n, stopped[0])
    await page.click('#restart')
    await ready()
    await see('Fired · 0')
    await see('Received · 0')
  },
)
