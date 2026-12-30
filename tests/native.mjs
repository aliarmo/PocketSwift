// Explicit opt-in only. This suite builds our own three-file example, uses
// dedicated PocketSwift simulators and never requests personal permissions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm, mkdir, writeFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { unzipSync } from 'fflate'
import { playground, attachPicture, prismMaterial } from './playground.js'

async function checkLinkedSwitch(page) {
  const button = page.getByRole('switch', { name: 'Rotate', exact: true })
  const box = await button.boundingBox()
  // Check the actual iOS video as well as the web control. Prism
  // has no other green elements in this row.
  async function expectState(on) {
    await page.waitForFunction(
      (on) => {
        const surface = document.querySelector('#screen').getBoundingClientRect()
        const toggle = document.querySelector('#screen .switch')
        if (toggle.getAttribute('aria-checked') !== String(on)) return false
        const rect = toggle.getBoundingClientRect()
        const canvas = document.querySelector('#glass canvas')
        const sx = canvas.width / surface.width,
          sy = canvas.height / surface.height
        const pixels = canvas
          .getContext('2d')
          .getImageData(
            (rect.left - surface.left) * sx,
            (rect.top - surface.top) * sy,
            rect.width * sx,
            rect.height * sy,
          ).data
        let green = 0
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i + 1] - pixels[i] > 45 && pixels[i + 1] - pixels[i + 2] > 35) green++
        return on ? green * 4 > pixels.length * 0.1 : green === 0
      },
      on,
      { timeout: 7000 },
    )
  }
  await expectState(true)
  for (const fraction of [0.5, 0.8, 0.1]) {
    for (const on of [false, true]) {
      await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2, { delay: 75 })
      await expectState(on)
      if (fraction === 0.5 && !on) {
        await page.click('#inspect')
        await page.click('#inspector [data-layer=diff]')
        const stats = JSON.parse(await page.getAttribute('#inspector output', 'data-stats'))
        assert.ok(stats.changed / stats.samples < 0.06, 'Prism should return to a common pose')
        await page.click('#closeInspection')
      }
    }
  }
}

async function exportApp(t, page, picture) {
  const pending = page.waitForEvent('download')
  await page.click('#export')
  const archive = unzipSync(await readFile(await (await pending).path()))
  const dir = await mkdtemp(join(tmpdir(), 'pocket-xcode-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  if (picture) await mkdir(join(dir, 'Assets.xcassets/Mark.imageset'), { recursive: true })
  await mkdir(join(dir, 'Pocket.xcodeproj'))
  const assets = picture
    ? [
        'Assets.xcassets/Contents.json',
        'Assets.xcassets/Mark.imageset/Contents.json',
        'Assets.xcassets/Mark.imageset/Mark.png',
      ]
    : ['Sculpture.swift', 'Finish.metal']
  for (const name of ['App.swift', ...assets, 'Pocket.xcodeproj/project.pbxproj']) {
    const content = archive['Pocket/' + name]
    if (name.endsWith('.png')) assert.deepEqual(Buffer.from(content), picture.photo)
    if (!name.includes('/'))
      assert.deepEqual(
        Buffer.from(content),
        picture
          ? name === 'Mark.png'
            ? picture.photo
            : Buffer.from(picture.swift)
          : await readFile('examples/Prism/' + name),
      )
    await writeFile(join(dir, name), content)
  }
  await promisify(execFile)(
    '/usr/bin/xcodebuild',
    [
      '-project',
      'Pocket.xcodeproj',
      '-scheme',
      'Pocket',
      '-destination',
      'generic/platform=iOS Simulator',
      '-derivedDataPath',
      'Build',
      'CODE_SIGNING_ALLOWED=NO',
      'ARCHS=arm64',
      'build',
    ],
    { cwd: dir, timeout: 240000, maxBuffer: 16 * 1024 * 1024 },
  )
  const app = join(dir, 'Build/Build/Products/Debug-iphonesimulator/Pocket.app')
  assert.ok((await stat(join(app, 'Pocket'))).size > 1024)
  if (picture) assert.ok((await stat(join(app, 'Assets.car'))).size > 100)
  else assert.ok((await stat(join(app, 'default.metallib'))).size > 1024)
}

test(
  'native SwiftUI, UIKit, SceneKit, Metal and interactive comparison',
  { timeout: 1200000 },
  async (t) => {
    assert.equal(process.platform, 'darwin', 'Requires a local Apple Silicon Mac and Xcode')
    const { page, ui, origin, ready, click, see } = await playground(t, { native: true })
    await page.goto(origin)
    await see('750 ml')
    assert.equal(await page.locator('#compare').isEnabled(), true)
    const forbidden = await fetch(origin + '/native', {
      method: 'POST',
      headers: { origin: 'https://example.org', 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(forbidden.status, 403)
    await page.selectOption('#example', 'Prism')
    await ready()
    await page.click('#compare')
    await ready()
    const simulator = page.locator('#glass canvas')
    const color = (expected) => prismMaterial(page, expected)
    await color('warm')
    await page.waitForFunction(
      () => document.querySelector('#glass canvas')?.dataset.codec === 'H.264',
      null,
      { timeout: 20000 },
    )
    const bounds = await simulator.boundingBox()
    const web = await ui.boundingBox()
    assert.ok(Math.abs(web.width - bounds.width) < 1 && bounds.x > web.x + web.width)
    console.log('Compare:', await page.innerText('#metrics'))
    await page.click('#linkTouches')
    await checkLinkedSwitch(page)
    await page.selectOption('#zoom', '1.25')
    await page.click('#pan')
    const viewport = page.locator('#canvas')
    const area = await viewport.boundingBox()
    const x = area.x + area.width * 0.4
    await page.mouse.move(x, area.y + area.height * 0.86)
    await page.mouse.down()
    await page.mouse.move(x, area.y + 64, { steps: 8 })
    await page.mouse.up()
    assert.ok((await viewport.evaluate((e) => e.scrollTop)) > 100)
    const finish = await ui.getByRole('button', { name: 'Switch finish' }).boundingBox()
    const y = finish.y + finish.height / 2
    assert.ok(y > area.y && y < area.y + area.height)
    await page.mouse.click(finish.x + finish.width / 2, y)
    await page.selectOption('#zoom', '0')
    await page.click('#linkTouches')
    await see('02   /   Ember')
    await color('warm')
    await page.click('#display')
    await page.check('#profile')
    await page.click('#closeDisplay')
    await page.waitForFunction(
      () =>
        /H\.264 · \d+ × \d+ · [1-9]\d* fps/.test(
          document.querySelector('#performanceReadout').textContent,
        ),
      null,
      { timeout: 12000 },
    )
    console.log('Last sample:', await page.innerText('#performanceReadout'))
    await page.click('#display')
    await page.uncheck('#profile')
    await page.click('#closeDisplay')
    await page.click('#inspect')
    const inspector = page.locator('#inspector')
    const comparison = inspector.locator('canvas')
    await comparison.waitFor({ timeout: 15000 })
    const preview = await comparison.boundingBox()
    await page.mouse.click(preview.x + preview.width * 0.25, preview.y + preview.height * 0.5)
    assert.ok(Math.abs(Number(await page.inputValue('#boundary')) - 25) <= 1)
    assert.match(await page.innerText('#pixel'), /Web #[A-F0-9]{6} · iOS #[A-F0-9]{6} · Δ \d+/)
    await inspector.getByRole('button', { name: 'Difference' }).click({ timeout: 15000 })
    const report = inspector.locator('output')
    assert.ok(Number.parseFloat(await report.innerText()) > 0)
    const full = await report.innerText()
    await page.check('#excludeBars')
    const inset = await report.innerText()
    const sampleCount = (s) => Number(s.match(/([\d,]+) pixels/)[1].replaceAll(',', ''))
    assert.ok(sampleCount(full) > sampleCount(inset))
    assert.match(inset, /mean RGB error/)
    await inspector.locator('#tolerance').fill('255')
    assert.equal(Number.parseFloat(await report.innerText()), 0)
    await inspector.locator('#tolerance').fill('32')
    const download = page.waitForEvent('download')
    await page.click('#saveInspection')
    const heatmap = await readFile(await (await download).path())
    assert.equal(heatmap.readUInt32BE(16), await ui.evaluate((el) => el.offsetWidth))
    const comparisonFile = page.waitForEvent('download')
    await page.click('#saveReport')
    const directory = await mkdtemp(join(tmpdir(), 'pocket-inspection-'))
    t.after(() => rm(directory, { recursive: true, force: true }))
    const path = join(directory, 'report.html')
    await (await comparisonFile).saveAs(path)
    const offline = await page
      .context()
      .browser()
      .newPage({ offline: true, viewport: { width: 390, height: 844 } })
    try {
      await offline.goto(pathToFileURL(path).href)
      await offline.locator('output[data-stats]').waitFor({ timeout: 5000 })
      assert.deepEqual(
        JSON.parse(await offline.getAttribute('output', 'data-stats')),
        JSON.parse(await report.getAttribute('data-stats')),
      )
      await offline.click('#all')
      assert.equal(await offline.innerText('#name'), await page.inputValue('#example'))
      await offline.fill('#threshold', '255')
      assert.equal(JSON.parse(await offline.getAttribute('output', 'data-stats')).changed, 0)
      await offline.click('#reset')
      await offline.uncheck('#exclude')
      assert.equal(
        JSON.parse(await offline.getAttribute('output', 'data-stats')).samples,
        sampleCount(full),
      )
    } finally {
      await offline.close()
    }
    await page.click('#closeInspection')
    await page.click('#display')
    await page.click('#record')
    await page.locator('#stopRecord').waitFor({ timeout: 10000 })
    assert.ok(await page.isDisabled('#rotate'))
    await page.waitForTimeout(700)
    const video = page.waitForEvent('download', { timeout: 15000 })
    await page.click('#stopRecord')
    const mp4 = await readFile(await (await video).path())
    assert.equal(mp4.toString('ascii', 4, 8), 'ftyp')
    assert.ok(mp4.includes('moov') && mp4.includes('avc1') && mp4.includes('mdat'))
    assert.ok(!mp4.includes('soun'))
    assert.ok(await page.isEnabled('#rotate'))
    await page.mouse.click(bounds.x + bounds.width * 0.2, bounds.y + bounds.height * 0.874)
    await color('cool')
    await see('02   /   Ember')
    await click('Switch finish')
    await see('01   /   Cobalt')
    await page.click('#rotate')
    await page.waitForFunction(
      () =>
        document.querySelector('#glass').offsetWidth >
        document.querySelector('#glass').offsetHeight,
    )
    const landscape = await simulator.boundingBox()
    assert.ok(landscape.width > landscape.height)
    await see('01   /   Cobalt')
    await page.click('#rotate')
    await page.click('#restart')
    await ready()
    await color('warm')
    await see('02   /   Ember')
    console.log('Restart:', await page.innerText('#metrics'))
    const code = await page.inputValue('#source')
    await page.fill('#source', code + '\n#if os(iOS)\nlet broken: Int = "not a number"\n#endif\n')
    await page.click('#run')
    await page.waitForSelector('#error:visible')
    assert.match(await page.innerText('#error'), /App.swift:/)
    await color('warm')
    await page.fill('#source', code)
    await page.click('#native')
    await ready()
    await color('warm')
    await page.selectOption('#device', 'iPad')
    await ready()
    assert.ok(await ui.evaluate((el) => el.offsetWidth >= 740))
    await color('warm')
    console.log('iPad:', await page.innerText('#metrics'))
    await page.click('#web')
    await ready()
    await see('Prism')
    await exportApp(t, page)

    // A Unicode value must reach the selected text field in the actual app.
    // Color is conditional in Swift, so a server acknowledgement alone cannot pass.
    await page.locator('#openFiles').setInputFiles('tests/fixtures/Unicode.swift')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
    await page.click('#native')
    await ready()
    const entry = page.locator('#screen.simulator canvas')
    await page.click('#display')
    await page.fill('#iosText', '小雨 🌿')
    await page.click('#insertText')
    await page.getByText('Tap an editable field on iOS first.').waitFor({ timeout: 16000 })
    await page.click('#closeDisplay')
    const keyboard = await entry.boundingBox()
    // The fixture uses a 72pt field above a solid swatch. Account for
    // different status bars and screen scale on iPhone and iPad.
    const fieldY = await ui.evaluate(
      (screen) =>
        (parseFloat(getComputedStyle(screen).getPropertyValue('--safe-top')) + 36) /
        screen.offsetHeight,
    )
    await page.mouse.click(keyboard.x + keyboard.width * 0.2, keyboard.y + keyboard.height * fieldY)
    await page.click('#display')
    await page.fill('#iosText', '小雨 🌿')
    await page.click('#insertText')
    await page.waitForFunction(
      () =>
        !document.querySelector('#displayMenu').open ||
        !!document.querySelector('#captureInfo').textContent,
      null,
      { timeout: 16000 },
    )
    assert.ok(
      !(await page.locator('#displayMenu').isVisible()),
      await page.textContent('#captureInfo'),
    )
    console.log('Unicode input', await page.inputValue('#device'), fieldY)
    await page.waitForFunction(
      () => {
        const c = document.querySelector('#screen.simulator canvas')
        const [r, g, b] = c.getContext('2d').getImageData(c.width * 0.4, c.height * 0.3, 1, 1).data
        return g > r + 75 && g > b + 60
      },
      null,
      { timeout: 16000 },
    )
    await page.addInitScript(() =>
      Object.defineProperty(window, 'VideoDecoder', { value: undefined, configurable: true }),
    )
    await page.reload()
    await see('750 ml')
    const picture = await attachPicture(page)
    await page.click('#native')
    await ready()
    await page.waitForFunction(
      () => {
        const canvas = document.querySelector('#screen.simulator canvas')
        if (canvas?.dataset.codec !== 'JPEG') return false
        const [r, g, b] = canvas
          .getContext('2d')
          .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data
        return Math.abs(r - 164) < 15 && Math.abs(g - 89) < 15 && Math.abs(b - 237) < 15
      },
      null,
      { timeout: 20000 },
    )
    console.log('JPEG:', await page.innerText('#metrics'))
    await exportApp(t, page, picture)
  },
)
