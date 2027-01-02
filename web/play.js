import { highlighted } from './highlight.js'
import { mount } from './render.js'
import { deviceControls } from './device.js'
import { download, xcodeArchive } from './files.js'
import { localAsset } from './project.js'
import {binaryFile,inspectMedia} from './media.js'
import { inspectArtwork } from './catalog-art.js'
import { frames, downloadPNG } from './capture.js'
import { vector } from './graphics.js'
import { bloomCode, bloomValues, readArtwork, stampedPNG } from './artwork.js'
import { tunePanel } from './tune-panel.js'
import { controlsFor, replaceValues, fromRecipe, recipe } from './tuning.js'

const $ = (id) => document.getElementById(id)
// Rebuild from immutable data, never the live DOM. Re-exporting a remix
// must not pick up typed text, chosen photos, local storage or extensions.
const shared = {
  PROJECT: $('play-input').textContent,
  PROGRAM: $('pocket-program').textContent,
  WORKER: $('pocket-worker').textContent,
  SCRIPT: $('play-script').textContent,
  STYLE: $('play-style').textContent,
}
const { files, project, selection, licenses, name, bloom, editor, repo, template, parts, responseSet } =
  JSON.parse(shared.PROJECT)
const saved = JSON.parse($('play-state').textContent)
const isolated = window !== top && self.origin === 'null'
// Only the static, source-inclusive build can be embedded. The development
// server also denies framing with frame-ancestors 'none'.
const hosted = !editor && location.protocol === 'https:'
const embedded = hosted && new URLSearchParams(location.search).get('embed') === '1'
$('play-input').remove()
const controls = controlsFor(files)
const initial = fromRecipe(controls, saved || '') || controls.map((c) => c.initial)
let values = fromRecipe(controls, location.hash) || initial
let zh = navigator.language.startsWith('zh')
const t = (en, cn) => (zh ? cn : en)
const text = {
  remix: ['Open artwork', '导入花型'],
  source: ['Swift source', 'Swift 源码'],
  share: ['Share', '分享'],
  kicker: ['SwiftUI playground', 'SwiftUI 互动预览'],
  shuffle: ['Shuffle', '随机组合'],
  reset: ['Reset', '重置'],
  xcode: ['Download Xcode project', '下载 Xcode 工程'],
  card: ['Save image', '保存图片'],
  about: ['How it works', '运行原理'],
  licenses: ['Licenses', '许可声明'],
  done: ['Done', '完成'],
  under: [
    'Swift runs in WebAssembly. Rust updates the scene.',
    'Swift 在 WebAssembly 中运行，Rust 计算界面变化。',
  ],
}
let panel, active, program, workerURL, notice
let device
const format = () => (controls.length ? recipe(controls, values) : '')
const materialized = () => replaceValues(files, controls, values)
const status = () =>
  ($('runtime').textContent = program
    ? t('Running in your browser', '在浏览器中运行') + (responseSet ? t(' · Local data',' · 本地数据') : '')
    : t('Loading…', '正在加载…'))
function message(content) {
  clearTimeout(notice)
  ;($('sheet').open ? $('sheet') : document.body).append($('message'))
  $('message').textContent = content
  $('message').hidden = false
  notice = setTimeout(() => ($('message').hidden = true), 2800)
}
function renderCopy() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  $('language').textContent = t('中文', 'EN')
  $('language').lang = t('zh-CN', 'en')
  $('editHere').textContent = repo ? 'GitHub ↗' : t('Open editor ↗', '打开编辑器 ↗')
  for (const [id, label] of [
    ['viewSource', text.source],
    ['share', text.share],
    ['restart', ['Restart app', '重新启动']],
    ['expand', ['Full size', '全屏预览']],
    ['rotate', ['Rotate', '旋转']],
    ['display', ['Display options', '显示设置']],
    ['language', ['Switch to Chinese', '切换为英文']],
  ]) {
    $(id).title = t(...label)
    $(id).setAttribute('aria-label', $(id).title)
  }
  for (const el of document.querySelectorAll('[data-text]'))
    el.textContent = t(...text[el.dataset.text])
  $('headline').textContent = bloom ? t('Make it bloom', '让花绽放') : name
  const mark = document.createElement('span')
  mark.textContent = '.'
  $('headline').append(mark)
  $('intro').textContent = controls.length
    ? t(
        'Change a Swift value. See the app update instantly, with its state intact.',
        '拖动滑块修改 Swift 数值，画面实时更新，应用状态保留。',
      )
    : t(
        'Try the app, read its Swift source or take the project into Xcode.',
        '操作应用、查看 Swift 源码，或下载完整示例在 Xcode 里打开。',
      )
  $('mixActions').hidden = !controls.length
  $('remix').hidden = !bloom || isolated
  if (bloom) $('card').textContent = t('Save wallpaper', '保存壁纸')
  if (isolated) {
    $('share').hidden = $('takeaway').hidden = $('capture').hidden = true
    document.querySelector('.under').textContent = t(
      'Use Edit saved source in PocketSwift to export the original project.',
      '点击 PocketSwift 的 Edit saved source，即可编辑并导出保存的工程。',
    )
  }
  panel = tunePanel($('tuning'), controls, change, {
    jump: viewSource,
    hint: t('Show in source', '查看对应代码'),
    value: t('value', '数值'),
    labels: zh && bloom ? ['花瓣', '扭转', '层数', '配色'] : undefined,
  })
  panel.set(values, false)
  status()
}
function editLink() {
  if (embedded) {
    const open = $('editHere')
    open.hidden = false
    open.href = address()
    open.textContent = t('Open full ↗', '完整试玩 ↗')
    open.rel = 'noopener noreferrer'
    open.target = '_blank'
    return
  }
  if (isolated) return
  const el = $('editHere')
  if (repo && /^https:\/\/github.com\/[\w-]+\/[\w.-]+$/.test(repo)) {
    el.hidden = false
    el.href = repo
    el.rel = 'noopener noreferrer'
    el.target = '_blank'
  } else if (
    editor &&
    bloom &&
    location.protocol === 'http:' &&
    location.hostname === '127.0.0.1' &&
    /^\/play\/?$/.test(location.pathname)
  ) {
    el.hidden = false
    el.href = '/?example=Bloom' + format()
  }
}
function change(next) {
  values = next
  palette()
  active?.tune(next)
  editLink()
}
function palette() {
  if (!bloom) return
  const [tone, glow, edge] = [
    ['#ef5226', '#ffdcc7', '#f5e9de'],
    ['#3964ce', '#aecffb', '#e3ecfb'],
    ['#a140a4', '#ecc2fb', '#f5e3f2'],
    ['#18825b', '#c9efa9', '#e6f2e2'],
  ][values[3]]
  for (const [key, value] of Object.entries({ tone, glow, edge }))
    document.body.style.setProperty('--' + key, value)
}
function address() {
  if (!/^https?:$/.test(location.protocol)) return ''
  const url = new URL(location.origin + location.pathname)
  // Strip the host's unrelated query string. Only viewer options and
  // bounded slider ticks are allowed in a shared address.
  const params = device.parameters()
  const defaults = {
    device: 'iPhone',
    orientation: 'portrait',
    fold: 'open',
    zoom: '0',
    theme: 'light',
    size: 'large',
  }
  for (const [key, value] of Object.entries(defaults))
    if (params.get(key) === value && !(key === 'fold' && params.get('device') === 'Book'))
      params.delete(key)
  url.search = params
  url.hash = format()
  return url.href
}
function openSheet(title, kind) {
  const body = $('sheetBody')
  $('sheetTitle').textContent = title
  $('sheet').className = kind
  body.replaceChildren()
  $('sheet').showModal()
  return body
}
function add(parent, tag, label) {
  const el = document.createElement(tag)
  if (label !== undefined) el.textContent = label
  parent.append(el)
  return el
}
function action(parent, text, run) {
  const button = add(parent, 'button', text)
  button.onclick = run
  return button
}
async function copy(value, target) {
  try {
    await navigator.clipboard.writeText(value)
    message(t('Copied', '已复制'))
  } catch {
    const range = document.createRange()
    range.selectNodeContents(target)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    message(t('Selected. Use your device’s Copy command.', '已选中，请使用设备的复制功能。'))
  }
}
function exportSource() {
  const archive = xcodeArchive(materialized(), project, selection)
  download(name + '-Xcode.zip', new Blob([archive], { type: 'application/zip' }))
}
function exportPlay() {
  const blocks = { ...parts, ...shared, STATE: JSON.stringify(format()) }
  const html = template.replace(/@@([A-Z]+)@@/g, (_, key) => blocks[key])
  download(name + '-Play.html', new Blob([html], { type: 'text/html;charset=utf-8' }))
}
function share() {
  const body = openSheet(t('Share this version', '分享这个版本'), 'share')
  if (bloom && $('load').hidden) {
    const canvas = postcard()
    const code = bloomCode(controls, values)
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', t('Bloom share card', 'Bloom 分享卡片'))
    body.append(canvas)
    const row = add(body, 'div')
    row.className = 'remix-code'
    const label = add(row, 'strong', code)
    action(row, t('Copy code', '复制花型码'), () => copy(code, label))
    const actions = add(body, 'div')
    actions.className = 'image-actions'
    // Encode once while the sheet is visible. The share and clipboard
    // calls themselves must run synchronously inside the user's click.
    const card = new Promise((resolve) => canvas.toBlob(resolve))
      .then((png) => {
        if (!png) return null
        return new File([stampedPNG(png, code)], 'Bloom-card.png', { type: 'image/png' })
      })
      .catch(() => null)
    action(actions, t('Save share card', '保存分享卡片'), async () => {
      const image = await card
      if (image) download(image.name, image)
      else message(t('Could not save the card.', '卡片生成失败。'))
    })
    card.then((image) => {
      if (!image || !actions.isConnected) return
      const data = { files: [image], title: 'PocketSwift · Bloom', text: 'Bloom · ' + code }
      const onError = (e) => {
        if (e.name !== 'AbortError')
          message(t('Use Save share card to keep the PNG.', '请点「保存分享卡片」下载 PNG。'))
      }
      if (navigator.share && navigator.canShare?.(data))
        action(actions, t('Share image…', '分享图片…'), () => navigator.share(data).catch(onError))
      else if (navigator.clipboard?.write && window.ClipboardItem)
        action(actions, t('Copy image', '复制图片'), async () => {
          try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })])
            message(t('Image copied', '图片已复制'))
          } catch (e) {
            onError(e)
          }
        })
    })
    add(
      body,
      'p',
      t(
        'Drop the original card or wallpaper into Bloom to reuse these four controls. If a site strips the data, enter the printed code under Open artwork.',
        '把卡片或壁纸原图拖回 Bloom 即可复用这四个参数。如果平台压缩了图片，可在「导入花型」输入卡片上的花型码。',
      ),
    )
  }
  const url = address()
  if (url) {
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
    add(
      body,
      'p',
      local
        ? t(
            'This address only works on this computer while the server is running. Send the file to share elsewhere.',
            '本机链接只在这台电脑的服务运行时有效。发给别人请选择下载文件。',
          )
        : t(
            'The link reopens these controls and the preview size. The app starts fresh.',
            '链接会保留调节值和预览尺寸，应用会重新启动。',
          ),
    )
    const field = add(body, 'code', url)
    if (!local && navigator.share) {
      action(body, t('Share link…', '分享链接…'), async () => {
        try {
          await navigator.share({ url, title: document.title })
        } catch (e) {
          if (e.name !== 'AbortError') message(e.message)
        }
      })
    }
    action(body, local ? t('Copy local link', '复制本机链接') : t('Copy link', '复制链接'), () =>
      copy(url, field),
    )
    if (hosted && !local) embedOption(body, url)
  }
  add(
    body,
    'p',
    t(
      'The offline file includes all project sources, bundled assets and your chosen values. It leaves out runtime input and photos picked in the app.',
      '离线文件包含所有项目源码、工程素材和选好的参数，不包含运行时输入和应用内临时选择的照片。',
    ),
  )
  action(body, t('Download interactive HTML', '下载交互 HTML'), exportPlay).className = 'filled'
}
function enableRemix() {
  let revision = 0
  const sheet = $('sheet')
  function apply(code) {
    const next = bloomValues(controls, code)
    if (!next) {
      message(
        t(
          'Use the original PNG or enter the code printed on a Bloom card.',
          '请用 PNG 原图或输入卡片上的花型码。',
        ),
      )
      return
    }
    panel.set(next)
    sheet.close()
    message(t('Four controls restored.', '已恢复四个花型参数。'))
  }
  async function load(file) {
    if (!file) return
    const token = ++revision
    const code = await readArtwork(file).catch(() => null)
    if (token === revision) apply(code)
  }
  $('remix').onclick = () => {
    const body = openSheet(t('Open artwork', '导入花型'), 'remix')
    add(
      body,
      'p',
      t(
        'Choose a Bloom card or wallpaper. Only the four controls are restored. Your file stays on this device.',
        '选择 Bloom 分享卡片或壁纸原图。仅读取四个参数，文件保留在本机。',
      ),
    )
    const picker = add(body, 'input')
    picker.type = 'file'
    picker.accept = 'image/png,.png'
    picker.hidden = true
    picker.onchange = () => load(picker.files[0])
    action(body, t('Choose a PNG', '选择 PNG 图片'), () => picker.click()).className = 'filled'
    const label = add(body, 'label', t('Or enter a Bloom code', '也可以输入花型码'))
    label.htmlFor = 'artworkCode'
    const row = add(body, 'div')
    const field = add(row, 'input')
    field.id = label.htmlFor
    field.placeholder = 'B1-4-35-Q-0'
    field.maxLength = 48
    field.autocomplete = 'off'
    field.spellcheck = false
    const button = action(row, t('Apply', '应用'), () => {
      revision++
      apply(field.value)
    })
    field.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.isComposing) return
      // Closing the sheet restores focus to Open artwork. An unconsumed
      // Enter can activate that button again in the same keystroke.
      e.preventDefault()
      button.click()
    }
  }
  const dragging = (on) => document.body.classList.toggle('dropping', on)
  document.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    dragging(true)
  })
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) dragging(false)
  })
  document.addEventListener('drop', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    dragging(false)
    load(event.dataTransfer.files[0])
  })
}
function viewSource(control) {
  const body = openSheet(t('Swift source', 'Swift 源码'), 'source-sheet')
  const current = materialized()
  const tools = add(body, 'div')
  const picker = add(tools, 'select')
  picker.setAttribute('aria-label', t('Project file', '工程文件'))
  for (const file of current) picker.add(new Option(file.module?file.module+'/'+file.name:file.name))
  if (control) picker.value = control.file
  const pre = add(body, 'pre')
  const image = add(body, 'img')
  $('sheet').addEventListener('close',()=>image.clearMedia?.(),{once:true})
  const copyButton = action(tools, t('Copy code', '复制代码'), () => copy(pre.textContent, pre))
  if (!isolated) action(tools, 'Xcode ↓', exportSource)
  function show() {
    const f = current[picker.selectedIndex]
    image.clearMedia?.()
    const asset = localAsset(f.name)
    copyButton.hidden = pre.hidden = asset
    image.hidden = !asset
    if (asset) {
      if(binaryFile(f.name))inspectMedia(image,f)
      else inspectArtwork(image,f)
      return
    }
    pre.textContent = f.source
    // Only highlight Swift. Use the escaped plaintext output for large files.
    if (f.name.endsWith('.swift') && f.source.length < 100000)
      pre.innerHTML = highlighted(f.source, f.name, true)
    pre.scrollTop = pre.scrollLeft = 0
  }
  picker.onchange = show
  show()
  if (control) {
    const mark = pre.querySelector('[data-tune-line="' + control.line + '"]')
    if (mark) {
      mark.classList.add('find')
      const r = mark.getBoundingClientRect(),
        box = pre.getBoundingClientRect()
      pre.scrollTop = r.top - box.top - pre.clientHeight * 0.35
      pre.scrollLeft = Math.max(0, r.left - box.left - pre.clientWidth * 0.55)
    }
  }
}
function art(ctx, x, y, size) {
  const item = $('screen').querySelector('[data-view=canvas]')
  if (!item?.drawing || !item.logicalWidth || !item.logicalHeight)
    throw Error(t('Wait for the first frame.', '请等画面加载完成。'))
  ctx.save()
  ctx.translate(x, y)
  const scale = size / Math.min(item.logicalWidth, item.logicalHeight)
  ctx.scale(scale, scale)
  ctx.translate(-item.logicalWidth / 2, -item.logicalHeight / 2)
  vector(ctx, item.drawing)
  ctx.restore()
}
function wallpaper() {
  const canvas = document.createElement('canvas')
  canvas.width = 2160
  canvas.height = 3840
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#0d0d14'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  // Replay Swift's current vector commands at print resolution.
  art(ctx, canvas.width / 2, canvas.height / 2, canvas.width)
  return canvas
}
function postcard() {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 630
  const ctx = canvas.getContext('2d')
  const [petals, twist, layers, palette] = values
  const ink = ['#ff8250', '#7bcfff', '#ef94fc', '#a2ef8b'][palette]
  const glow = ctx.createRadialGradient(885, 315, 10, 885, 315, 550)
  glow.addColorStop(0, ink + '13')
  glow.addColorStop(1, ink + '00')
  ctx.fillStyle = '#0d0d14'
  ctx.fillRect(0, 0, 1200, 630)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 1200, 630)
  art(ctx, 880, 315, 620)
  ctx.save()
  ctx.translate(68, 64)
  ctx.scale(1.3, 1.3)
  ctx.fillStyle = '#22252a'
  ctx.beginPath()
  ctx.roundRect(0, 0, 32, 32, 9)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.fill(new Path2D('M8 8h16v8.5a8 8 0 0 1-16 0Z'))
  ctx.fillStyle = '#f25326'
  ctx.fill(new Path2D('M13.8 11.8v8l6.4-4Z'))
  ctx.restore()
  function type(label, x, y, font, color, space = 0) {
    ctx.font = font
    ctx.letterSpacing = space + 'px'
    ctx.fillStyle = color
    ctx.fillText(label, x, y)
    return x + ctx.measureText(label).width
  }
  type('PocketSwift', 123, 96, '690 31px system-ui,sans-serif', '#fff', -1)
  const title = t('Bloom', '绽放')
  const end = type(title, 60, 262, '760 126px system-ui,sans-serif', '#fff', zh ? -3 : -7)
  type('.', end, 262, '760 126px system-ui,sans-serif', ink)
  const mono = '500 27px ui-monospace, SFMono-Regular, Menlo, monospace'
  for (const [i, [key, value]] of [
    ['petals', petals],
    ['twist', twist.toFixed(2)],
    ['layers', layers],
  ].entries()) {
    const y = 346 + i * 45
    let x = type('let ', 69, y, mono, '#bc9dff')
    x = type(key + ' = ', x, y, mono, '#e3e0ef')
    type(String(value), x, y, mono, ink)
  }
  const label = ['Solar flare', 'Tidal pool', 'Wild orchid', 'Citrus grove'][palette]
  type(
    '0' + (palette + 1) + '  /  ' + label.toUpperCase(),
    70,
    511,
    '630 20px ui-monospace,Menlo,monospace',
    ink,
    1.7,
  )
  type(
    t('REMIX', '花型码') + '  /  ' + bloomCode(controls, values),
    70,
    559,
    '600 20px ui-monospace,Menlo,monospace',
    '#d1cbdb',
    1.6,
  )
  return canvas
}
async function save() {
  $('card').disabled = true
  try {
    const canvas = bloom ? wallpaper() : (await frames(device.current())).web
    const code = bloom ? bloomCode(controls, values) : null
    await downloadPNG(canvas, name + '.png', code ? (blob) => stampedPNG(blob, code) : undefined)
    if (code)
      message(t('Drop this PNG back into Bloom to remix it.', '把这张 PNG 拖回 Bloom 就能继续改。'))
  } catch (e) {
    message(e.message)
  } finally {
    $('card').disabled = false
  }
}
function fail(error) {
  $('load').hidden = false
  $('load').textContent = error.message
  $('runtime').textContent = t('Could not run this preview', '预览无法运行')
}
function start() {
  if (!program) return
  active?.stop()
  $('load').hidden = false
  $('load').textContent = t('Loading Swift…', '正在加载 Swift…')
  active = mount(
    $('screen'),
    new Worker(workerURL),
    program,
    () => {
      $('load').hidden = true
      device.setSession(null, null, false, active)
      status()
    },
    fail,
    'play:' + name + ':' + location.pathname,
    files,
    device.environment(),
    values.slice(),
    {responseSet},
  )
}
function decode(b64) {
  return Uint8Array.fromBase64
    ? Uint8Array.fromBase64(b64)
    : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}
async function boot() {
  if (embedded) document.body.classList.add('embedded')
  device = deviceControls()
  palette()
  renderCopy()
  editLink()
  $('language').onclick = () => {
    zh = !zh
    renderCopy()
  }
  $('reset').onclick = () => panel.set(initial)
  $('shuffle').onclick = () => panel.shuffle()
  $('restart').onclick = start
  $('expand').onclick = () => $('hideControls').click()
  $('xcode').onclick = exportSource
  $('card').onclick = save
  $('viewSource').onclick = () => viewSource()
  $('share').onclick = share
  if (bloom && !isolated && !embedded) enableRemix()
  $('closeSheet').onclick = () => $('sheet').close()
  $('credits').onclick = () =>
    add(openSheet(t('Licenses', '许可声明'), 'licenses'), 'pre', licenses)
  $('about').onclick = () => {
    const body = openSheet(t('How it works', '运行原理'), 'about')
    for (const [heading, detail] of [
      [
        t('Swift in a Worker', 'Swift 在 Worker 中运行'),
        t(
          'This file contains a precompiled Swift program and a SwiftUI compatibility layer. You can interact without a compiler or server.',
          '当前文件内置编译好的 Swift 程序和 SwiftUI 兼容层，断网后也能操作。',
        ),
      ],
      [
        t('Rust and the browser', 'Rust 与浏览器协作'),
        t(
          'Rust compares each scene with the previous one. The browser applies the changes to its controls, text and drawing surfaces.',
          'Rust 对比前后两帧，浏览器按差异更新控件、文字和画布。',
        ),
      ],
      [
        t('Take the source with you', '带走 Swift 源码'),
        t(
          'Marked numeric constants can change without restarting. The Xcode project contains the new values as Swift literals. System APIs and rendering can differ on iOS.',
          '标有 @tune 的数值可以即时调整。下载的 Xcode 工程包含改好的 Swift 字面量，系统 API 和渲染效果可能有所不同。',
        ),
      ],
    ]) {
      add(body, 'h3', heading)
      add(body, 'p', detail)
    }
  }
  window.addEventListener('hashchange', () =>
    panel.set(fromRecipe(controls, location.hash) || initial),
  )
  $('pocket-worker').remove()
  $('pocket-program').remove()
  workerURL = URL.createObjectURL(new Blob([decode(shared.WORKER)], { type: 'text/javascript' }))
  const stream = new Blob([decode(shared.PROGRAM)])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
  program = await WebAssembly.compileStreaming(
    new Response(stream, { headers: { 'Content-Type': 'application/wasm' } }),
  )
  start()
}
// Use only the filtered share address. A host can pass unrelated URL
// parameters, none of which belong on a reader's site.
function embedOption(body, address) {
  const section = add(body, 'details')
  section.className = 'embed-option'
  add(section, 'summary', t('Embed in a website', '嵌入网页'))
  add(
    section,
    'p',
    t(
      'Paste this into an HTML page that allows iframes. Readers can adjust the same values and open their version in a new tab.',
      '把这段代码放到允许 iframe 的网页里。读者可以调参数，再用新标签页打开自己的版本。',
    ),
  )
  const url = new URL(address)
  url.searchParams.delete('zoom')
  url.searchParams.set('embed', '1')
  const frame = document.createElement('iframe')
  frame.title = name + ' · PocketSwift'
  frame.loading = 'lazy'
  frame.referrerPolicy = 'no-referrer'
  frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox')
  frame.style.cssText = 'width:100%;height:620px;border:0;border-radius:20px'
  frame.src = url.href
  const code = add(section, 'code', frame.outerHTML)
  action(section, t('Copy embed code', '复制嵌入代码'), () => copy(code.textContent, code))
  section.ontoggle = () => {
    if (section.open) section.scrollIntoView({ block: 'nearest' })
  }
}
boot().catch(fail)
