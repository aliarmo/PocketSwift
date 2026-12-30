const scrollables = '[data-view="scroll"],[data-view="list"]'
function scaleOf(screen) {
  return screen.getBoundingClientRect().width / screen.offsetWidth || 1
}

// Probe nodes carry only a callback. Measure their GeometryReader, never the
// hidden node. DOMRect is in screen pixels, whereas Swift layout uses points.
export function coordinateReader(screen, send) {
  const probes = new Set()
  let frame
  function schedule() {
    if (probes.size && !frame) frame = requestAnimationFrame(read)
  }
  function read() {
    frame = 0
    if (!probes.size || !screen.isConnected) return
    const scale = scaleOf(screen)
    const measurements = []
    const rects = new Map()
    const rect = (el) => {
      if (!rects.has(el)) rects.set(el, el.getBoundingClientRect())
      return rects.get(el)
    }
    const point = (pixels) => Math.round((pixels * 4) / scale) / 4
    for (const el of probes) {
      const reader = el.closest('[data-view="geometry"]')
      if (!reader?.getClientRects().length) continue
      const [kind, key, value, target] = el.coordinate.split(/[ :]/)
      const bounds = key === 'bounds'
      const space = bounds ? value : key
      const id = bounds ? target : value
      let from = reader,
        to
      if (space === 'global') to = screen
      else if (space === 'scroll') to = reader.closest(scrollables)
      else if (/^\d+$/.test(id)) {
        if (space === 'named')
          to = reader.closest(`[data-effect="coordinateSpace"][data-mode="` + id + '"]')
        if (space === 'anchor') {
          from = screen.querySelector(`[data-effect="anchorBounds"][data-mode="` + id + '"]')
          to = reader
        }
      }
      if (!from || !to) continue
      const a = rect(bounds ? to : from),
        b = rect(bounds ? from : to)
      const x = point(kind === 'size' ? a.width : a.left - b.left)
      const y = point(kind === 'size' ? a.height : a.top - b.top)
      if (el.probeX === x && el.probeY === y && el.probeKey === el.coordinate) continue
      el.probeX = x
      el.probeY = y
      el.probeKey = el.coordinate
      measurements.push({ id: el.nodeID, x, y })
    }
    if (measurements.length) send({ phase: 6, measurements })
  }
  return {
    schedule,
    attach(target) {
      screen.removeEventListener('scroll', schedule, true)
      screen = target
      if (probes.size) screen.addEventListener('scroll', schedule, {capture: true, passive: true})
      schedule()
    },
    add(el) {
      if (!probes.size)
        screen.addEventListener('scroll', schedule, { capture: true, passive: true })
      probes.add(el)
    },
    remove(el) {
      if (probes.delete(el) && !probes.size) screen.removeEventListener('scroll', schedule, true)
    },
    stop() {
      screen.removeEventListener('scroll', schedule, true)
      cancelAnimationFrame(frame)
      probes.clear()
    },
  }
}

export function scrollCommand(reader, command) {
  if (!command || command === reader.lastScroll) return
  reader.lastScroll = command
  const [, serial, id, ax, ay] = command.split(' ')
  if (!+serial || !/^\d+$/.test(id)) return
  // The target can be added or moved later in this same patch.
  queueMicrotask(() => {
    if (!reader.isConnected || reader.lastScroll !== command) return
    const target = reader.querySelector('[data-effect="scrollID"][data-mode="' + id + '"]')
    const scroll = target?.closest(scrollables)
    if (!scroll || !reader.contains(scroll)) return
    const scale = scaleOf(scroll)
    const a = target.getBoundingClientRect(),
      b = scroll.getBoundingClientRect()
    const delta = (min, max, span, anchor) => {
      if (Number.isFinite(+anchor)) return min + (max - min - span) * +anchor
      if (min < 0 && max > span) return 0
      if (min < 0) return min
      return Math.max(0, max - span)
    }
    const axis = +(scroll.dataset.axis || 1)
    if (axis & 2) scroll.scrollLeft += delta(a.left - b.left, a.right - b.left, b.width, ax) / scale
    if (axis & 1) scroll.scrollTop += delta(a.top - b.top, a.bottom - b.top, b.height, ay) / scale
  })
}
