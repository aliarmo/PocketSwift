// Record the actual file with the browser offline. Add a visible cursor to
// the recording only. Every transition is an interaction with the player.
import { chromium } from 'playwright-core'
import { mkdir, readFile, copyFile } from 'node:fs/promises'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { designs } from './designs.mjs'

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const url = pathToFileURL('dist/play/index.html').href
const output = 'dist/launch/'
const fps = 24
const ffmpeg = (args, input = false) => {
  const command = spawn(
    process.env.FFMPEG || 'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-y', ...args],
    { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'inherit'] },
  )
  const finished = once(command, 'close').then(([code]) => assert.equal(code, 0, 'FFmpeg'))
  return { writer: command.stdin, finished }
}
async function open(viewport, deviceScaleFactor = 1, locale = 'en-US') {
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor,
    locale,
    offline: true,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10000)
  const failures = []
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) failures.push(r.url())
  })
  await page.goto(url)
  const app = page.locator('#screen')
  await app.getByRole('button', { name: 'Pause' }).click()
  await app.getByRole('button', { name: 'Play', exact: true }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(
    () => document.querySelector('[data-view=canvas]')?.drawing?.length > 100,
  )
  assert.deepEqual(failures, [])
  return page
}
async function stills() {
  const page = await open({ width: 1440, height: 945 })
  await page.mouse.move(5, 5)
  await page.screenshot({ path: output + 'Bloom.png' })
  for (const [index, [slug, code]] of designs.entries()) {
    await page.click('#remix')
    await page.fill('#artworkCode', code)
    await page.press('#artworkCode', 'Enter')
    await page.locator('#sheet').waitFor({ state: 'hidden' })
    await page
      .locator('#screen')
      .getByText('STUDY / 0' + (index + 1), { exact: true })
      .waitFor()
    await page.click('#share')
    assert.equal(await page.locator('.remix-code strong').innerText(), code)
    const event = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Save share card' }).click()
    const path = output + 'card-' + slug + '.png'
    await (await event).saveAs(path)
    const png = await readFile(path)
    assert.equal(png.readUInt32BE(16), 1200)
    assert.equal(png.readUInt32BE(20), 630)
    if (!index) await copyFile(path, 'docs/bloom-card.png')
    await page.click('#closeSheet')
    const wallpaper = page.waitForEvent('download')
    await page.click('#card')
    await (await wallpaper).saveAs(output + 'wallpaper-' + slug + '.png')
  }
  await page.close()
  console.log('Captured cards and wallpapers.')
}
async function record(mobile) {
  const viewport = mobile ? { width: 432, height: 768 } : { width: 1536, height: 864 }
  const page = await open(viewport, mobile ? 2.5 : 1.25, mobile ? 'zh-CN' : 'en-US')
  const path = output + (mobile ? 'Bloom-vertical' : 'Bloom') + '.mp4'
  const { writer, finished } = ffmpeg(
    [
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-vcodec',
      'png',
      '-i',
      'pipe:0',
      '-an',
      '-c:v',
      'libx264',
      '-threads',
      '3',
      '-crf',
      '16',
      '-preset',
      'fast',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      path,
    ],
    true,
  )
  let frames = 0,
    x = 0,
    y = 0,
    press = false,
    visible = false
  async function frame(count = 1) {
    await page.evaluate(
      ({ x, y, press, visible, mobile }) => {
        let el = document.getElementById('demo-pointer')
        if (!el) {
          el = document.createElement('div')
          el.id = 'demo-pointer'
          el.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647'
          el.setAttribute('aria-hidden', 'true')
          const ring =
            '<circle cx="24" cy="24" r="15" fill="#ef643944" stroke="white" stroke-width="2"/>'
          const cursor =
            '<path d="M24 24V47L30 41L34 50L39 48L35 39H44Z" stroke="white" stroke-width="2.2" stroke-linejoin="round" fill="#181719"/>'
          el.innerHTML =
            '<svg width="56" height="56" style="filter:drop-shadow(0 1px 2px #0006)"><g>' +
            ring +
            '</g>' +
            (mobile ? '' : cursor) +
            '</svg>'
        }
        const target = document.querySelector('dialog[open]') || document.body
        if (el.parentElement !== target) target.append(el)
        el.style.left = x - 24 + 'px'
        el.style.top = y - 24 + 'px'
        el.hidden = !visible || (mobile && !press)
        el.querySelector('g').style.opacity = press ? '1' : '0'
      },
      { x, y, press, visible, mobile },
    )
    const buffer = await page.screenshot({ type: 'png' })
    for (let i = 0; i < count; i++) {
      if (!writer.write(buffer)) await once(writer, 'drain')
      frames++
    }
  }
  async function move(toX, toY, n) {
    const left = x,
      top = y
    for (let i = 1; i <= n; i++) {
      const t = (1 - Math.cos((Math.PI * i) / n)) / 2
      x = left + (toX - left) * t
      y = top + (toY - top) * t
      await page.mouse.move(x, y)
      await frame()
    }
  }
  async function tap(locator, n = 10) {
    const b = await locator.boundingBox()
    assert.ok(b)
    await move(b.x + b.width / 2, b.y + b.height / 2, n)
    press = true
    await page.mouse.down()
    await frame(3)
    press = false
    await page.mouse.up()
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    )
    await frame(10)
  }
  async function slide(i, fraction, n) {
    const slider = page.locator('#tuning [type=range]').nth(i)
    const b = await slider.boundingBox()
    const pos = (v) => b.x + 9.5 + v * (b.width - 19)
    const initial = await slider.evaluate((e) => e.valueAsNumber / Number(e.max))
    await move(pos(initial), b.y + b.height / 2, 12)
    press = true
    await page.mouse.down()
    await frame(3)
    await move(pos(fraction), y, n)
    await page.mouse.up()
    press = false
    await frame(9)
  }
  try {
    await page.mouse.move(1, 1)
    await frame(18)
    x = viewport.width * 0.44
    y = viewport.height * 0.54
    visible = true
    await slide(0, 9 / 12, 22)
    await page.locator('#screen').getByText('12 petals · 62 layers').waitFor()
    await tap(page.getByRole('button', { name: 'Tidal', exact: true }))
    await slide(1, 28 / 150, 24)
    await tap(page.getByRole('button', { name: 'Orchid', exact: true }))
    await page.locator('#screen').getByText('Wild orchid').waitFor()
    await tap(page.locator('#tuning .tune-label').first())
    assert.equal(await page.textContent('#sheet .find'), '12')
    await frame(22)
    await tap(page.locator('#closeSheet'))
    await tap(page.locator('#share'))
    await page.locator('#sheet canvas').waitFor()
    const code = await page.textContent('.remix-code strong')
    const saved = page.waitForEvent('download')
    await tap(page.locator('.image-actions button').first())
    const card = await readFile(await (await saved).path())
    assert.ok(card.subarray(0, 128).includes(code))
    await frame(22)
    await tap(page.locator('#closeSheet'))
    await tap(page.locator('#reset'))
    await page.locator('#screen').getByText('Solar flare').waitFor()
    if (mobile) {
      await tap(page.locator('#remix'))
      await tap(page.locator('#artworkCode'))
      for (const letter of code) {
        await page.keyboard.type(letter)
        await frame(2)
      }
      await tap(page.locator('#sheet.remix #sheetBody div button'))
    } else {
      // Use the exact downloaded file. Visualize the OS drag thumbnail
      // next to the cursor because page screenshots omit drag images.
      await move(viewport.width + 6, viewport.height * 0.65, 10)
      const transfer = await page.evaluateHandle(async (base64) => {
        const dt = new DataTransfer()
        const file = new File([Uint8Array.fromBase64(base64)], 'Bloom-card.png', {
          type: 'image/png',
        })
        dt.items.add(file)
        const thumb = new Image()
        thumb.src = URL.createObjectURL(file)
        thumb.style.cssText =
          'position:absolute;top:-56px;right:22px;width:174px;border:2px solid white;border-radius:10px;box-shadow:0 8px 22px #15131c36;transform:rotate(-7deg)'
        await thumb.decode()
        document.querySelector('#demo-pointer').append(thumb)
        return dt
      }, card.toString('base64'))
      const target = page.locator('#stage')
      await target.dispatchEvent('dragover', { dataTransfer: transfer })
      await move(viewport.width * 0.71, viewport.height * 0.52, 21)
      await frame(6)
      await page.evaluate(() => {
        const thumb = document.querySelector('#demo-pointer img')
        URL.revokeObjectURL(thumb.src)
        thumb.remove()
      })
      await target.dispatchEvent('drop', { dataTransfer: transfer })
      await transfer.dispose()
    }
    await page.locator('#screen').getByText('Wild orchid').waitFor()
    await page.locator('#screen').getByText('12 petals · 62 layers').waitFor()
    await frame(24)
    await tap(page.locator('#reset'))
    await page.locator('#screen').getByText('Solar flare').waitFor()
    visible = false
    await page.mouse.move(1, 1)
    await frame(10)
  } finally {
    writer.end()
    await finished
    await page.close()
  }
  console.log(path, frames, 'frames', (frames / fps).toFixed(1) + 's')
}
try {
  await mkdir(output, { recursive: true })
  await stills()
  if (!process.argv.includes('--stills')) {
    await record(false)
    await record(true)
    await ffmpeg([
      '-i',
      output + 'Bloom.mp4',
      '-vf',
      'fps=12,scale=960:-2:flags=lanczos',
      '-c:v',
      'libwebp_anim',
      '-quality',
      '81',
      '-compression_level',
      '5',
      '-loop',
      '0',
      '-an',
      'docs/bloom.webp',
    ]).finished
    console.log('docs/bloom.webp')
  }
} finally {
  await browser.close()
}
