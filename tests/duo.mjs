import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { playground } from './playground.js'

// Check the rendered iOS pixels in framebuffer coordinates. The two physical
// displays have different upright orientations, including after rotation.
test(
  'Duo keeps state and maps touch through both panels and rotations',
  { timeout: 1200000 },
  async (t) => {
    const { page, origin, ready, see } = await playground(t, { native: true })
    if (!(await (await fetch(origin + '/capabilities')).json()).foldable)
      return t.skip('No iPhone Duo runtime')
    await page.goto(origin + '/?device=Duo')
    await see('750 ml')
    await page.fill('#source', await readFile('tests/fixtures/Panels.swift', 'utf8'))
    await page.click('#compare')
    await ready()
    async function panels(width, height, angle, green) {
      await page.waitForFunction(
        ({ width, height, angle, green }) => {
          const screen = document.querySelector('#screen')
          const ios = document.querySelector('#glass canvas')
          const web = screen.querySelector('[data-view=shape] canvas')
          if (
            !web ||
            !ios ||
            ios.dataset.codec !== 'H.264' ||
            screen.offsetWidth !== width ||
            screen.offsetHeight !== height ||
            !ios.style.transform.includes('rotate(' + angle + 'deg)')
          )
            return false
          function matches(c, x, y, color) {
            const [r, g, b] = c.getContext('2d').getImageData(c.width * x, c.height * y, 1, 1).data
            return (
              Math.max(Math.abs(r - color[0]), Math.abs(g - color[1]), Math.abs(b - color[2])) < 24
            )
          }
          // Both the old panel and a dimmed launch transition can already
          // look red. Wait for both bands at full intensity before the tap.
          const upper = green ? [52, 199, 89] : [255, 56, 60]
          const sample = (x, y, rgb) =>
            matches(
              ios,
              angle === -90 ? 1 - y : angle === 90 ? y : x,
              angle === -90 ? x : angle === 90 ? 1 - x : y,
              rgb,
            )
          if (
            !matches(web, 0.5, 0.5, upper) ||
            ![0.25, 0.75].every((x) => sample(x, 0.25, upper) && sample(x, 0.75, [0, 136, 255]))
          ) {
            delete ios.stableSample
            return false
          }
          const key = [width, height, angle, green].join('/')
          if (ios.stableSample?.key !== key) ios.stableSample = { key, since: performance.now() }
          // The first visible landscape frame can precede iOS accepting
          // touches. Tap it immediately to exercise the native input queue.
          return angle === -90 || performance.now() - ios.stableSample.since >= 350
        },
        { width, height, angle, green },
        { timeout: 25000 },
      )
    }
    async function tap() {
      for (const id of ['#screen', '#glass canvas']) {
        const box = await page.locator(id).boundingBox()
        await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25)
      }
    }
    await panels(951, 669, 90, false)
    await page.click('#linkTouches')
    const web = await page.locator('#screen').boundingBox()
    await page.mouse.click(web.x + web.width * 0.25, web.y + web.height * 0.25)
    await panels(951, 669, 90, true)
    await page.click('#linkTouches')
    await page.click('#fold')
    await panels(466, 678, 0, true)
    await page.click('#rotate')
    await panels(678, 466, -90, true)
    await tap()
    await panels(678, 466, -90, false)
    await page.click('#fold')
    await panels(669, 951, 0, false)
    await page.click('#rotate')
    await panels(951, 669, 90, false)
  },
)
