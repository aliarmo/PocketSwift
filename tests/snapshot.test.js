import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from './playground.js'

test(
  'standalone snapshot has an opaque origin, no connections and offline controls',
  { timeout: 90000 },
  async (t) => {
    const { page, origin, see } = await playground(t)
    await page.goto(origin + '/?device=Foldable&orientation=landscape&theme=dark&fold=closed')
    await see('750 ml')
    await page.getByRole('button', { name: '+ Add 250 ml' }).click()
    await see('1000 ml')
    const wait = page.waitForEvent('popup')
    await page.click('#popout')
    const tab = await wait
    const errors = []
    tab.on('pageerror', (e) => errors.push(e.message))
    const viewer = tab.frameLocator('iframe')
    const screen = viewer.locator('#screen')
    await screen.getByText('750 ml').waitFor({ timeout: 10000 })
    assert.ok(tab.url().startsWith(origin + '/preview/'))
    assert.deepEqual(
      await screen.evaluate((el) => [
        self.origin,
        el.offsetWidth,
        el.offsetHeight,
        el.classList.contains('dark'),
      ]),
      ['null', 780, 345, true],
    )
    const network = await screen.evaluate(() =>
      fetch('/capabilities').then(
        () => true,
        () => false,
      ),
    )
    assert.equal(network, false)
    await tab.context().setOffline(true)
    await screen.getByRole('button', { name: '+ Add 250 ml' }).click()
    await screen.getByText('1000 ml').waitFor()
    await viewer.locator('#rotate').click()
    await screen.getByText('1000 ml').waitFor()
    assert.equal(await screen.evaluate((el) => el.offsetWidth), 345)
    await viewer.locator('#restart').click()
    await screen.getByText('750 ml').waitFor()
    await see('1000 ml')
    assert.deepEqual(errors, [])
  },
)

test('an unavailable simulator is greyed out and explains why on hover', { timeout: 60000 }, async (t) => {
  const { origin, page, ready } = await playground(t)
  await page.goto(origin)
  await ready()
  const hint = page.locator('#nativeHint')
  for (const id of ['#native', '#compare']) {
    assert.ok(await page.isDisabled(id))
    await page.hover('#web')
    assert.equal(await hint.isVisible(), false)
    await page.hover(id)
    assert.ok(await hint.isVisible())
    assert.match(await hint.textContent(), /Turned off by POCKET_NATIVE=0\. Browser preview works without it\./)
  }
})

test(
  'custom display dimensions, mobile export and isolated snapshot preserve the layout',
  { timeout: 120000 },
  async (t) => {
    const { origin, page, see, click, ui } = await playground(t)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(origin + '/?device=Custom&width=99999&height=864')
    await see('750 ml')
    const dimensions = () => ui.evaluate((el) => [el.offsetWidth, el.offsetHeight])
    assert.deepEqual(await dimensions(), [400, 864])
    await click('+ Add 250 ml')
    await page.click('#editSize')
    await page.fill('#width', '428')
    await page.fill('#height', '926')
    await page.selectOption('#insets', 'none')
    await page.click('#closeDisplay')
    assert.deepEqual(await dimensions(), [428, 926])
    await see('1000 ml')
    await page.click('#rotate')
    assert.deepEqual(await dimensions(), [926, 428])
    assert.equal(await page.isVisible('.system-bar'), false)
    await page.click('#more')
    for (const id of ['offline', 'offlineZip', 'export', 'popout'])
      assert.ok(await page.isVisible('#' + id))
    const event = page.waitForEvent('popup')
    await page.click('#popout')
    const tab = await event
    const screen = tab.frameLocator('iframe').locator('#screen')
    await screen.getByText('750 ml', { exact: true }).waitFor()
    assert.deepEqual(
      await screen.evaluate((el) => [
        el.offsetWidth,
        el.offsetHeight,
        el.style.getPropertyValue('--safe-top'),
      ]),
      [926, 428, '0px'],
    )
    await see('1000 ml')
    for (const width of [320, 375, 430, 640, 761, 899, 991, 1340]) {
      await page.setViewportSize({ width, height: 900 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    }
  },
)

test(
  'an explicit update reuses the preview URL and the viewer layout, failed builds preserve it',
  { timeout: 120000 },
  async (t) => {
    const { page, origin, see } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    const initial = page.waitForEvent('popup')
    await page.click('#popout')
    const tab = await initial
    const path = new URL(tab.url()).pathname
    const viewer = tab.frameLocator('iframe')
    const screen = viewer.locator('#screen')
    await screen.getByText('750 ml').waitFor()
    const prior = new URL(tab.url()).pathname
    assert.ok(path.startsWith('/preview/') || path === 'blank')
    await viewer.locator('#rotate').click()
    await tab.waitForURL((url) => url.searchParams.get('orientation') === 'landscape')
    const original = await page.inputValue('#source')
    await page.fill('#source', original + '\nthis is a compiler error')
    await page.click('#popout')
    await page.locator('#error:not([hidden])').waitFor()
    await screen.getByRole('button', { name: '+ Add 250 ml' }).click()
    await screen.getByText('1000 ml').waitFor()
    await page.fill('#source', original.replace('cups = 3', 'cups = 5'))
    await page.click('#popout')
    await screen.getByText('1250 ml').waitFor()
    assert.equal(new URL(tab.url()).pathname, prior)
    assert.equal(await screen.evaluate((el) => el.offsetWidth), 844)
    assert.equal(new URL(tab.url()).searchParams.get('orientation'), 'landscape')
    assert.equal(await tab.evaluate(() => self.opener), null)
    const other = page.waitForEvent('popup')
    await page.click('#popout', { modifiers: ['Shift'] })
    const copy = await other
    await copy.frameLocator('iframe').getByText('1250 ml').waitFor()
    assert.notEqual(new URL(copy.url()).pathname, prior)
    assert.equal(await screen.evaluate((el) => el.offsetWidth), 844)
  },
)

test('snapshot authorization is single use even under concurrent replacement', async () => {
  const { snapshot } = await import('../snapshots.js')
  const original = await snapshot('First')
  await assert.rejects(snapshot('Invalid', { id: original.id }), (e) => e.statusCode === 409)
  const contenders = await Promise.allSettled([
    snapshot('Second', original),
    snapshot('Third', original),
  ])
  const winners = contenders.filter((r) => r.status === 'fulfilled')
  assert.equal(winners.length, 1)
  assert.notEqual(winners[0].value.version, original.version)
  assert.equal(winners[0].value.url, original.url)
  await assert.rejects(snapshot('Stale', original), (e) => e.statusCode === 409)
})

test(
  'Swift Preview presets, full window, zoom and immersive mode preserve state',
  { timeout: 90000 },
  async (t) => {
    const { page, ui, origin, see, click } = await playground(t)
    await page.goto(origin + '/?device=Phone&zoom=0.5')
    await see('750 ml')
    const dimensions = () => ui.evaluate((el) => [el.offsetWidth, el.offsetHeight])
    assert.deepEqual(await dimensions(), [400, 864])
    assert.equal(await page.inputValue('#zoom'), '0.5')
    assert.equal(await page.isVisible('.system-bar'), false)
    await click('+ Add 250 ml')
    await page.selectOption('#device', 'Book')
    assert.deepEqual(await dimensions(), [480, 672])
    await page.click('#fold')
    assert.deepEqual(await dimensions(), [960, 672])
    await page.click('#rotate')
    assert.deepEqual(await dimensions(), [672, 960])
    await page.click('#fold')
    assert.deepEqual(await dimensions(), [672, 480])
    await page.click('#rotate')
    await page.selectOption('#device', 'Tablet')
    assert.deepEqual(await dimensions(), [832, 1200])
    await page.selectOption('#zoom', '1.25')
    await page.click('#pan')
    const viewport = page.locator('#canvas')
    const bounds = await viewport.boundingBox()
    const x = bounds.x + bounds.width / 2
    const y = bounds.y + bounds.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 106, y - 124, { steps: 6 })
    await page.mouse.up()
    const offset = () => viewport.evaluate((el) => [el.scrollLeft, el.scrollTop])
    assert.deepEqual(await offset(), [106, 124])
    await page.keyboard.press('Escape')
    assert.equal(await page.getAttribute('#pan', 'aria-pressed'), 'false')
    await page.selectOption('#zoom', '0')
    await page.locator('#pan').waitFor({ state: 'hidden' })
    assert.deepEqual(await offset(), [0, 0])
    await see('1000 ml')
    await page.selectOption('#device', 'Window')
    assert.deepEqual(
      await dimensions(),
      await page.locator('#canvas').evaluate((e) => [e.clientWidth, e.clientHeight]),
    )
    await page.click('#display')
    await page.click('#hideControls')
    await page.waitForFunction(() => document.querySelector('#screen').offsetWidth === innerWidth)
    assert.deepEqual(await dimensions(), [1380, 960])
    await see('1000 ml')
    await page.keyboard.press('Escape')
    await page.locator('#display').waitFor()
    await page.selectOption('#device', 'iPhone')
    await see('1000 ml')
    assert.deepEqual(await dimensions(), [390, 844])
    await page.goto(origin + '/?device=foldable&orientation=landscapeLeft&fold=folded&zoom=fit')
    await see('750 ml')
    assert.deepEqual(await dimensions(), [672, 480])
    await page.click('#fold')
    assert.deepEqual(await dimensions(), [672, 960])
  },
)
