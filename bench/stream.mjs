import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from '../tests/playground.js'

// Opt-in: uses the dedicated iPhone and an independent localhost server.
// Count frame submissions to the native canvas, not display refreshes.
test('Prism native transport and presentation throughput', { timeout: 1200000 }, async (t) => {
  const { page, origin, ready } = await playground(t, { native: true })
  await page.addInitScript(() => {
    let bytes = 0,
      decoded = 0,
      painted = 0
    const Decoder = window.VideoDecoder
    window.VideoDecoder = class extends Decoder {
      constructor(options) {
        super({
          ...options,
          output: (frame) => {
            decoded++
            options.output(frame)
          },
        })
      }
    }
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', (e) => {
          if (e.data instanceof ArrayBuffer) bytes += e.data.byteLength
        })
      }
    }
    const ctx = CanvasRenderingContext2D.prototype
    const draw = ctx.drawImage
    ctx.drawImage = function (frame, ...args) {
      if (frame instanceof VideoFrame && this.canvas.closest('#screen.simulator')) painted++
      return draw.call(this, frame, ...args)
    }
    window.transportSample = () => ({ bytes, decoded, painted, at: performance.now() })
  })
  await page.goto(origin + '/?example=Prism')
  await ready()
  assert.ok(await page.isEnabled('#native'))
  await page.click('#native')
  await ready()
  await page.waitForSelector('#screen.simulator canvas[data-codec="H.264"]')
  console.log(await page.innerText('#metrics'), await page.getAttribute('#metrics', 'title'))
  await page.waitForTimeout(3000)
  const read = () => page.evaluate(() => window.transportSample())
  let start = await read()
  for (let i = 1; i <= 3; i++) {
    await page.waitForTimeout(5000)
    const end = await read()
    const rate = (key, scale = 1) =>
      Number((((end[key] - start[key]) * 1000 * scale) / (end.at - start.at)).toFixed(2))
    console.log(
      JSON.stringify({
        sample: i,
        seconds: (end.at - start.at) / 1000,
        decoded: rate('decoded'),
        painted: rate('painted'),
        mbps: rate('bytes', 8 / 1e6),
      }),
    )
    assert.ok(end.painted > start.painted, 'No new video frames')
    start = end
  }
})
