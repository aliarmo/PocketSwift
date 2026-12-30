// Time Worker commits and decoded video separately. A UI commit can change
// zero pixels and a 3D view can draw without a Swift commit. Neither counter
// is an estimate of the refresh rate of the user's display.
export function profiler(toggle, output) {
  let web, ios, timeout
  let started, updates, frames, total, swift, rust, dom, packet, codec, pixels, bytes
  function reset() {
    started = performance.now()
    updates = frames = total = swift = rust = dom = packet = bytes = 0
  }
  function schedule() {
    if (timeout === undefined) timeout = setTimeout(publish, 600)
  }
  function publish() {
    timeout = undefined
    const seconds = (performance.now() - started) / 1000
    const parts = []
    if (web) {
      if (updates) {
        const ms = (n) => (n / updates).toFixed(2)
        parts.push(
          'Web · ' + Math.round(updates / seconds) + ' updates/s · ' + ms(total) + ' ms/commit',
        )
        parts.push(
          'Swift ' +
            ms(swift) +
            ' · Rust ' +
            ms(rust) +
            ' · DOM ' +
            ms(dom) +
            ' ms · ' +
            Math.round(packet / updates) +
            ' B/patch',
        )
      } else parts.push('Web · idle')
    }
    if (ios) {
      parts.push(
        (codec || 'iOS') +
          ' · ' +
          pixels +
          ' · ' +
          Math.round(frames / seconds) +
          ' fps · ' +
          ((bytes * 8) / seconds / 1e6).toFixed(2) +
          ' Mb/s',
      )
    }
    output.textContent = parts.join('\n')
    // Let the last sample stay readable. No interval runs on a static screen.
    reset()
  }
  const metrics = {
    commit(elapsed, s, r, d, size) {
      if (!updates && !frames && !bytes) reset()
      updates++
      total += elapsed
      swift += s
      rust += r
      dom += d
      packet += size
      schedule()
    },
    receive(size) {
      if (!updates && !frames && !bytes) reset()
      bytes += size
      schedule()
    },
    paint(canvas) {
      frames++
      codec = canvas.dataset.codec
      pixels = canvas.width + ' × ' + canvas.height
      schedule()
    },
  }
  function update() {
    clearTimeout(timeout)
    timeout = undefined
    output.hidden = !toggle.checked
    const sink = toggle.checked ? metrics : null
    web?.profile(sink)
    ios?.profile(sink)
    if (sink) {
      const c = ios?.canvas
      codec = c?.dataset.codec
      pixels = c ? c.width + ' × ' + c.height : ''
      reset()
      publish()
    }
  }
  toggle.onchange = update
  return (browser, live) => {
    web?.profile(null)
    ios?.profile(null)
    web = browser
    ios = live
    update()
  }
}
