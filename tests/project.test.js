import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate'
import { validate, xcodeProject, browserInputs, imageURL, validModule } from '../web/project.js'
import { importProject } from '../web/files.js'
import { playground, attachPicture } from './playground.js'

test('Mislabeled raster assets use the bytes for MIME and never treat a PDF as a raster',()=>{
  const jpeg={name:'gradient.png',source:'/9j/4AAQSkZJRgAB'}
  const image={name:'file.JPG',source:'iVBORw0KGgo='}
  validate([{name:'View.swift',source:'import SwiftUI'},jpeg,image])
  assert.equal(imageURL(jpeg),'data:image/jpeg;base64,'+jpeg.source)
  assert.equal(imageURL(image),'data:image/png;base64,'+image.source)
  assert.throws(()=>validate([{...jpeg,source:'JVBERi0xLjQK'}]),/valid PNG/)
  assert.throws(()=>validate([{...jpeg,name:'gradient.pdf'}]),/valid PNG/)
  assert.equal(validModule('App'),true)
  assert.equal(validModule('app'),false)
})
test('artwork references retain identity only and work solely in browser compiler inputs',()=>{
  const original=[{name:'App.swift',source:'import SwiftUI'},{name:'Bird@dark@2x.png',namespace:'Models',source:'iVBORw0KGgo='}]
  validate(original)
  const inputs=browserInputs(original)
  const options={artworkReferences:true}
  assert.deepEqual(inputs[1],{name:'Bird@dark@2x.png',namespace:'Models',artworkReference:true})
  assert.equal(original[1].source,'iVBORw0KGgo=')
  assert.equal(inputs[0],original[0])
  validate(inputs,options)
  assert.throws(()=>validate(inputs))
  for(const patch of [{name:'Code.swift'},{name:'File.txt'},{name:'Data.xcdatamodel'},{name:'Settings.colorset'},
    {source:'iVBORw0KGgo='},{source:null},{module:'Missing'},{namespace:'../escape'},{artworkReference:false}]){
    assert.throws(()=>validate([inputs[0],{...inputs[1],...patch}],options))
  }
  assert.throws(()=>validate([...inputs,{...inputs[1],name:'Bird@dark@2x.jpg'}],options),/Duplicate image/)
  assert.throws(()=>validate([{name:'Fake.png',source:'wrong'}],options),/valid PNG/)
  const art=name=>validate([inputs[0],{name,artworkReference:true}],options)
  art('Sun · light, night (2).png')
  for(const name of ['../sun.png','dir/red, blue.png','x:green.png','x\n.png','A..b.png'])assert.throws(()=>art(name))
})

test('safe flat Xcode target references every source and ignores build scripts', async () => {
  for (const name of [
    '../View.swift',
    '.hidden.swift',
    '..swift',
    'folder/view.swift',
    'dir\\file.swift',
    'x\n.swift',
    'Project.pbxproj',
    'Package.swift/evil',
    'a";.swift',
  ]) {
    assert.throws(() => validate([{ name, source: '' }]))
  }
  const files = [
    { name: 'App.swift', source: '@main' },
    { name: '绘制.swift', source: 'struct 形状 {}' },
    { name: 'Finish.metal', source: 'metal' },
  ]
  assert.throws(() => validate([...files, { name: 'app.swift', source: '' }]), /Duplicate/)
  assert.throws(() => validate([{ name: 'App.swift', source: '叁'.repeat(700000) }]), /2 MiB/)
  const project = xcodeProject(await readFile('web/project.pbxproj', 'utf8'), files)
  const ids = project.match(/PBXSourcesBuildPhase;.*?files = \(([^)]+)\)/)[1].split(',')
  assert.equal(ids.length, 3)
  ids.forEach((id, i) => {
    const ref = project.match(new RegExp(id + ' = .+PBXBuildFile; fileRef = (\\w+);'))[1]
    assert.ok(
      project
        .split('\n')
        .some(
          (line) => line.includes(ref + ' = ') && line.includes('path = "' + files[i].name + '"'),
        ),
    )
  })
  const zip = zipSync({
    'App/Views/App.swift': strToU8('@main'),
    'App/Tests/Something.swift': strToU8('unused'),
    'App/Package.swift': strToU8('unused'),
    'App/MyProject.xcodeproj/project.pbxproj': strToU8('unused'),
    'App/Scripts/build.sh': strToU8('unused'),
  })
  assert.deepEqual(await importProject([new File([zip], 'App.zip')]), [files[0]])
})
test(
  'multi-file edits, selection, ZIP round-trip, offline SceneKit and Metal',
  { timeout: 150000 },
  async (t) => {
    const { page, ui, origin, click, ready, see } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    assert.equal(await page.locator('#native').isDisabled(), true)
    await page.click('#addFile')
    await page.fill('#fileName', 'App.swift')
    await page.click('#saveFile')
    assert.match(await page.innerText('#fileError'), /Duplicate/)
    await page.fill('#fileName', 'Count.swift')
    await page.click('#saveFile')
    await page.fill('#source', 'let count = 9')
    await page.click('#fileMenu')
    await page.fill('#fileName', 'Goal.swift')
    await page.click('#saveFile')
    await page.selectOption('#files', 'App.swift')
    const code = (await page.inputValue('#source')).replace('cups = 3', 'cups = count')
    await page.fill('#source', code)
    await page.click('#run')
    await ready()
    await see('2250 ml')
    await page.selectOption('#files', 'Goal.swift')
    await page.fill('#source', 'let count = missing')
    await page.click('#run')
    await page.waitForSelector('#error:visible')
    assert.match(await page.innerText('#error'), /Goal.swift:1/)
    await click('Undo last glass')
    await see('2000 ml')
    await page.fill('#source', 'let count = 9')
    const download = async (id) => {
      const pending = page.waitForEvent('download')
      await page.click('#' + id)
      return await pending
    }
    const bytes = await readFile(await (await download('export')).path())
    const zip = unzipSync(bytes)
    assert.equal(strFromU8(zip['Pocket/Goal.swift']), 'let count = 9')
    assert.equal(strFromU8(zip['Pocket/App.swift']), code)
    await page
      .locator('#openFiles')
      .setInputFiles({ name: 'Pocket.zip', mimeType: 'application/zip', buffer: bytes })
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await see('2000 ml')
    await page.click('#run')
    await ready()
    await see('2250 ml')
    await page.selectOption('#example', 'Prism')
    await ready()
    await see('Prism')
    await page.waitForFunction(
      () => document.querySelector('[data-view=shader]>canvas')?.height === 46,
    )
    const checkLayout = async () => {
      const result = await ui.locator('[data-view=uiHost]').evaluate((el) => {
        const label = el.lastElementChild
        return [
          label.offsetTop,
          Math.abs(label.offsetLeft + label.offsetWidth / 2 - el.offsetWidth / 2),
        ]
      })
      assert.equal(result[0], 26)
      assert.ok(result[1] <= 1)
    }
    await checkLayout()
    await click('Switch finish')
    await see('01   /   Cobalt')
    await page.click('#rotate')
    // The two 54pt side insets leave 402pt for the scene in landscape.
    await page.waitForFunction(() => {
      const canvas = document.querySelector('[data-view=scene3D] canvas')
      return canvas?.width === 402 && canvas.height === 291
    })
    await checkLayout()
    await page.click('#display')
    await page.selectOption('#theme', 'dark')
    await page.selectOption('#typeSize', 'extra-extra-large')
    assert.ok(
      await ui.evaluate(
        (el) => el.classList.contains('dark') && parseFloat(getComputedStyle(el).fontSize) > 20,
      ),
    )
    await page.selectOption('#typeSize', 'large')
    const png = await readFile(await (await download('capture')).path())
    assert.equal(png.readUInt32BE(16), 1688)
    assert.equal(png.readUInt32BE(20), 780)
    const blue = await page.evaluate(async (value) => {
      const image = await createImageBitmap(
        new Blob([Uint8Array.from(atob(value), (ch) => ch.charCodeAt(0))], { type: 'image/png' }),
      )
      const c = document.createElement('canvas')
      c.width = 168
      c.height = 78
      const ctx = c.getContext('2d')
      ctx.drawImage(image, 0, 0, c.width, c.height)
      const bytes = ctx.getImageData(16, 10, 70, 50).data
      let count = 0
      for (let i = 0; i < bytes.length; i += 4) if (bytes[i + 2] - bytes[i] > 55) count++
      image.close()
      return count
    }, png.toString('base64'))
    assert.ok(blue > 50, 'Screenshot should include the cobalt model')
    const dir = await mkdtemp(join(tmpdir(), 'pocket-offline-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const html = join(dir, 'Prism.html')
    await (await download('offline')).saveAs(html)
    await page.context().setOffline(true)
    await page.goto(pathToFileURL(html).href)
    await see('Prism')
    await click('Switch finish')
    await see('01   /   Cobalt')
    await checkLayout()
    await page.click('#restart')
    await see('02   /   Ember')
  },
)

test(
  'tabs, adaptive grid, color scheme, scoped AppStorage and transient state',
  { timeout: 100000 },
  async (t) => {
    const { page, ui, origin, click, see, ready } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    await page.selectOption('#example', 'Swatches')
    await ready()
    await see('Saved · Apricot')
    const grid = ui.locator('[data-view=grid]')
    const columns = () =>
      grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    assert.equal(await columns(), 2)
    const palette = ui.getByRole('tab', { name: /Palette/ })
    const saved = ui.getByRole('tab', { name: /Saved/ })
    await palette.press('ArrowRight')
    await see('Favorite')
    assert.equal(await saved.getAttribute('aria-selected'), 'true')
    assert.ok(await saved.evaluate((b) => b === document.activeElement && b.tabIndex === 0))
    await saved.press('Home')
    await see('Color studies')
    assert.equal(await palette.getAttribute('aria-selected'), 'true')
    await ui.getByText('Blue hour', { exact: true }).click()
    await see('Saved · Blue hour')
    await ui.getByRole('tab', { name: /Saved/ }).click()
    await see('Favorite')
    await click('Browse colors')
    await see('Color studies')
    await ui.getByRole('tab', { name: /Saved/ }).click()
    await page.click('#restart')
    await ready()
    await see('Saved · Blue hour')
    await page.click('#display')
    await page.selectOption('#theme', 'dark')
    await page.click('#closeDisplay')
    await see('NIGHT EDITION')
    await page.selectOption('#device', 'iPad')
    assert.equal(await columns(), 5)
    await page.reload()
    await see('750 ml')
    await page.selectOption('#example', 'Swatches')
    await ready()
    await see('Saved · Blue hour')
  },
)

test(
  'bundle image attachment, offline viewer, asset set import and Xcode resources',
  { timeout: 120000 },
  async (t) => {
    const { page, ui, origin, see, ready } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    const { swift, photo } = await attachPicture(page)
    await page.click('#run')
    await ready()
    const assertPicture = async () => {
      await see('Bundled picture')
      const img = ui.locator('img[alt=Mark]')
      await img.evaluate((node) => node.decode())
      assert.equal(await img.evaluate((node) => node.naturalWidth), 128)
      assert.equal(await img.evaluate((node) => node.offsetHeight), 160)
    }
    await assertPicture()
    const zip = page.waitForEvent('download')
    await page.click('#export')
    const result = unzipSync(await readFile(await (await zip).path()))
    assert.deepEqual(Buffer.from(result['Pocket/Assets.xcassets/Mark.imageset/Mark.png']), photo)
    const project = strFromU8(result['Pocket/Pocket.xcodeproj/project.pbxproj'])
    assert.match(project, /PBXResourcesBuildPhase;.*files = \(A0+4\)/)
    const buffer = Buffer.from(
      zipSync({
        'Client/App.swift': strToU8(swift),
        'Client/Assets.xcassets/Mark.imageset/photo@2x.png': photo,
      }),
    )
    await page
      .locator('#openFiles')
      .setInputFiles({ name: 'Client.zip', mimeType: 'application/zip', buffer })
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    assert.deepEqual(await page.locator('#files option').allTextContents(), [
      'App.swift',
      'Mark@2x.png',
    ])
    await page.click('#run')
    await ready()
    await assertPicture()
    const dir = await mkdtemp(join(tmpdir(), 'pocket-images-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const path = join(dir, 'Picture.html')
    const download = page.waitForEvent('download')
    await page.click('#offline')
    await (await download).saveAs(path)
    await page.context().setOffline(true)
    await page.goto(pathToFileURL(path).href)
    await assertPicture()
  },
)

test('native apps scope defaults and permissions to a project and its entry point', async () => {
  const { previewBundle } = await import('../native/server.js')
  const code = (name, field) => [
    {
      name: 'App.swift',
      source: '@main public struct ' + name + ': App { let n = ' + field + ' }',
    },
  ]
  const first = previewBundle(code('Daybook', 1), 'First')
  assert.match(first, /^org\.pocketswift\.preview\.p[a-f0-9]{20}$/)
  assert.equal(first, previewBundle(code('Daybook', 2), 'First'))
  assert.notEqual(first, previewBundle(code('Daybook', 1), 'Second'))
  assert.notEqual(first, previewBundle(code('FieldNotes', 1), 'First'))
})
