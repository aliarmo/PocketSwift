import hljs from 'highlight.js/lib/core'
import swift from 'highlight.js/lib/languages/swift'
import { zipSync, strToU8 } from 'fflate'
import { makeView } from './render.js'
hljs.registerLanguage('swift', swift)
const $ = (id) => document.getElementById(id)
const source = $('source'),
  screen = $('screen'),
  canvas = $('canvas')
let rotated = false,
  active,
  last,
  revision = 0,
  current
const drafts = new Map()
function busy(flag) {
  $('run').disabled = flag
  $('example').disabled = flag
  $('restart').disabled = flag
}
function resize() {
  let [w, h] = { iPhone: [390, 844], iPad: [820, 1180], Foldable: [690, 780] }[$('device').value]
  if (rotated) [w, h] = [h, w]
  screen.style.width = w + 'px'
  screen.style.height = h + 'px'
  const scale = Math.min(
    (canvas.clientWidth - 18) / (w + 18),
    (canvas.clientHeight - 14) / (h + 18),
    1,
  )
  $('shell').style.transform = 'translate(-50%,-50%) scale(' + Math.max(0, scale) + ')'
}
new ResizeObserver(resize).observe(canvas)
$('rotate').onclick = () => {
  rotated = !rotated
  resize()
}
$('device').onchange = resize
function tab(editing) {
  document.body.classList.toggle('editing', editing)
  $('codeTab').classList.toggle('active', editing)
  $('previewTab').classList.toggle('active', !editing)
  sync()
}
$('codeTab').onclick = () => tab(true)
$('previewTab').onclick = () => tab(false)
function sync() {
  $('numbers').scrollTop = $('highlight').scrollTop = source.scrollTop
  $('highlight').scrollLeft = source.scrollLeft
}
function paint() {
  $('numbers').textContent =
    source.value
      .split('\n')
      .map((_, i) => i + 1)
      .join('\n') + '\n '
  $('highlight').innerHTML = hljs.highlight(source.value, { language: 'swift' }).value + '\n '
  sync()
}
source.onscroll = sync
source.oninput = () => {
  paint()
  $('info').textContent = 'Edited'
}
source.onkeydown = (e) => {
  if (e.key === 'Tab') {
    e.preventDefault()
    source.setRangeText('    ', source.selectionStart, source.selectionEnd, 'end')
    source.oninput()
  }
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault()
    $('run').click()
  }
}
function status(text) {
  $('status').textContent = text
  $('status').className = text === 'Live' ? 'live' : ''
}
function error(e) {
  $('error').hidden = false
  $('error').textContent = e.message || String(e)
  status(active ? 'Previous build' : 'Error')
  tab(true)
}
async function request(path, body) {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw Error((await r.text()) || r.statusText)
  return r
}
function launch(bytes) {
  const worker = new Worker('/worker.js', { type: 'module' })
  let timer,
    ready = false
  function fail(message) {
    clearTimeout(timer)
    worker.terminate()
    if (active === worker) active = null
    error(Error(message))
    busy(false)
  }
  function send(data) {
    clearTimeout(timer)
    timer = setTimeout(() => fail('Swift stopped responding. Check for an infinite loop.'), 7000)
    worker.postMessage(data)
  }
  worker.onerror = (e) => fail(e.message)
  worker.onmessage = ({ data }) => {
    clearTimeout(timer)
    if (data.error) return fail(data.error)
    try {
      const nodes = data.tree.map((node) => makeView(node, send))
      if (!ready) {
        active?.terminate()
        active = worker
        last = bytes
        ready = true
        busy(false)
        status('Live')
        tab(false)
      }
      screen.replaceChildren(...nodes)
    } catch (e) {
      fail(e.message)
    }
  }
  send(bytes)
}
async function run() {
  if ($('run').disabled) return
  busy(true)
  $('error').hidden = true
  status('Building…')
  const code = source.value
  try {
    const r = await request('/compile', { source: code })
    launch(await r.arrayBuffer())
    if (source.value === code) $('info').textContent = 'SwiftUI'
  } catch (e) {
    error(e)
    busy(false)
  }
}
$('run').onclick = run
$('restart').onclick = () => {
  if (last && !$('run').disabled) {
    busy(true)
    launch(last)
  }
}
$('example').onchange = async () => {
  const seq = ++revision
  if (current) drafts.set(current, source.value)
  current = $('example').value
  const code = drafts.get(current) ?? (await (await fetch('/' + current + '.swift')).text())
  if (seq !== revision) return
  source.value = code
  source.scrollTop = 0
  paint()
  await run()
}
$('export').onclick = async () => {
  const project = await (await fetch('/project')).text()
  const bytes = zipSync({
    'Pocket/App.swift': strToU8(source.value),
    'Pocket/Pocket.xcodeproj/project.pbxproj': strToU8(project),
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
  a.download = 'Pocket.zip'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
document.querySelector('form').onsubmit = async (e) => {
  e.preventDefault()
  $('ask').disabled = true
  $('error').hidden = true
  const code = source.value
  try {
    const r = await request('/edit', { source: code, prompt: $('prompt').value })
    const next = await r.text()
    if (source.value !== code) throw Error('Source changed during generation. Draft discarded.')
    source.focus()
    source.select()
    document.execCommand('insertText', false, next)
    source.oninput()
    $('prompt').value = ''
  } catch (e) {
    error(e)
  } finally {
    $('ask').disabled = false
  }
}
$('example').onchange()
