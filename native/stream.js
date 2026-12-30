import { setTimeout as delay } from 'node:timers/promises'
import { recorder } from './recording.js'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const addonPath = () =>
  join(dirname(require.resolve('serve-sim/middleware')), 'native/serve-sim-native.node')
export function supported() {
  try {
    return existsSync(addonPath())
  } catch {
    return false
  }
}

const helper = () => join(dirname(addonPath()), '..', 'simduo', 'serve-sim-duo-hid')
export function hasFoldable() {
  return (
    existsSync(helper()) &&
    existsSync('/Library/Developer/CoreSimulator/Profiles/DeviceTypes/iPhone Duo.simdevicetype')
  )
}
export async function openDisplay(ws, id, configure, duo, text) {
  const { SimCapture, SimHID } = require(addonPath())
  const capture = new SimCapture(id, null)
  const hid = new SimHID(id, duo ? helper() : '')
  let width = 0,
    height = 0,
    closed = false,
    unsubscribe,
    serial = Promise.resolve(),
    settings = Promise.resolve()
  const send = (data) => {
    if (!closed && ws.readyState === 1) ws.send(data)
  }
  const movie = recorder(capture, send)
  const error = (e) => send(JSON.stringify({ error: String(e.message || e) }))
  // All touch phases must reach the same HID client, in order. Restrict the protocol
  // to screen gestures, typing and two orientations on the server-owned device.
  const modes = new Set(['begin', 'move', 'end'])
  const norm = (x) => Number.isFinite(x) && x >= 0 && x <= 1
  let rotated = false
  let firstColdRotation = duo?.cold === true,
    touchAfter = 0
  async function waitForWindow() {
    // Queue input during a transition while capture keeps delivering frames.
    // An unfolded Duo is landscape in the default orientation.
    if (closed || !text) return
    const landscape = duo && !duo.folded ? !rotated : rotated
    await text.settled(landscape).catch(() => {})
  }
  async function panel(folded, initial = false) {
    if (!duo) return
    const target = folded ? 0 : 180
    let ok = initial
      ? await hid.hinge(target)
      : await hid.pose(folded ? 'closed' : 'open', duo.folded ? 0 : 180)
    for (let i = 0; !ok && !closed && i < 3; i++) {
      await delay(300)
      ok = await hid.hinge(target)
    }
    if (!ok) throw Error('The simulator could not change the fold angle.')
    await capture.setPreferredScreenSize(folded ? 1398 : 2007, folded ? 2034 : 2853)
    duo.folded = folded
    if (!initial) await waitForWindow()
  }
  async function input(m) {
    if (closed) return
    if (m.type === 'settings') {
      // Changing dynamic type can take hundreds of milliseconds. Keep the
      // ordered HID queue responsive while simctl applies the settings.
      settings = settings.then(() => !closed && configure(m)).catch(error)
      return
    }
    if (m.type === 'text') {
      try {
        if (!text) throw Error('Text input is unavailable.')
        await text.insert(m.value)
        send(JSON.stringify({ inserted: true }))
      } catch (e) {
        send(JSON.stringify({ inserted: false, message: e.message }))
      }
      return
    }
    if (m.type === 'fold') return panel(m.folded === true)
    if (m.type === 'record')
      return m.start === true
        ? movie.start(m.rotation === -90 ? 270 : m.rotation === 90 ? 90 : 0)
        : movie.stop()
    if (m.type === 'rotate') {
      rotated = !!m.landscape
      await hid.orientation(rotated ? 3 : 1)
      // On the first rotation of a freshly booted Duo, the system may
      // still swallow HID events after UIKit reports its final geometry.
      // Only hold gestures arriving during that one transition. Never
      // replay a tap or stall the display, keyboard or recording.
      if (firstColdRotation) {
        touchAfter = performance.now() + 1250
        firstColdRotation = false
      }
      return waitForWindow()
    }
    if (m.type === 'jpeg') return subscribe(true)
    if (
      m.type === 'key' &&
      Number.isInteger(m.code) &&
      m.code >= 4 &&
      m.code <= 82 &&
      ['down', 'up'].includes(m.phase)
    ) {
      if (m.shift && m.phase === 'down') await hid.key('down', 225)
      await hid.key(m.phase, m.code)
      if (m.phase === 'up') await hid.key('up', 225)
      return
    }
    if (!width || !height || !norm(m.x) || !norm(m.y)) return
    if (touchAfter && (m.type === 'scroll' || m.phase === 'begin')) {
      const remaining = touchAfter - performance.now()
      touchAfter = 0
      if (remaining > 0) await delay(remaining)
      if (closed) return
    }
    if (m.type === 'scroll' && Number.isFinite(m.dx) && Number.isFinite(m.dy)) {
      const clamp = (n) => Math.max(-500, Math.min(500, n))
      return hid.scroll(clamp(m.dx), clamp(m.dy), m.x, m.y, width, height)
    }
    if (!modes.has(m.phase)) return
    if (m.type === 'touch') return hid.touch(m.phase, m.x, m.y, width, height, 0)
    if (m.type === 'pair' && norm(m.u) && norm(m.v))
      return hid.multiTouch(m.phase, m.x, m.y, m.u, m.v, width, height)
  }
  let streaming = false
  async function subscribe(jpeg) {
    if (unsubscribe) await unsubscribe()
    if (closed) return
    let changed = -1
    unsubscribe = await capture.subscribe(jpeg ? 0 : 1, async (data, w, h, flags) => {
      if (closed) return
      if (w !== width || h !== height) {
        width = w
        height = h
        send(JSON.stringify({ width, height }))
      }
      if (jpeg) {
        const counter = capture.contentChangeCount?.()
        if (counter !== undefined && counter === changed) return
        if (ws.bufferedAmount > 256 * 1024) return
        changed = counter
      } else {
        // AVCC packets are already length-prefixed and typed by the native encoder.
        // Dropping a delta corrupts the rest of a GOP. Close a stalled client instead.
        if (ws.bufferedAmount > 4 * 1024 * 1024) return ws.close(1013, 'Video client too slow')
      }
      if (!(flags & 1)) streaming = true
      send(data)
    })
    // Static displays may not produce an AVCC keyframe until a pixel changes.
    if (!streaming && !jpeg) {
      const still = await capture.snapshotJpeg()
      if (!width && capture.diagnostics) {
        const size = JSON.parse(await capture.diagnostics()).capture?.captured
        if (size?.width && size.height) {
          width = size.width
          height = size.height
        }
      }
      if (!streaming && still) send(still)
    }
  }
  ws.once('close', () => {
    closed = true
    serial
      .finally(async () => {
        if (unsubscribe) await unsubscribe()
        await movie.stop(true)
        await capture.stop()
        await hid.close()
      })
      .catch(() => {})
  })
  serial = (async () => {
    await capture.start()
    await hid.orientation(1)
    if (duo) await panel(duo.folded, true)
    await subscribe(false)
  })()
  ws.on('message', (data, binary) => {
    if (binary) return
    let message
    try {
      message = JSON.parse(data.toString())
    } catch {
      return
    }
    if (message && typeof message === 'object')
      serial = serial.then(() => input(message)).catch(error)
  })
  await serial
}
