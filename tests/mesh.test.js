import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from './playground.js'

test('SceneKit custom geometry with vertex colors and computed normals', { timeout: 120000 }, async (t) => {
  const { page, origin, ready, see } = await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await page.locator('#openFiles').setInputFiles('tests/fixtures/Mesh.swift')
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
  await page.click('#run')
  await ready()
  await see('Mesh')
  await page.waitForFunction(() => document.querySelector('[data-view=scene3D]')?.gpu)
  const pixels = await page.evaluate(() => {
    const el = document.querySelector('[data-view=scene3D]')
    const canvas = el.querySelector('canvas')
    const gl = canvas.getContext('webgl2')
    el.gpu.snapshot()
    return [0.33, 0.67, 0.02].map((x) => {
      const pixel = new Uint8Array(4)
      gl.readPixels(Math.round(canvas.width * x), canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return [...pixel]
    })
  })
  // Vertex colors are linear, so 0.5 shows as 186.
  assert.deepEqual(pixels, [[0, 186, 0, 255], [255, 0, 0, 255], [0, 0, 0, 255]])
})

test('SceneKit textures, normal maps, shadows, fog and a turned camera', { timeout: 120000 }, async (t) => {
  const { page, origin, ready, see } = await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await page.locator('#openFiles').setInputFiles('tests/fixtures/Lighting.swift')
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
  await page.click('#run')
  await ready()
  await see('Lighting')
  const sample = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-view=scene3D]')
      const canvas = el.querySelector('canvas')
      const gl = canvas.getContext('webgl2')
      el.gpu.snapshot()
      // Fractions of the scene's width and height, from the top left.
      const at = (x, y) => {
        const pixel = new Uint8Array(4)
        gl.readPixels(Math.round(canvas.width * x), Math.round(canvas.height * (1 - y)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        return [...pixel.subarray(0, 3)]
      }
      return {
        red: at(0.17, 0.43), green: at(0.43, 0.43), blue: at(0.2, 0.52), yellow: at(0.43, 0.52),
        sideways: at(0.58, 0.47), upwards: at(0.8, 0.47),
        shade: at(0.2, 0.585), lit: at(0.6, 0.7), far: at(0.5, 0.31), sky: at(0.5, 0.1),
      }
    })
  // The pictures decode after the first frame.
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-view=scene3D]')
    const canvas = el?.querySelector('canvas')
    if (!el?.gpu) return false
    el.gpu.snapshot()
    const pixel = new Uint8Array(4)
    canvas.getContext('webgl2').readPixels(Math.round(canvas.width * 0.43), Math.round(canvas.height * 0.57), 1, 1, 6408, 5121, pixel)
    return pixel[1] > pixel[0] * 2
  })
  const p = await sample()
  const above = (a, b) => assert.ok(a > b, JSON.stringify(p))
  above(p.red[0], p.red[1] * 2)
  above(p.green[1], p.green[0] * 2)
  above(p.blue[2], p.blue[0] * 2)
  above(p.yellow[0], p.yellow[2] * 2)
  above(p.upwards[0], p.sideways[0] + 10)
  above(p.lit[0], p.shade[0] + 50)
  above(p.far[2], p.far[0] + 80)
  assert.deepEqual(p.sky, [0, 0, 0])
})
