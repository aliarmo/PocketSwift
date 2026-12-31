// Export only the built-in examples. This command never exports the
// editor's active project, runs a remote compiler or requests permissions.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { parseArgs, promisify } from 'node:util'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { zipSync } from 'fflate'

const { values } = parseArgs({ options: { ios: { type: 'boolean' }, video: { type: 'string' } } })
const folder = 'dist/gallery'
const execute = promisify(execFile)
const english = {
  Bloom: 'Change the petals, save a wallpaper and drop the PNG back into the app.',
  Closet: 'Choose an outfit, try another palette and save it to the calendar.',
  Prism: 'Switch finishes. Turn off Rotate to study the reflections.',
  Daybook: 'Create a note, then open More to rename or duplicate it.',
  Orbit: 'Drag the planet to change its orbit. Try the live Swift controls.',
  Swatches: 'Pick a color and look for it in Saved.',
  Queue: 'Add a book, mark it as read and reverse the list. Watch its state follow the title.',
  FieldNotes: 'Choose a photo and double-tap to zoom. Some features require browser permissions.',
  Relay: 'Pause autoplay, pick a curve and tap Send across.',
  Tide: 'Add 250 ml or change the daily goal. Watch the next glass fill up.',
  Kit: 'Check off your keys, wallet and phone. Then clear the list.',
  Toolbar: 'Tap Add, choose Add two in Actions and try Reset.',
}
const topics = {
  Bloom: 'Canvas · @tune',
  Closet: 'DatePicker',
  Prism: 'SceneKit · Metal',
  Daybook: 'NavigationStack',
  Orbit: 'TimelineView · @tune',
  Swatches: 'TabView',
  Queue: 'List · ForEach',
  FieldNotes: 'UIKit · @Binding',
  Relay: 'withAnimation',
  Tide: '@State · ForEach',
  Kit: 'Toggle',
  Toolbar: 'ToolbarItem · Menu',
}
const apps = [
  ['Bloom', '绽放', '改花瓣数和配色，导出壁纸，再把原图拖回来。', '#fee2cd'],
  ['Closet', '搭配手记', '点「周末」换一身搭配，选个日期，在日历里找到它。', '#eae4d7'],
  ['Prism', '材质实验室', '点 Switch finish 换材质。关掉 Rotate，检查表面光泽。', '#e3e8f1'],
  ['Daybook', '随手记', '创建笔记，打开后用右上角的 More 改名或复制。', '#e6e3f4'],
  ['Orbit', '轨道', '拖动星体改变轨道，再用滑块控制运行速度。', '#e1e3f2'],
  ['Swatches', '色卡', '选中一个色块，切到 Saved 看收藏的颜色。', '#f3e3df'],
  ['Queue', '阅读清单', '添加一本书，标为已读。点 Reverse，查看状态是否跟着书名移动。', '#dcebe9'],
  [
    'FieldNotes',
    '观察笔记',
    '点 Photos 选一张本地照片，双击缩放。相机和定位取决于浏览器权限。',
    '#e4eadd',
  ],
  ['Relay', '接力', '暂停自动播放，换一条动画曲线，再点 Send across。', '#f4e8d6'],
  ['Tide', '喝水记录', '每次加 250 ml。试着调整每日目标，观察进度条。', '#dfeaf6'],
  ['Kit', '出门清单', '勾选钥匙、钱包和手机，检查提示，再清空清单。', '#e5ebe3'],
]
apps.push(['Toolbar', '工具栏', '点 Add，在 Actions 里加两次，再试试重置。', '#e9e7f2'])
await mkdir(folder + '/images', { recursive: true })
const agentApps = JSON.parse(await readFile('examples/Agent/apps.json', 'utf8'))
const archive = {}
async function include(name, data, level = 0) {
  if (data != null) {
    await writeFile(folder + '/' + name, data)
  } else data = await readFile(folder + '/' + name)
  archive['PocketSwift/' + name] = [typeof data === 'string' ? Buffer.from(data) : data, { level }]
}
if (values.ios) {
  const results = JSON.parse(await readFile('dist/fidelity/results.json', 'utf8'))
  const expected = apps
    .slice(0, -1)
    .map(([key]) => key)
    .concat('Cobalt')
    .sort()
  assert.deepEqual(
    results.map((x) => x.name).sort(),
    expected,
    'Run the complete bench:fidelity first.',
  )
  await include('Compare.html', await readFile('dist/fidelity/index.html'), 5)
  await include('results.json', JSON.stringify(results, null, 2), 5)
}
if (values.video) await include('Prism-iOS.mp4', await readFile(values.video))
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
async function compile(path, k, flags) {
  await execute(process.execPath, ['offline.js', path, folder + '/' + k + '.html', ...flags], {
    env: { ...process.env, ORIGIN: '' },
  })
  await include(k + '.html', null, 4)
  if (flags.includes('--xcode')) await include(k + '.zip')
}
try {
  const context = await browser.newContext({
    offline: true,
    viewport: { width: 536, height: 1040 },
    locale: 'en-US',
  })
  const sources = apps.map(([k]) => [
    k,
    k === 'Toolbar' ? 'tests/fixtures/Toolbar.swift' : 'examples/' + k,
  ])
  for (const { id, english } of agentApps)
    for (const k of english ? [id, id + 'English'] : [id]) sources.push([k, 'examples/Agent/' + k])
  for (const [k, source] of sources) {
    const editable = ['Bloom', 'Orbit'].includes(k)
    await compile(
      existsSync(source) ? source : source + '.swift',
      k,
      editable ? ['--xcode', '--play'] : ['--xcode'],
    )
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    await page.goto(pathToFileURL(folder + '/' + k + '.html').href)
    const screen = page.locator('#screen')
    await screen.locator('[data-view]').first().waitFor({ timeout: 18000 })
    if (k === 'Bloom') await screen.getByRole('button', { name: 'Pause' }).click()
    if (k === 'Prism') await screen.getByRole('switch', { name: 'Rotate' }).click()
    if (editable) {
      // Capture the actual app, excluding the player's surrounding chrome.
      await page.click('#expand')
    }
    await page.mouse.move(0, 0)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(400)
    const preview = await screen.screenshot({ type: 'png' })
    await include('images/' + k + '.png', preview)
    assert.deepEqual(errors, [])
    console.log('Verified', k)
    await page.close()
  }
  await compile('examples/Closet', 'Palette', ['--preview', '1'])
} finally {
  await browser.close()
}

const pair = (en, cn) => '<span lang="en">' + en + '</span><span lang="zh-CN">' + cn + '</span>'
// The card opens the English version when there is one and the page is in English.
const agentCards = agentApps
  .map(({ id, zh, en, english, color, topic, prompts, translated }) => {
    const card = (lang, k, title, messages, note) => `<article lang="${lang}">
  <a class="launch" href="${k}.html">
    <div class="stage" style="background:${color}"><img alt="" src="images/${k}.png" width="402" height="874"></div>
    <h2>${title}<i aria-hidden="true">↗</i></h2>
    ${messages.map((text) => '<p>“' + text + '”</p>').join('')}
  </a>
  <footer><span>${topic}${note}</span>
    <a download href="${k}.zip" aria-label="${title} Xcode">Xcode ↓</a></footer>
</article>`
    return (
      card('en', english ? id + 'English' : id, en, translated, english ? '' : ' · in Chinese') +
      card('zh-CN', id, zh, prompts, '')
    )
  })
  .join('\n')
const cards = apps
  .map(
    ([id, zh, description, color]) => `<article>
  <a class="launch" href="${id}.html">
    <div class="stage" style="background:${color}"><img alt="" src="images/${id}.png" width="402" height="874"></div>
    <h2>${pair(id, zh)}<i aria-hidden="true">↗</i></h2>
    <p>${pair(english[id], description)}</p>
  </a>
  <footer><span>${topics[id]}</span>
    <a download href="${id}.zip" aria-label="${id} Xcode">Xcode ↓</a></footer>
</article>`,
  )
  .join('\n')
const template = await readFile('web/gallery.html', 'utf8')
const parts = {
  STYLE: await readFile('web/gallery.css', 'utf8'),
  CARDS: cards,
  AGENT: agentCards,
  LINKS:
    (values.video
      ? '<a href="Prism-iOS.mp4">▷ ' + pair('iOS recording', '模拟器录像') + '</a>'
      : '') +
    (values.ios
      ? '<a href="Compare.html">' + pair('Compare with iOS', '对照 iOS 画面') + ' ↗</a>'
      : ''),
}
const page = template.replace(/@@([A-Z]+)@@/g, (_, k) => parts[k])
await include('index.html', page, 7)
await include('LICENSE', await readFile('LICENSE'))
await include(
  'README.txt',
  'Extract the entire folder and open index.html in Chrome. Bloom and Orbit include their Swift source.\n完整解压文件夹，在 Chrome 中打开 index.html。Bloom 和 Orbit 的 HTML 包含 Swift 源码。\n',
)
await writeFile('dist/Examples.html', page.replace('<head>', '<head><base href="gallery/">'))
const bundle = zipSync(archive)
await writeFile('dist/PocketSwift-Demos.zip', bundle)
console.log(
  'dist/PocketSwift-Demos.zip',
  Object.keys(archive).length,
  'entries',
  bundle.byteLength,
  'bytes',
)
