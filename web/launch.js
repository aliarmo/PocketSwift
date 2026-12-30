// This page operates on local files. Even a supplied URL is only used as text.
const byId = (id) => document.getElementById(id)
const cards = Array.from(document.querySelectorAll('[data-code]'))
const tabs = Array.from(document.querySelectorAll('[data-topic]'))
let selected = cards[1]
let zh = navigator.language.startsWith('zh')
let topic = zh ? 'zh' : 'en'
const text = (en, cn) => (zh ? cn : en)
let timer

function draft(code) {
  if (topic === 'tech')
    return (
      text(
        'PocketSwift compiles Swift to WebAssembly and uses Rust to update the view. Pause Bloom, change the petals and download your version as an Xcode project. On a Mac you can also compare the same source with the iOS Simulator.',
        'PocketSwift 把 Swift 编译成 WebAssembly，由 Rust 计算界面变化。试试暂停 Bloom 再改花瓣数，调完直接下载对应的 Xcode 工程。在 Mac 上还能用同一份源码对照 iOS 模拟器。',
      ) +
      '\n\n' +
      text('Bloom code · ', '花型码 · ') +
      code
    )
  return topic === 'zh'
    ? '我把 SwiftUI 应用装进了一个 HTML 文件。打开就能玩，不用装 Xcode。试试改一朵花，保存成壁纸，再把原图拖回来接着改。喜欢这个版本，还能把对应的 Swift 工程带走。\n\n我的 PocketSwift 花型码是 ' +
        code +
        '，你的呢？'
    : 'I made a SwiftUI app you can send as one HTML file. Open it offline, design a flower, then drop the wallpaper back in to remix it. Want the code? Download your version as an Xcode project.\n\nTry ' +
        code +
        ' in PocketSwift.'
}
function render() {
  const { code, design } = selected.dataset
  const fragment = '#v1.' + code.slice(3).toLowerCase().replaceAll('-', '.')
  document.documentElement.lang = text('en', 'zh-CN')
  for (const card of cards) card.setAttribute('aria-pressed', String(card === selected))
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.topic === topic))
  byId('hero').src = byId('card').href = 'dist/launch/card-' + design + '.png'
  byId('hero').alt = text('Try this design', '试玩这个花型') + ' · ' + code
  byId('paper').href = 'dist/launch/wallpaper-' + design + '.png'
  byId('live').href = byId('open').href = 'dist/play/index.html' + fragment
  byId('code').querySelector('code').textContent = code
  byId('code').setAttribute('aria-label', text('Copy design code', '复制花型码') + ' ' + code)
  updatePost()
}
function updatePost() {
  const { code } = selected.dataset
  const fragment = new URL(byId('live').href).hash
  const input = byId('url')
  const raw = input.value.trim()
  const hint = byId('hint')
  const post = byId('post')
  post.textContent = draft(code)
  post.lang = topic === 'tech' ? text('en', 'zh-CN') : topic === 'zh' ? 'zh-CN' : 'en'
  let valid = true
  hint.textContent = text('Leave blank to share just the text.', '留空仅复制文案。')
  if (raw) {
    try {
      const url = new URL(raw)
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.search ||
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      )
        throw Error('URL')
      url.hash = fragment
      post.textContent += '\n\n' + url.href
      hint.textContent = text(
        'The link opens this design. Check the public site first.',
        '链接直达当前花型。发布前请确认网站可以访问。',
      )
    } catch {
      valid = false
      hint.textContent = text(
        'Use a public HTTPS address without credentials or query parameters.',
        '请填公开 HTTPS 地址，去掉登录信息和查询参数。',
      )
    }
  }
  byId('copy').disabled = !valid
  input.setAttribute('aria-invalid', String(!valid))
}
async function copy(node) {
  const status = byId('status')
  try {
    await navigator.clipboard.writeText(node.textContent)
    status.textContent = text('Copied', '已复制')
  } catch {
    const range = document.createRange()
    range.selectNodeContents(node)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    status.textContent = text(
      'Selected. Use your device’s Copy command.',
      '已选中，请使用设备的复制功能。',
    )
  }
  clearTimeout(timer)
  timer = setTimeout(() => status.replaceChildren(), 2500)
}
for (const card of cards)
  card.onclick = () => {
    selected = card
    render()
  }
for (const tab of tabs)
  tab.onclick = () => {
    topic = tab.dataset.topic
    render()
  }
byId('language').onclick = () => {
  zh = !zh
  if (topic !== 'tech') topic = zh ? 'zh' : 'en'
  render()
}
byId('url').oninput = updatePost
byId('copy').onclick = () => copy(byId('post'))
byId('code').onclick = () => copy(byId('code').querySelector('code'))
for (const video of document.querySelectorAll('video'))
  video.onplay = () => {
    for (const other of document.querySelectorAll('video')) if (other !== video) other.pause()
  }
render()
