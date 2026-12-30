import assert from 'node:assert/strict'
import test from 'node:test'
import { playground } from './playground.js'

test(
  'onAppear, local spring transactions and cancellation across devices',
  { timeout: 120000 },
  async (t) => {
    const { page, origin, ui, click, see, ready } = await playground(t)
    await page.goto(origin + '/?example=Relay')
    await ready()
    await see('Relay')
    await page.waitForFunction(() =>
      document.getAnimations().some((a) => a.effect.getTiming().iterations === Infinity),
    )
    await click('Pause')
    await see('MANUAL')
    await page.waitForFunction(() => document.getAnimations().length === 0)
    await click('Send across')
    await page.waitForFunction(() =>
      document.getAnimations().some((a) => a.effect.getTiming().easing.startsWith('linear(')),
    )
    const spring = await ui.evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .map((a) => [a.effect.target.dataset.view, a.effect.getTiming().delay]),
    )
    assert.equal(spring.filter(([kind]) => kind === 'offset').length, 12)
    assert.equal(spring.filter(([kind]) => kind === 'rotation').length, 12)
    assert.ok(Math.abs(Math.max(...spring.map((x) => x[1])) - 275) < 1)
    await page.waitForFunction(() => document.getAnimations().length === 0)
    async function fits() {
      await page.waitForFunction(
        () => {
          const card = document
            .querySelector('#screen [data-view=geometry]')
            ?.getBoundingClientRect()
          const bars = document.querySelectorAll('#screen [data-view=rotation]')
          return (
            card &&
            bars.length === 12 &&
            [...bars].every((node) => {
              const rect = node.getBoundingClientRect()
              return (
                rect.width > 0 &&
                rect.left >= card.left &&
                rect.right <= card.right &&
                rect.top >= card.top &&
                rect.bottom <= card.bottom
              )
            })
          )
        },
        null,
        { timeout: 6000 },
      )
    }
    await fits()
    await click('Linear')
    await page.waitForFunction(() =>
      document.getAnimations().some((a) => a.effect.getTiming().easing === 'linear'),
    )
    await click('Ease')
    await page.waitForFunction(() =>
      document.getAnimations().some((a) => a.effect.getTiming().easing === 'ease-in-out'),
    )
    await page.waitForFunction(() => document.getAnimations().length === 0)
    for (const kind of ['iPad', 'Duo', 'Foldable', 'iPhone']) {
      await page.selectOption('#device', kind)
      if (kind === 'Foldable') await page.click('#fold')
      await fits()
      await page.click('#rotate')
      await fits()
      await page.click('#rotate')
    }
    await click('Play')
    await page.waitForFunction(() =>
      document.getAnimations().some((a) => a.effect.getTiming().iterations === Infinity),
    )
    await page.click('#restart')
    await ready()
    await see('Passes · 0')
  },
)
