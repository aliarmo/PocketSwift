import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from './playground.js'

test(
  'local media selection, camera release and location choices',
  { timeout: 100000 },
  async (t) => {
    const { page, ui, origin, click, see, ready } = await playground(t)
    // Never grant the system camera or location. The only video source is a
    // blue canvas created inside the headless test page.
    await page.addInitScript(() => {
      window.requests = 0
      navigator.geolocation.getCurrentPosition = (done) => {
        window.requests++
        done({ coords: { latitude: 20.125, longitude: 12.125, accuracy: 5 } })
      }
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement('canvas')
        const ctx = c.getContext('2d')
        ctx.fillStyle = '#1073eb'
        ctx.fillRect(0, 0, 300, 150)
        window.synthetic = c.captureStream(10)
        return window.synthetic
      }
    })
    await page.goto(origin)
    await see('750 ml')
    await page.selectOption('#example', 'FieldNotes')
    await ready()
    const outbound = []
    page.on('request', (request) => outbound.push(request.url()))
    await page.context().setOffline(true)
    await click('Photos')
    const image = await page.evaluate(() => {
      let c = document.createElement('canvas')
      c.width = c.height = 16
      let ctx = c.getContext('2d')
      ctx.fillStyle = '#51ae22'
      ctx.fillRect(0, 0, 16, 16)
      return c.toDataURL().split(',')[1]
    })
    await ui
      .locator('input[type=file]')
      .setInputFiles({
        name: 'test.png',
        mimeType: 'image/png',
        buffer: Buffer.from(image, 'base64'),
      })
    const pixel = () =>
      ui
        .getByRole('img', { name: 'Selected photo' })
        .evaluate((c) => Array.from(c.getContext('2d').getImageData(0, 0, 1, 1).data))
    assert.deepEqual(await pixel(), [81, 174, 34, 255])
    const shot = async (label) => {
      await click('Camera')
      await click('Start camera')
      await ui.getByRole('button', { name: 'Take photo' }).waitFor()
      await click(label)
      await ui.getByRole('dialog').waitFor({ state: 'hidden' })
      assert.equal(await page.evaluate(() => window.synthetic.getTracks()[0].readyState), 'ended')
    }
    await shot('Cancel')
    assert.deepEqual(await pixel(), [81, 174, 34, 255])
    await shot('Take photo')
    const [r, g, b] = await pixel()
    assert.ok(r < 35 && g > 90 && g < 145 && b > 200)
    await click('Add location')
    await click('Use location')
    await see('20.125, 12.125')
    await click('Remove')
    await see('No photo yet')
    await click('Add location')
    await click('Don’t allow')
    await see('Location denied')
    assert.equal(await page.evaluate(() => window.requests), 1)
    assert.deepEqual(outbound, [])
  },
)

test(
  'touch pinch and rotation, Option-drag, double tap and long press in Field Notes',
  { timeout: 100000 },
  async (t) => {
    const { page, ui, origin, click, see } = await playground(t)
    await page.goto(origin + '/?example=FieldNotes')
    await see('No photo yet')
    await click('Photos')
    const image = Buffer.from(
      await page.evaluate(() => {
        const c = document.createElement('canvas')
        c.getContext('2d').fillRect(0, 0, c.width, c.height)
        return c.toDataURL().split(',')[1]
      }),
      'base64',
    )
    await ui
      .locator('input[type=file]')
      .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: image })
    const target = ui.locator('[data-view=clipped]').first()
    await target.waitFor()
    const { x, y, width, height } = await target.boundingBox()
    const cx = x + width / 2,
      cy = y + height / 2
    const actions = await page.context().newCDPSession(page)
    const touch = (type, dx, dy) =>
      actions.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          !dx && !dy
            ? []
            : [
                { id: 1, x: cx - dx, y: cy - dy },
                { id: 2, x: cx + dx, y: cy + dy },
              ],
      })
    const check = async (scale, angle) => {
      await page.waitForFunction(
        ([s, a]) => {
          const current = (kind) =>
            Number.parseFloat(
              document.querySelector('[data-view=' + kind + ']').style.transform.split('(')[1],
            )
          return Math.abs(current('scale') - s) < 0.06 && Math.abs(current('rotation') - a) < 0.04
        },
        [scale, angle],
        { timeout: 4000 },
      )
    }
    await check(1, 0)
    await touch('touchStart', 30, 0)
    await touch('touchMove', 36, 48)
    await check(2, Math.atan2(48, 36))
    await touch('touchEnd')
    await check(2, Math.atan2(48, 36))
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await check(1, 0)
    await page.mouse.up()
    await page.mouse.dblclick(cx, cy)
    await check(2, 0)
    await page.keyboard.down('Alt')
    await page.mouse.move(cx + 30, cy)
    await page.mouse.down()
    await page.mouse.move(cx + 60, cy, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.up('Alt')
    await check(4, 0)
  },
)

test(
  'PhotosPicker transfers selected Data on demand and reloads a stored UIImage offline',
  { timeout: 90000 },
  async (t) => {
    const { page, ui, origin, see, ready } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    await page.locator('#openFiles').setInputFiles('tests/fixtures/TransferPhoto.swift')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await page.click('#run')
    await ready()
    page.setDefaultTimeout(5500)
    await see('No image')
    const requests = []
    page.on('request', (request) => {
      if (!request.url().startsWith('blob:')) requests.push(request.url())
    })
    await page.context().setOffline(true)
    const photo = Buffer.from(
      await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 17
        canvas.height = 25
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#2351db'
        ctx.fillRect(0, 0, 17, 25)
        return canvas.toDataURL().split(',')[1]
      }),
      'base64',
    )
    await ui
      .locator('input[type=file]')
      .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: photo })
    const check = async () => {
      await see('17x25 · ' + photo.length)
      const pixel = await ui
        .locator('[data-view=photo] canvas')
        .evaluate((c) => [...c.getContext('2d').getImageData(3, 3, 1, 1).data])
      assert.deepEqual(pixel, [35, 81, 219, 255])
    }
    await see('Done')
    await check()
    await page.click('#restart')
    await ready()
    await see('Ready')
    await check()
    await ui.getByText('Clear', { exact: true }).click()
    await see('No image')
    await page.click('#restart')
    await ready()
    await see('No image')
    assert.deepEqual(requests, [])
  },
)
