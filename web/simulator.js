// The simulator sends portrait framebuffer coordinates in every orientation.
// Rotate only the presentation layer and invert that transform for touch input.
const usage = Object.fromEntries(
  [
    'KeyA',
    'KeyB',
    'KeyC',
    'KeyD',
    'KeyE',
    'KeyF',
    'KeyG',
    'KeyH',
    'KeyI',
    'KeyJ',
    'KeyK',
    'KeyL',
    'KeyM',
    'KeyN',
    'KeyO',
    'KeyP',
    'KeyQ',
    'KeyR',
    'KeyS',
    'KeyT',
    'KeyU',
    'KeyV',
    'KeyW',
    'KeyX',
    'KeyY',
    'KeyZ',
    'Digit1',
    'Digit2',
    'Digit3',
    'Digit4',
    'Digit5',
    'Digit6',
    'Digit7',
    'Digit8',
    'Digit9',
    'Digit0',
    'Enter',
    'Escape',
    'Backspace',
    'Tab',
    'Space',
    'Minus',
    'Equal',
    'BracketLeft',
    'BracketRight',
    'Backslash',
    'IntlHash',
    'Semicolon',
    'Quote',
    'Backquote',
    'Comma',
    'Period',
    'Slash',
  ].map((key, i) => [key, i + 4]),
)
Object.assign(usage, { ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82 })
// The optional link observes trusted pointer input on the web surface. It
// never dispatches synthetic DOM events, intercepts keys or takes focus.
function gestures(canvas, send, angle, linked = false) {
  const events = new AbortController()
  const listen = (node, type, fn) =>
    node.addEventListener(type, fn, { signal: events.signal, capture: true, passive: linked })
  const stream = linked ? window : canvas
  const points = new Map()
  const offsets = new Map()
  function coordinates(e, dx = 0) {
    const box = canvas.getBoundingClientRect()
    const clamp = (v) => Math.max(0, Math.min(1, v))
    const x = clamp((e.clientX + dx - box.left) / box.width)
    const y = clamp((e.clientY - box.top) / box.height)
    return angle() === 90 ? { x: y, y: 1 - x } : angle() === -90 ? { x: 1 - y, y: x } : { x, y }
  }
  function position(e) {
    const point = coordinates(e, offsets.get(e.pointerId))
    points.set(e.pointerId, point)
    if (points.has(-1)) points.set(-1, { x: 1 - point.x, y: 1 - point.y })
  }
  function touches(phase) {
    const [first, second] = points.values()
    if (!first) return
    if (second) send({ type: 'pair', phase, ...first, u: second.x, v: second.y })
    else send({ type: 'touch', phase, ...first })
  }
  listen(canvas, 'pointerdown', (e) => {
    if (
      !e.isTrusted ||
      (linked &&
        e.target.closest(
          '[data-view="locationRequest"],[data-view="photoPicker"],input[type="password"]',
        ))
    )
      return
    if (e.button !== 0 || points.size >= 2) return
    // Web Toggle labels accept taps but UISwitch only accepts its track.
    // Preserve relative motion and leave taps on the track itself untouched.
    if (linked && !e.altKey && !points.size) {
      const toggle = e.target.closest('button.switch[role=switch]:enabled')
      if (toggle && toggle.offsetWidth) {
        const box = toggle.getBoundingClientRect()
        const width = parseFloat(getComputedStyle(toggle, '::after').width)
        const track = Math.min(box.width, (width * box.width) / toggle.offsetWidth)
        if (track > 0 && e.clientX < box.right - track)
          offsets.set(e.pointerId, box.right - track / 2 - e.clientX)
      }
    }
    if (!linked) {
      e.preventDefault()
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture(e.pointerId)
    }
    if (points.size) touches('end')
    position(e)
    if (e.altKey && e.pointerType === 'mouse' && points.size === 1) {
      const { x, y } = points.get(e.pointerId)
      points.set(-1, { x: 1 - x, y: 1 - y })
    }
    touches('begin')
  })
  listen(stream, 'pointermove', (e) => {
    if (!points.has(e.pointerId)) return
    position(e)
    touches('move')
  })
  function release(e) {
    if (!points.has(e.pointerId)) return
    if (e.type === 'pointerup') position(e)
    touches('end')
    points.delete(e.pointerId)
    offsets.delete(e.pointerId)
    points.delete(-1)
    if (points.size) touches('begin')
  }
  listen(stream, 'pointerup', release)
  listen(stream, 'pointercancel', release)
  if (!linked) listen(canvas, 'lostpointercapture', release)
  listen(canvas, 'wheel', (e) => {
    if (e.ctrlKey || !e.isTrusted) return
    if (!linked) e.preventDefault()
    const dx = e.deltaX,
      dy = e.deltaY
    send({
      type: 'scroll',
      ...coordinates(e),
      dx: angle() ? dy * Math.sign(angle()) : dx,
      dy: angle() ? -dx * Math.sign(angle()) : dy,
    })
  })
  function cancel() {
    if (points.size) touches('end')
    points.clear()
    offsets.clear()
  }
  listen(window, 'blur', (e) => {
    if (e.target === window) cancel()
  })
  return () => {
    cancel()
    events.abort()
  }
}
function keyboard(canvas, send) {
  canvas.tabIndex = 0
  canvas.onkeydown = canvas.onkeyup = (e) => {
    if (!usage[e.code] || e.metaKey || e.ctrlKey || e.altKey || e.code === 'Tab') return
    e.preventDefault()
    send({
      type: 'key',
      phase: e.type === 'keydown' ? 'down' : 'up',
      code: usage[e.code],
      shift: e.shiftKey,
    })
  }
}
export function simulator(token, onReady, onError, onRecording) {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-label', 'iOS Simulator')
  const context = canvas.getContext('2d', { alpha: false, desynchronized: true })
  const socket = new WebSocket('ws://' + location.host + '/stream/' + token)
  socket.binaryType = 'arraybuffer'
  let decoder,
    closed = false,
    ready = false,
    rotation = 0,
    pending,
    decoding = false,
    jpeg = false,
    video = false,
    latest,
    raf
  const send = (m) => {
    if (socket.readyState === 1) socket.send(JSON.stringify(m))
  }
  const startTimeout = setTimeout(() => fail('No simulator frames received. Try Run again.'), 20000)
  let detach, unlink, stats, insertion
  function insert(value) {
    if (closed || insertion || socket.readyState !== 1)
      return Promise.reject(Error('Input unavailable.'))
    return new Promise((resolve, reject) => {
      insertion = { resolve, reject }
      send({ type: 'text', value })
    })
  }
  function stop() {
    insertion?.reject(Error('Simulator disconnected.'))
    insertion = null
    detach?.()
    unlink?.()
    closed = true
    clearTimeout(startTimeout)
    socket.close()
    cancelAnimationFrame(raf)
    latest?.close()
    latest = null
    if (decoder && decoder.state !== 'closed') decoder.close()
  }
  function fail(message) {
    if (closed) return
    stop()
    onError(Error(message))
  }
  function paint(frame, codec) {
    if (!closed) {
      const w = frame.displayWidth || frame.width,
        h = frame.displayHeight || frame.height
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        if (ready) canvas.dispatchEvent(new Event('framesize'))
      }
      context.drawImage(frame, 0, 0)
      canvas.dataset.codec = codec
      stats?.paint(canvas)
      if (!ready) {
        ready = true
        clearTimeout(startTimeout)
        onReady(canvas)
      }
    }
    frame.close()
  }
  async function still(data) {
    pending = data
    if (decoding) return
    decoding = true
    try {
      while (pending && !closed) {
        const next = pending
        pending = null
        const frame = await createImageBitmap(new Blob([next], { type: 'image/jpeg' }))
        if (!video || jpeg) paint(frame, 'JPEG')
        else frame.close()
      }
    } catch (e) {
      fail(e.message)
    } finally {
      decoding = false
    }
  }
  function fallback() {
    if (jpeg || closed) return
    jpeg = true
    if (decoder && decoder.state !== 'closed') decoder.close()
    send({ type: 'jpeg' })
  }
  function avcc(bytes) {
    if (jpeg) return
    if (typeof VideoDecoder === 'undefined') return fallback()
    // Big-endian length (including the type), packet type, AVCC payload.
    const type = bytes[4],
      data = bytes.subarray(5)
    if (type === 1) {
      const codec =
        'avc1.' + [...data.subarray(1, 4)].map((n) => n.toString(16).padStart(2, '0')).join('')
      if (decoder && decoder.state !== 'closed') decoder.close()
      decoder = new VideoDecoder({
        output: (frame) => {
          if (closed || jpeg) return frame.close()
          video = true
          latest?.close()
          latest = frame
          if (!raf)
            raf = requestAnimationFrame(() => {
              raf = 0
              const frame = latest
              latest = null
              paint(frame, 'H.264')
            })
        },
        error: fallback,
      })
      decoder.configure({ codec, description: data, optimizeForLatency: true })
    } else if (decoder && (type === 2 || type === 3)) {
      if (decoder.decodeQueueSize > (video ? 40 : 90)) return fallback()
      decoder.decode(
        new EncodedVideoChunk({
          type: type === 2 ? 'key' : 'delta',
          timestamp: Math.round(performance.now() * 1000),
          data,
        }),
      )
    }
  }
  socket.onopen = () => {
    if (typeof VideoDecoder === 'undefined') fallback()
  }
  socket.onmessage = ({ data }) => {
    if (closed) return
    if (typeof data === 'string') {
      const info = JSON.parse(data)
      if (insertion && typeof info.inserted === 'boolean') {
        if (info.inserted) insertion.resolve()
        else insertion.reject(Error(info.message))
        insertion = null
      }
      if (info.recording) onRecording(info.recording)
      if (info.error) fail(info.error)
      return
    }
    stats?.receive(data.byteLength)
    const bytes = new Uint8Array(data)
    if (bytes[0] === 255 && bytes[1] === 216) return still(bytes)
    try {
      avcc(bytes)
    } catch {
      fallback()
    }
  }
  socket.onclose = (e) => fail(e.reason || 'Simulator disconnected. Press Run to reconnect.')
  detach = gestures(canvas, send, () => rotation)
  keyboard(canvas, send)
  return {
    stop,
    canvas,
    insert,
    profile(sink) {
      stats = sink
    },
    link(surface) {
      unlink?.()
      unlink = surface ? gestures(surface, send, () => rotation, true) : null
    },
    angle(value) {
      rotation = value
    },
    fold(folded) {
      send({ type: 'fold', folded })
    },
    record(start) {
      send({ type: 'record', rotation, start })
    },
    settings(appearance, size) {
      send({ type: 'settings', appearance, size })
    },
    rotate(value) {
      send({ type: 'rotate', landscape: value })
    },
  }
}
