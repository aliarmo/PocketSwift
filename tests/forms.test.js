import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { playground } from './playground.js'
import { pathToFileURL } from 'node:url'

test(
  'scoped observable models, programmatic focus, stepper bounds and changing safe areas',
  { timeout: 120000 },
  async (t) => {
    const { page, origin, ready, ui, see, click } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    await page.locator('#openFiles').setInputFiles('tests/fixtures/Editor.swift')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await page.click('#run')
    await ready()
    const focus = (field) =>
      page.waitForFunction(
        (expected) => (document.activeElement.placeholder || '') === expected,
        field,
        { timeout: 4000 },
      )
    await focus('Name')
    // Send the whole burst while Swift is still responding to the first
    // native focus event. No frame may replay an outdated selection.
    await ui.evaluate(root=>{
      const name=root.querySelector('[placeholder=Name]')
      const bio=root.querySelector('[placeholder=Bio]')
      for(let i=0;i<4;i++){bio.focus();name.focus()}
      root.addEventListener('focusin',()=>root.dataset.replayed='yes',{once:true})
    })
    await page.keyboard.insertText('晓雨')
    await see('Member · 晓雨 · 1')
    assert.equal(await ui.getAttribute('data-replayed'),null)
    await page.keyboard.press('Enter')
    await focus('Bio')
    await page.keyboard.insertText('同学')
    await page.keyboard.press('Enter')
    await focus('')
    await see('Member · 晓雨 · 1')
    await ui.getByText('Settings', { exact: true }).click()
    const minus = ui.getByRole('button', { name: '−', exact: true })
    const plus = ui.getByRole('button', { name: '+', exact: true })
    assert.ok(await minus.isDisabled())
    await plus.click()
    await see('Member · 晓雨 · 2')
    assert.ok(await plus.isDisabled())
    await click('Swap account')
    await see('Member ·  · 1')
    await click('Edit name')
    await focus('Name')
    await page.keyboard.insertText('Sam')
    await see('Member · Sam · 1')
    await click('Swap account')
    await see('Member · 晓雨 · 2')
    await see('Insets · 62 · 0')
    await page.click('#rotate')
    await see('Insets · 0 · 54')
    await page.selectOption('#device', 'Duo')
    await see('Insets · 82 · 0')
    await page.click('#fold')
    await see('Insets · 52 · 0')
    await page.click('#rotate')
    await see('Insets · 0 · 84')
  },
)

test(
  'SwiftUI and UIKit share device traits, independent of CSS zoom and the fold angle',
  { timeout: 120000 },
  async (t) => {
    const { page, origin, ready, see, click } = await playground(t)
    await page.goto(origin + '/?device=phone')
    await see('750 ml')
    await page.locator('#openFiles').setInputFiles('tests/fixtures/Traits.swift')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await page.click('#run')
    await ready()
    const verify = async (display, width, height, scale, top, direction, pad = false) => {
      await see(display)
      await see(width + ' width')
      await see(height + ' height')
      await see(width === 'Compact' ? 'Narrow' : 'Wide')
      await see(pad ? 'Tablet' : 'Handset')
      await see('Scale ' + [scale, scale, scale].join(' / '))
      await see('Safe ' + top + ' / 16')
      await see('Direction ' + direction)
      await see('Count 1')
    }
    await click('Count 0')
    await verify('400 × 864', 'Compact', 'Regular', 3, 32, 1)
    await page.selectOption('#device', 'Book')
    await verify('480 × 672', 'Compact', 'Regular', 3, 32, 1)
    await page.click('#fold')
    await verify('960 × 672', 'Regular', 'Regular', 2, 24, 1)
    await page.click('#rotate')
    await verify('672 × 960', 'Regular', 'Regular', 2, 24, 4)
    await page.click('#fold')
    await verify('672 × 480', 'Compact', 'Compact', 3, 24, 4)
    await page.selectOption('#device', 'Tablet')
    await page.selectOption('#zoom', '0.5')
    await verify('1200 × 832', 'Regular', 'Regular', 2, 24, 4, true)
    await page.click('#rotate')
    await verify('832 × 1200', 'Regular', 'Regular', 2, 24, 2, true)
    await page.click('#rotate')
    await verify('1200 × 832', 'Regular', 'Regular', 2, 24, 3, true)
    await page.click('#rotate')
    await verify('832 × 1200', 'Regular', 'Regular', 2, 24, 1, true)
    const wait = page.waitForEvent('download')
    await page.click('#offline')
    const dir = await mkdtemp(join(tmpdir(), 'pocketswift-traits-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'Traits.html')
    await (await wait).saveAs(file)
    await page.context().setOffline(true)
    const url = pathToFileURL(file)
    url.search = 'device=foldable&fold=open&orientation=landscapeLeft&zoom=fit'
    await page.goto(url.href)
    await click('Count 0')
    await verify('960 × 672', 'Regular', 'Regular', 2, 24, 1)
  },
)
