import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { unzipSync, strFromU8 } from 'fflate'
import { playground } from './playground.js'

async function download(page, locator) {
  const saved = page.waitForEvent('download')
  await locator.click()
  return saved
}

async function saveHTML(page, dir, name) {
  await page.click('#share')
  const saved = await download(
    page,
    page.getByRole('button', { name: 'Download interactive HTML' }),
  )
  const path = join(dir, name + '.html')
  await saved.saveAs(path)
  return pathToFileURL(path)
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const petals = (page) => page.getByRole('slider', { name: 'Petals', exact: true })
const value = (page, label) => page.getByRole('spinbutton', { name: label + ' · value' })
const body = (page) => page.locator('#screen')
const summary = (page, n) =>
  body(page)
    .getByText(n + ' petals · 62 layers', { exact: true })
    .waitFor()
async function png(page, selector) {
  const image = await readFile(await (await download(page, page.locator(selector))).path())
  assert.equal(image.toString('ascii', 1, 4), 'PNG')
  return [image.readUInt32BE(16), image.readUInt32BE(20)]
}
async function widthCheck(page, widths) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 500 ? 800 : 900 })
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
}

test(
  'remix → short recipe → offline HTML → second remix → edited Swift project',
  { timeout: 120000 },
  async (t) => {
    const { page, origin, click, see } = await playground(t)
    const dir = await mkdtemp(join(tmpdir(), 'pocket-remix-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const workers = [],
      requests = []
    page.on('worker', (worker) => workers.push(worker))
    page.on('request', (request) => {
      if (request.url().startsWith('http')) requests.push(request.url())
    })
    await page.goto(origin + '/play?session=do-not-share')
    await see('Solar flare')
    await click('Pause')
    await see('Play')
    const start = requests.length
    await button(page, 'Tidal').click()
    await petals(page).press('ArrowRight')
    await summary(page, 8)
    await see('Tidal pool')
    await click('Flip colors')
    await see('Play')
    await page.evaluate(() => document.body.append('visitor-only-837'))
    await page.click('#share')
    const link = await page.innerText('#sheet code')
    assert.equal(new URL(link).search, '')
    assert.equal(new URL(link).hash, '#v1.5.35.q.1')
    assert.ok(!link.includes('session'))
    assert.match(await page.innerText('#sheet'), /only works on this computer/)
    const card = await download(page, button(page, 'Save share card'))
    const bytes = await readFile(await card.path())
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1200, 630])
    await page.click('#closeSheet')
    await button(page, 'Show in source · Petals').click()
    assert.equal(await page.textContent('#sheet pre .find'), '8')
    await page.click('#closeSheet')
    assert.deepEqual(await png(page, '#card'), [2160, 3840])
    assert.equal(workers.length, 1)
    assert.deepEqual(requests.slice(start), [])
    const edit = await page.getAttribute('#editHere', 'href')
    assert.equal(edit, '/?example=Bloom#v1.5.35.q.1')
    const one = await saveHTML(page, dir, 'one')
    const html = await readFile(one, 'utf8')
    assert.ok(!html.includes('visitor-only-837'))
    assert.ok(!html.includes('do-not-share'))
    await page.goto(link)
    await summary(page, 8)
    await see('Tidal pool')
    await see('Pause')
    await page.goto(origin + edit)
    await summary(page, 8)
    assert.match(await page.inputValue('#source'), /let petals = 8\b/)
    assert.match(await page.inputValue('#source'), /let palette = 1\b/)
    await page.context().setOffline(true)
    const before = requests.length
    await page.goto(one.href)
    await summary(page, 8)
    await see('Pause')
    await see('Tidal pool')
    assert.ok(await page.locator('#editHere').isHidden())
    await button(page, 'Orchid').click()
    await petals(page).press('End')
    await summary(page, 15)
    await page.click('#reset')
    await summary(page, 8)
    await see('Tidal pool')
    await button(page, 'Orchid').click()
    await petals(page).press('End')
    await summary(page, 15)
    const two = await saveHTML(page, dir, 'two')
    await page.goto(two.href)
    await summary(page, 15)
    await see('Wild orchid')
    await page.click('#viewSource')
    const source = await page.textContent('#sheet pre')
    assert.match(source, /let petals = 15\b/)
    assert.match(source, /let palette = 2\b/)
    assert.doesNotMatch(source, /PocketTuning/)
    await page.click('#closeSheet')
    const xcode = await download(page, page.locator('#xcode'))
    const zip = unzipSync(await readFile(await xcode.path()))
    assert.equal(strFromU8(zip['Pocket/Bloom.swift']), source)
    assert.ok(zip['Pocket/Pocket.xcodeproj/project.pbxproj'])
    await widthCheck(page, [1440, 920, 851, 780, 550, 390, 320])
    await page.click('#expand')
    await page.locator('#stage.immersive').waitFor()
    await page.keyboard.press('Escape')
    assert.ok(await page.locator('#showControls').isHidden())
    await page.click('#language')
    assert.ok(await button(page, '分享').isVisible())
    await button(page, 'Swift 源码').click()
    assert.equal(await page.textContent('#sheet pre'), source)
    await page.click('#closeSheet')
    assert.deepEqual(requests.slice(before), [])
    // A recipient can safely read and edit a remix before deciding to run it.
    await page.context().setOffline(false)
    await page.setViewportSize({ width: 1320, height: 920 })
    await page.goto(origin)
    await see('750 ml')
    const count = requests.filter((url) => url.endsWith('/compile')).length
    await page.setInputFiles('#openFiles', fileURLToPath(two))
    await page.locator('#extractProject').waitFor()
    assert.equal(await page.locator('#packageViewer iframe').count(), 0)
    await page.click('#extractProject')
    assert.equal(await page.innerText('#status'), 'Press Run')
    assert.equal(await page.inputValue('#source'), source)
    assert.equal(requests.filter((url) => url.endsWith('/compile')).length, count)
    await page.click('#run')
    await summary(page, 15)
    await see('Wild orchid')
    await petals(page).press('Home')
    await summary(page, 3)
  },
)

test(
  'editor tuning preserves state without compiling, survives restart and never clobbers a newer draft',
  { timeout: 120000 },
  async (t) => {
    const { page, origin, click, see, ready } = await playground(t)
    const calls = []
    page.on('request', (request) => {
      if (request.url().endsWith('/compile')) calls.push(request.postDataJSON())
    })
    await page.goto(origin + '/?example=Bloom')
    await ready()
    await click('Pause')
    await click('Flip colors')
    await see('Play')
    const field = value(page, 'Petals')
    await field.fill('14')
    await field.press('Enter')
    await summary(page, 14)
    await see('Play')
    await field.fill('25')
    await field.press('Enter')
    assert.equal(await field.inputValue(), '14')
    await button(page, 'Grove').click()
    await see('Citrus grove')
    await see('Play')
    const draft = await page.inputValue('#source')
    assert.match(draft, /let petals = 14\b/)
    assert.match(draft, /let palette = 3\b/)
    assert.equal(await page.textContent('#highlight'), draft + '\n ')
    await button(page, 'Show Petals in source').click()
    assert.equal(
      await page
        .locator('#source')
        .evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd)),
      '14',
    )
    assert.equal(calls.length, 1)
    assert.match(calls[0].files[0].source, /PocketTuning\.whole\(0\)/)
    await page.click('#restart')
    await see('Pause')
    await summary(page, 14)
    await see('Citrus grove')
    assert.equal(calls.length, 1)
    await widthCheck(page, [1440, 1100, 1041, 900, 760, 390, 320, 1360])
    await page.click('#playExport')
    assert.match(await page.innerText('#included'), /source and bundled assets/)
    const saved = await download(page, page.locator('#savePlay'))
    const dir = await mkdtemp(join(tmpdir(), 'pocket-editor-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'export.html')
    await saved.saveAs(file)
    assert.equal(saved.suggestedFilename(), 'Bloom-Play.html')
    const edited = draft + '\n// unsaved changes'
    await page.fill('#source', edited)
    assert.ok(await page.locator('#livePanel').isHidden())
    await page.click('#restart')
    await ready()
    assert.ok(await page.locator('#livePanel').isHidden())
    assert.equal(await page.inputValue('#source'), edited)
    await page.goto(pathToFileURL(file).href + '#v1.z.z.z.z')
    await summary(page, 14)
    await see('Citrus grove')
    assert.equal(await page.innerText('#card'), 'Save wallpaper')
    await page.click('#viewSource')
    assert.equal(await page.textContent('#sheet pre'), draft)
  },
)

test(
  'a control in a different file jumps into its current literal after other values grow',
  { timeout: 90000 },
  async (t) => {
    const { page, origin, see, ready } = await playground(t)
    await page.goto(origin)
    await ready()
    const sources = [
      [
        'Main.swift',
        'import SwiftUI\nstruct ContentView: View { var body: some View { Badge() } }',
      ],
      [
        'Badge.swift',
        [
          'import SwiftUI',
          'struct Badge: View {',
          '  var body: some View {',
          '    let count = 9 // @tune 1...12',
          '    let opacity = -0.25 // @tune -1...1 step 0.25',
          '    Text("Count \\(count)")',
          '  }',
          '}',
        ].join('\r\n'),
      ],
    ]
    await page.setInputFiles(
      '#openFiles',
      sources.map(([name, text]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })),
    )
    await page.click('#run')
    await ready()
    await see('Count 9')
    await page.selectOption('#files', 'Main.swift')
    await page.getByRole('slider', { name: 'Count', exact: true }).press('End')
    await see('Count 12')
    await button(page, 'Show Opacity in source').click()
    assert.equal(await page.inputValue('#files'), 'Badge.swift')
    assert.equal(
      await page
        .locator('#source')
        .evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd)),
      '-0.25',
    )
    const opacity = value(page, 'Opacity')
    await opacity.fill('1')
    await opacity.press('Enter')
    assert.match(await page.inputValue('#source'), /let opacity = 1\.0 /)
    assert.equal(await page.textContent('#highlight'), (await page.inputValue('#source')) + '\n ')
    await page.click('#resetTuning')
    await see('Count 9')
    assert.equal(await page.textContent('#highlight'), (await page.inputValue('#source')) + '\n ')
  },
)

test(
  'custom projects keep their files as data, even with HTML and template literals in source',
  { timeout: 90000 },
  async (t) => {
    const { page, origin, see } = await playground(t)
    const files = [
      {
        name: '@@SCRIPT@@.swift',
        source:
          'import SwiftUI\nstruct ContentView: View { var body: some View { Text(hello) } }\n// </script><h1 id="unexpected">oops</h1> @@WORKER@@ $&\n',
      },
      { name: 'Labels.swift', source: 'let hello = "hello from Swift!"\n' },
    ]
    const response = await page.request.post(origin + '/play', {
      headers: { origin },
      data: { files },
    })
    assert.equal(response.status(), 200)
    assert.match(response.headers()['content-disposition'], /^attachment;/)
    const dir = await mkdtemp(join(tmpdir(), 'pocket-generic-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const { writeFile } = await import('node:fs/promises')
    const file = join(dir, 'generic.html')
    await writeFile(file, await response.body())
    await page.context().setOffline(true)
    await page.goto(pathToFileURL(file).href)
    await see('hello from Swift!')
    const next = await saveHTML(page, dir, 'remix')
    await page.goto(next.href)
    await see('hello from Swift!')
    assert.equal(await page.locator('#unexpected').count(), 0)
    assert.ok(await page.locator('#mixActions').isHidden())
    assert.equal(await page.innerText('#headline'), '@@SCRIPT@@.')
    await page.click('#viewSource')
    assert.equal(await page.textContent('#sheet pre'), files[0].source)
    await page.selectOption('#sheet select', 'Labels.swift')
    assert.equal(await page.textContent('#sheet pre'), files[1].source)
  },
)

test(
  'Bloom loads a dropped PNG offline, rejects edits and accepts the visible fallback code',
  { timeout: 90000 },
  async (t) => {
    const { page, origin, click, see } = await playground(t)
    await page.goto(origin + '/play#v1.5.35.q.1')
    await see('Tidal pool')
    await click('Pause')
    await see('Play')
    await page.context().setOffline(true)
    const requests = []
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) requests.push(r.url())
    })
    await page.click('#share')
    const code = await page.textContent('.remix-code strong')
    assert.equal(code, 'B1-5-35-Q-1')
    const file = await download(page, button(page, 'Save share card'))
    const png = await readFile(await file.path())
    assert.ok(png.subarray(0, 128).includes(code))
    assert.ok(!png.includes('struct Bloom'))
    await page.click('#closeSheet')
    await page.click('#reset')
    await see('Solar flare')
    // Preserve a real File in the browser and use the same drag and drop
    // path as a visitor. No decoding of pixels is needed on import.
    async function drop(data) {
      await page.evaluate(async (png) => {
        const bytes = Uint8Array.from(atob(png), (v) => v.charCodeAt(0))
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File([bytes], 'card.png', { type: 'image/png' }))
        document.dispatchEvent(new DragEvent('dragover', { dataTransfer }))
        document.dispatchEvent(new DragEvent('drop', { dataTransfer }))
      }, data.toString('base64'))
    }
    await drop(png)
    await see('Tidal pool')
    await summary(page, 8)
    await see('Play')
    png[png.indexOf(code) + 3] = 54
    await drop(png)
    await page
      .locator('#message')
      .getByText(/original PNG/)
      .waitFor()
    await summary(page, 8)
    await page.click('#reset')
    await see('Solar flare')
    await page.click('#remix')
    await page.fill('#artworkCode', 'B1-Z-35-Q-0')
    await page.press('#artworkCode', 'Enter')
    await page.locator('#sheet #message').waitFor()
    await summary(page, 7)
    await page.fill('#artworkCode', code.toLowerCase())
    await page.locator('#artworkCode').dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    assert.ok(await page.locator('#sheet').isVisible())
    await summary(page, 7)
    await page.press('#artworkCode', 'Enter')
    assert.ok(await page.locator('#sheet').isHidden())
    await see('Tidal pool')
    await summary(page, 8)
    await see('Play')
    assert.deepEqual(requests, [])
  },
)

test('image sharing uses a single stamped PNG, never the project or a local link', async (t) => {
  const { page, origin, see } = await playground(t)
  // Test doubles keep the test independent of the OS picker and clipboard.
  await page.addInitScript(() => {
    Object.defineProperties(navigator, {
      canShare: { value: () => true },
      share: {
        value: async (data) => {
          const image = data.files[0]
          window.result = {
            keys: Object.keys(data).sort(),
            count: data.files.length,
            name: image.name,
            type: image.type,
            text: data.text,
            tag: (await image.slice(0, 128).text()).includes('B1-4-35-Q-0'),
          }
        },
      },
    })
  })
  await page.goto(origin + '/play')
  await see('Solar flare')
  await page.click('#share')
  await button(page, 'Share image…').click()
  await page.waitForFunction(() => window.result)
  assert.deepEqual(await page.evaluate(() => window.result), {
    keys: ['files', 'text', 'title'],
    count: 1,
    name: 'Bloom-card.png',
    type: 'image/png',
    text: 'Bloom · B1-4-35-Q-0',
    tag: true,
  })
})
