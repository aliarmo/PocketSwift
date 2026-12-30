// One Swift onMove call on drop. During the drag only the insertion marker
// and the scroll position change. Do not move keyed nodes ahead of Swift.
export function moveHandle(el, id, send, value, disabled) {
  const [, group, rawIndex, rawCount] = value.split(' ')
  const index = Number(rawIndex)
  const count = Number(rawCount)
  const controller = new AbortController()
  const on = (type, handler) => el.addEventListener(type, handler, { signal: controller.signal })
  const keys = { ArrowUp: index - 1, ArrowDown: index + 2, Home: 0, End: count }
  const valid = destination =>
    destination >= 0 && destination <= count && destination !== index && destination !== index + 1
  const commit = destination => {
    if (!disabled && valid(destination)) send({ id, phase: 0, x: destination })
  }

  el.tabIndex = disabled ? -1 : 0
  el.setAttribute('role', 'button')
  el.setAttribute('aria-label', 'Move row ' + (index + 1))
  el.setAttribute('aria-keyshortcuts', Object.keys(keys).join(' '))
  el.setAttribute('aria-disabled', String(disabled))
  el.title = 'Drag to reorder or use ↑ and ↓'
  on('keydown', e => {
    if (!Object.hasOwn(keys, e.key) || e.altKey || e.metaKey || e.ctrlKey) return
    e.preventDefault()
    e.stopPropagation()
    commit(keys[e.key])
  })
  on('click', e => {
    e.preventDefault()
    e.stopPropagation()
  })

  let drag, frame
  function clearDrag() {
    if (!drag) return
    cancelAnimationFrame(frame)
    frame = undefined
    drag.marker?.removeAttribute('data-drop')
    drag.row.removeAttribute('data-moving')
    drag = undefined
  }
  function place() {
    // The preview may be zoomed. Client coordinates and CSS scroll offsets
    // differ by that scale. Cache row centers for the duration of this drag.
    const { list, y, bounds, scale, scroll, rows } = drag
    const position = y + (list.scrollTop - scroll) * scale
    let lo = 0, hi = count
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (rows[mid].center < position) lo = mid + 1
      else hi = mid
    }
    if (lo !== drag.destination) {
      drag.marker?.removeAttribute('data-drop')
      drag.destination = lo
      if (valid(lo)) {
        drag.marker = rows[Math.min(lo, count - 1)].row
        drag.marker.dataset.drop = lo === count ? 'after' : 'before'
      }
    }
    if (frame != null) return
    const speed = y < bounds.top + 32 ? -7 : y > bounds.bottom - 32 ? 7 : 0
    if (speed && (speed < 0 ? list.scrollTop > 0 : list.scrollTop + list.clientHeight < list.scrollHeight)) {
      frame = requestAnimationFrame(() => {
        frame = undefined
        if (!el.isConnected || !drag) return clearDrag()
        list.scrollTop += speed
        place()
      })
    }
  }
  on('pointerdown', e => {
    if (disabled || e.button || !e.isPrimary || drag) return
    const list = el.closest('[data-view=list],[data-view=scroll],#screen')
    if (!list) return
    const row = el.parentElement
    const rows = []
    for (const sibling of row.parentElement.children) {
      const handle = sibling.lastElementChild
      if (handle?.dataset.effect !== 'moveHandle' || handle.dataset.mode !== group) continue
      const rect = sibling.getBoundingClientRect()
      rows.push({ row: sibling, center: rect.top + rect.height / 2 })
    }
    if (rows.length !== count || rows[index]?.row !== row) return
    e.stopPropagation()
    el.setPointerCapture(e.pointerId)
    const bounds = list.getBoundingClientRect()
    drag = {
      row, rows, list, bounds, scale: bounds.height / list.offsetHeight,
      scroll: list.scrollTop, y: e.clientY, pointer: e.pointerId,
    }
    row.setAttribute('data-moving', '')
  })
  on('pointermove', e => {
    if (drag?.pointer !== e.pointerId) return
    e.preventDefault()
    e.stopPropagation()
    drag.y = e.clientY
    place()
  })
  on('pointerup', e => {
    if (drag?.pointer !== e.pointerId) return
    e.stopPropagation()
    const destination = drag.destination
    clearDrag()
    commit(destination)
  })
  on('pointercancel', clearDrag)
  on('lostpointercapture', clearDrag)
  return () => {
    clearDrag()
    controller.abort()
    for (const name of ['tabindex','role','aria-label','aria-keyshortcuts','aria-disabled','title'])
      el.removeAttribute(name)
  }
}
