import { host } from './host.js'
import { downloadPNG, frames } from './capture.js'
import { download } from './files.js'
import binary from '../dist/host.wasm'
import template from './report.html'
import { comparisonHTML } from './report.js'

export async function inspect(view, name = 'Preview') {
  const { web, ios, ratio } = await frames(view, true)
  const { width, height } = web
  const count = width * height
  const engine = host()
  const ptr = engine.comparison_buffer(count)
  if (!ptr) throw Error('This screen exceeds the comparison size limit.')
  const stride = count * 4
  const memory = new Uint8ClampedArray(engine.memory.buffer, ptr, 3 * stride)
  for (const [i, canvas] of [web, ios].entries()) {
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height)
    memory.set(pixels.data, i * stride)
  }
  const heat = new ImageData(memory.subarray(2 * stride), width, height)
  const dialog = document.getElementById('inspector')
  const canvas = dialog.querySelector('canvas')
  const tolerance = dialog.querySelector('#tolerance')
  const boundary = dialog.querySelector('#boundary')
  const report = dialog.querySelector('output')
  const exclude = dialog.querySelector('#excludeBars')
  const point = dialog.querySelector('#pixel')
  const buttons = dialog.querySelectorAll('[data-layer]')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })
  let layer = 'split'
  const inset = (name) =>
    Math.round((parseFloat(view.screen.style.getPropertyValue('--safe-' + name)) || 0) * ratio)
  const bounds = [inset('side'), inset('top'), width - inset('right'), height - inset('bottom')]
  dialog.dataset.bounds = JSON.stringify(bounds)
  let samples, mean
  function analyze(crop = exclude.checked) {
    const [left, top, right, bottom] = crop ? bounds : [0, 0, width, height]
    samples = (right - left) * (bottom - top)
    mean = engine.analyze_region(width, height, left, top, right, bottom)
    if (mean < 0) throw Error('Invalid comparison area.')
  }
  analyze()
  function paint() {
    const diff = layer === 'diff'
    boundary.parentElement.hidden = layer !== 'split'
    tolerance.parentElement.hidden = !diff
    exclude.parentElement.hidden = !diff
    canvas.style.cursor = layer === 'split' ? 'ew-resize' : 'crosshair'
    for (const button of buttons)
      button.setAttribute('aria-pressed', String(layer === button.dataset.layer))
    if (diff) {
      const threshold = Number(tolerance.value)
      const changed = engine.compare_frames(threshold)
      ctx.putImageData(heat, 0, 0)
      // Keep raw counts available to the fidelity suite without parsing UI text.
      report.dataset.stats = JSON.stringify({ samples, threshold, changed, mean })
      report.textContent =
        ((100 * changed) / samples).toFixed(2) +
        '% above ' +
        threshold +
        ' · ' +
        samples.toLocaleString('en-US') +
        ' pixels · mean RGB error ' +
        mean.toFixed(2) +
        ' / 255'
    } else {
      delete report.dataset.stats
      ctx.drawImage(layer === 'ios' ? ios : web, 0, 0)
      if (layer === 'split') {
        const x = Math.round((width * Number(boundary.value)) / 100)
        if (x < width) ctx.drawImage(ios, x, 0, width - x, height, x, 0, width - x, height)
        if (x > 0 && x < width) {
          ctx.fillStyle = '#ff5738'
          ctx.fillRect(x - 1, 0, 2, height)
        }
        report.textContent = 'Browser on the left · Drag to reveal iOS on the right'
      } else report.textContent = layer === 'ios' ? 'iOS Simulator' : 'Browser'
    }
  }
  for (const button of buttons)
    button.onclick = () => {
      layer = button.dataset.layer
      paint()
    }
  const hint = 'Point at the image to compare pixel colors.'
  point.textContent = hint
  function sample(event) {
    const rect = canvas.getBoundingClientRect()
    const scale = Math.min(rect.width / width, rect.height / height)
    const coordinate = (n, size) =>
      Math.min(size - 1, Math.max(0, Math.floor(n / scale + size / 2)))
    const x = coordinate(event.clientX - rect.left - rect.width / 2, width)
    const y = coordinate(event.clientY - rect.top - rect.height / 2, height)
    if (layer === 'split' && canvas.hasPointerCapture(event.pointerId)) {
      boundary.value = String((100 * x) / (width - 1))
      paint()
    }
    const pos = (y * width + x) * 4
    const hex = (offset) =>
      '#' +
      Array.from(memory.subarray(offset, offset + 3), (v) => v.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    const delta = Math.max(
      ...[0, 1, 2].map((i) => Math.abs(memory[pos + i] - memory[stride + pos + i])),
    )
    point.textContent =
      x + ', ' + y + ' · Web ' + hex(pos) + ' · iOS ' + hex(stride + pos) + ' · Δ ' + delta
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    sample(e)
  }
  canvas.onpointermove = sample
  canvas.onpointerleave = () => {
    point.textContent = hint
  }
  exclude.onchange = () => {
    analyze()
    paint()
  }
  boundary.oninput = tolerance.oninput = paint
  const save = dialog.querySelector('#saveInspection')
  const publish = dialog.querySelector('#saveReport')
  publish.onclick = () => {
    const threshold = Number(tolerance.value)
    function region(crop) {
      analyze(crop)
      const changed = engine.compare_frames(threshold)
      return { samples, mean, threshold, changed, percent: (changed * 100) / samples }
    }
    try {
      const html = comparisonHTML(template, binary, [
        {
          name,
          width,
          height,
          bounds,
          full: region(false),
          content: region(true),
          web: web.toDataURL(),
          ios: ios.toDataURL(),
          exclude: exclude.checked,
        },
      ])
      download('PocketSwift-Comparison.html', new Blob([html], { type: 'text/html;charset=utf-8' }))
    } finally {
      analyze()
      paint()
    }
  }
  save.onclick = () =>
    downloadPNG(canvas, 'PocketSwift-' + layer + '.png').catch(
      (e) => (report.textContent = e.message),
    )
  dialog.onclose = () => {
    for (const button of buttons) button.onclick = null
    canvas.onpointerdown = canvas.onpointermove = canvas.onpointerleave = exclude.onchange = null
    boundary.oninput = tolerance.oninput = save.onclick = publish.onclick = dialog.onclose = null
    canvas.width = canvas.height = 1
  }
  paint()
  dialog.showModal()
}
