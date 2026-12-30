import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { playground } from './playground.js'

// Hitting the Browser's buttons must change the *native* app. A missed
// selection gives the wrong color even when the menu itself disappears.
test(
  'linked toolbar, menu and anchored confirmation on iPhone',
  { timeout: 1200000 },
  async (t) => {
    const { page, ui, origin, ready, see, click } = await playground(t, { native: true })
    await page.goto(origin)
    await see('750 ml')
    await page.locator('#openFiles').setInputFiles('tests/fixtures/Toolbar.swift')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await page.click('#compare')
    await ready()
    const id = (await readFile('.tools/devices/iPhone', 'utf8')).trim()
    const { stdout } = await promisify(execFile)('xcrun', [
      'simctl',
      'list',
      'devices',
      'booted',
      '-j',
    ])
    const [runtime, devices] =
      Object.entries(JSON.parse(stdout).devices).find(([, list]) =>
        list.some((device) => device.udid === id),
      ) || []
    const device = devices?.find((device) => device.udid === id)
    if (!runtime?.includes('.iOS-27-') || !device?.deviceTypeIdentifier.endsWith('.iPhone-17'))
      return t.skip('Linked menu geometry was calibrated with an iPhone 17 running iOS 27')

    const matches = (channel) =>
      page.waitForFunction(
        (channel) => {
          const c = document.querySelector('#glass canvas')
          if (c?.dataset.codec !== 'H.264') return false
          const rgb = c.getContext('2d').getImageData(c.width / 2, c.height * 0.52, 1, 1).data
          return (
            rgb[channel] > rgb[(channel + 1) % 3] + 60 && rgb[channel] > rgb[(channel + 2) % 3] + 60
          )
        },
        channel,
        { timeout: 20000, polling: 80 },
      )
    await see('Count 0')
    await matches(0)
    await page.click('#linkTouches')
    await click('Add')
    await see('Count 1')
    await matches(1)
    const select = async (name) => {
      await click('Actions')
      // Let UIKit complete its presentation transition before the next tap.
      await page.waitForTimeout(850)
      await ui.getByRole('menuitem', { name, exact: true }).click({ timeout: 10000 })
    }
    await select('Add two')
    await see('Count 3')
    await matches(2)
    await page.waitForTimeout(480)
    await select('Reset')
    await page.waitForTimeout(1500)
    await ui.getByRole('button', { name: 'Remove 3' }).click({ timeout: 10000 })
    await see('Count 0')
    await matches(0)
  },
)
