import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { playground } from './playground.js'
import { appTarget, withoutPreviews, swiftCode } from '../web/swift.js'
test('Availability on a preview does not leak to following declarations in the browser',()=>{
  const annotated='@available(iOS 17, *) @MainActor #Preview { Text("Hi") }\n@MainActor struct Main {}'
  assert.equal(withoutPreviews(annotated).trim(),'@MainActor struct Main {}')
  const source='@available(iOS 17, *)\nstruct A {}\n@available(iOS 17, *)\n// a note\n#Preview("test") { Text("Hi") }\nstruct B {}\n@available(iOS 17, *) #Preview { Text("Other") }'
  const stripped=withoutPreviews(source)
  assert.equal(stripped.length,source.length)
  assert.equal(stripped.match(/@available/g).length,1)
  assert.equal(stripped.indexOf('struct B'),source.indexOf('struct B'))
  assert.equal(stripped.includes('#Preview'),false)
  assert(appTarget([{name:'Set.swift',source}],'Set.swift:2',{forPreview:true}).some(f=>f.source.includes('Text("Other")')))
})
import { importProject } from '../web/files.js'
import { projectEntries } from '../web/assets.js'
import { loadProject } from '../offline.js'

test('SwiftUI standalone target selection preserves user files and line numbers', async () => {
  const source = await readFile('tests/fixtures/ContentView.swift', 'utf8')
  const files = [{ name: 'ContentView.swift', source }]
  const target = appTarget(files)
  assert.equal(target.length, 2)
  assert.equal(target[0].source, source)
  assert.match(target[1].source, /ContentView\(person: "Taylor"\)/)
  assert.equal(appTarget(target), target)
  const stripped = withoutPreviews(source)
  assert.equal(stripped.length, source.length)
  assert.ok(!stripped.includes('#Preview') && stripped.includes('private func greeting'))
  const view = '/* @main /* #Preview { */ } */\nstruct Home: View { let hint = #"@main }"# }'
  assert.ok(!swiftCode(view).includes('@main'))
  assert.match(appTarget([{ name: 'Home.swift', source: view }])[1].source, /Home\(\)/)
  assert.equal(
    withoutPreviews('let text = """\n#Preview { ignore }\n"""'),
    'let text = """\n#Preview { ignore }\n"""',
  )
  assert.throws(() => withoutPreviews('#Preview { X()'), /Unclosed/)
})

test('an exported standalone launcher can see file-private views and preview data', () => {
  for (const body of [
    'private struct Card: View { var body: some View { Text("Hi") } }',
    'fileprivate let title = "Card"\n#Preview { Text(title) }',
    'import Foundation\n#Preview { Text(UUID().uuidString) }',
  ]) {
    const source = 'import SwiftUI\n' + body + '\n'
    const files = [{ name: 'Card.swift', source }]
    const exported = appTarget(files)
    assert.equal(exported.length, 1)
    assert.equal(exported[0].name, 'Card.swift')
    assert.ok(exported[0].source.startsWith(source))
    assert.match(exported[0].source, /@main\nstruct PocketLauncher: App/)
    assert.equal(appTarget(exported), exported)
    assert.equal(files[0].source, source)
  }
})

test(
  'a standalone Xcode view runs and exports with an implicit launcher',
  { timeout: 120000 },
  async (t) => {
    const { page, click, see, ready, origin, ui } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    await page.click('#import')
    const chooser = page.waitForEvent('filechooser')
    await page.click('#chooseFiles')
    await (await chooser).setFiles('tests/fixtures/ContentView.swift')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await page.click('#run')
    await ready()
    await see('Hello, Taylor!')
    await click('Taps · 0')
    await see('Taps · 1')
    const icon = ui.locator('[aria-label=globe] svg')
    assert.equal(await icon.evaluate((s) => getComputedStyle(s).color), 'rgb(0, 136, 255)')
    const zip = page.waitForEvent('download')
    await page.click('#export')
    const result = unzipSync(await readFile(await (await zip).path()))
    assert.equal(
      strFromU8(result['Pocket/ContentView.swift']),
      await readFile('tests/fixtures/ContentView.swift', 'utf8'),
    )
    assert.match(
      strFromU8(result['Pocket/PocketLauncher.swift']),
      /ContentView\(person: "Taylor"\)/,
    )
    assert.match(
      strFromU8(result['Pocket/Pocket.xcodeproj/project.pbxproj']),
      /PocketLauncher.swift/,
    )
  },
)

test(
  'directory and ZIP imports resolve scaled and dark assets from Contents.json',
  { timeout: 120000 },
  async (t) => {
    const { page, origin, ready, see, ui } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    const folder = await mkdtemp(join(tmpdir(), 'pocketproject-'))
    t.after(() => rm(folder, { recursive: true, force: true }))
    const root = '01/Assets.xcassets/Mark.imageset/'
    const manifest = {
      images: [
        { idiom: 'universal', filename: 'light.PNG', scale: '2x' },
        {
          idiom: 'universal',
          filename: 'night.png',
          scale: '3x',
          appearances: [{ appearance: 'luminosity', value: 'dark' }],
        },
      ],
    }
    const picture = async (width) =>
      Buffer.from(
        await page.evaluate((w) => {
          const c = document.createElement('canvas')
          c.width = c.height = w
          const ctx = c.getContext('2d')
          ctx.fillStyle = w === 64 ? '#ffcc00' : '#003366'
          ctx.fillRect(0, 0, w, w)
          return c.toDataURL().split(',')[1]
        }, width),
        'base64',
      )
    const entries = {
      '01/ContentView.swift': await readFile('tests/fixtures/Picture.swift'),
      'AppUITests/Fail.swift': Buffer.from('not part of this target'),
      'AppTests/Invalid.swift': Buffer.from('should never compile'),
      [root + 'Contents.json']: Buffer.from(JSON.stringify(manifest)),
      [root + 'light.PNG']: await picture(64),
      [root + 'night.png']: await picture(96),
      [root + 'ignored.png']: await picture(44),
    }
    for (const dir of [root, 'AppUITests', 'AppTests'])
      await mkdir(join(folder, dir), { recursive: true })
    for (const [path, data] of Object.entries(entries)) await writeFile(join(folder, path), data)
    const cli = await loadProject(folder)
    const zip = await importProject([new File([zipSync(entries)], 'project.zip')])
    const order = (files) => files.sort((a, b) => a.name.localeCompare(b.name))
    assert.deepEqual(order(cli), order(zip))
    assert.deepEqual(cli.map((f) => f.name).sort(), [
      'ContentView.swift',
      'Mark@2x.png',
      'Mark@dark@3x.png',
    ])
    const out = JSON.parse(
      projectEntries(cli).find((f) => f.name.endsWith('Mark.imageset/Contents.json')).source,
    )
    assert.equal(out.images.find((i) => i.scale === '3x').appearances[0].value, 'dark')
    await page.click('#import')
    const chooser = page.waitForEvent('filechooser')
    await page.click('#chooseFolder')
    await (await chooser).setFiles(folder)
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await page.click('#run')
    await ready()
    await see('Bundled picture')
    const img = ui.locator('img[alt=Mark]')
    const width = () =>
      img.evaluate(async (c) => {
        await c.decode()
        return c.naturalWidth
      })
    assert.equal(await width(), 64)
    await page.click('#display')
    await page.selectOption('#theme', 'dark')
    assert.equal(await width(), 96)
  },
)

test(
  'a named preview bypasses the App entry, preserves private access and owns @Previewable state',
  { timeout: 120000 },
  async (t) => {
    const { origin, page, ready, click, see } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    const file = 'tests/fixtures/Multiple.swift'
    await page.locator('#openFiles').setInputFiles(file)
    await page.locator('#previewTarget').waitFor()
    const source = await readFile(file, 'utf8')
    const names = await page.locator('#previewTarget option').allTextContents()
    assert.deepEqual(names, ['App entry', '#Preview · Profile', '#Preview · Counter'])
    await page.click('#run')
    await ready()
    await see('Application entry')
    await page.selectOption('#previewTarget', 'Multiple.swift:1')
    await ready()
    await see('Welcome, 雨')
    await page.selectOption('#previewTarget', 'Multiple.swift:2')
    await ready()
    await click('Count 0')
    await see('Count 1')
    await page.click('#restart')
    await ready()
    await see('Count 0')
    assert.equal(await page.inputValue('#source'), source)
    const download = page.waitForEvent('download')
    await page.click('#export')
    const archive = unzipSync(await readFile(await (await download).path()))
    assert.equal(strFromU8(archive['Pocket/Multiple.swift']), source)
    assert.equal(archive['Pocket/PocketLauncher.swift'], undefined)
    await page.selectOption('#previewTarget', '')
    await ready()
    await see('Application entry')
    await page.setViewportSize({ width: 320, height: 760 })
    await page.click('#codeTab')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  },
)
