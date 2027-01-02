// Record a short GIF of every example for the README. Each example is
// exported to an offline page, opened with the network off and operated
// through its own controls. The ring marks where the pointer pressed.
// Usage: node scripts/gifs.mjs [Name ...]   Needs Chrome and FFmpeg.
import { chromium } from 'playwright-core'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'

const tap = (name, role = 'button') => ['tap', role, name]
const type = (name, text) => ['type', name, text]
const wait = (ms) => ['wait', ms]
// [source under examples/, steps, palette when the default shows bands, frames per second]
const examples = {
  Slope: ['Slope', [['steer', -1, 380, 1, 380], ['flip'], wait(1000), ['steer', 1, 420, 0, 450]], 'max_colors=224:stats_mode=full', 20],
  Bloom: ['Bloom.swift', [wait(900), tap('Flip colors'), wait(1200), tap('Flip colors'), wait(900)]],
  Prism: ['Prism', [wait(1200), tap('Switch finish'), wait(1800)]],
  Orbit: ['Orbit.swift', [wait(600), ['drag', 0.5, 0.42, 0.3, 0.34], wait(700), tap('Orbit paths', 'switch'), wait(900)]],
  Relay: ['Relay.swift', [tap('Pause'), tap('Linear'), tap('Send across'), wait(1200), tap('Spring'), tap('Send across'), wait(1400)]],
  Closet: ['Closet', [wait(500), tap('换个配色'), wait(700), tap('周末', 'radio'), wait(800), tap('通勤', 'radio'), wait(1000)]],
  Daybook: ['Daybook.swift', [wait(500), tap('Walk along the coast'), wait(1500)]],
  Queue: ['Queue.swift', [type('New book', 'Dune'), tap('Add'), wait(500), tap('Invisible Cities', 'switch'), wait(500), tap('Reverse'), wait(1000)]],
  Swatches: ['Swatches.swift', [wait(400), tap('03 Blue hour'), wait(600), tap('05 Meadow'), wait(600), tap('Saved', 'tab'), wait(1200)]],
  Tide: ['Tide.swift', [wait(400), tap('+ Add 250 ml'), wait(500), tap('+ Add 250 ml'), wait(500), tap('+ Add 250 ml'), wait(1000)]],
  Kit: ['Kit.swift', [wait(400), tap('House keys', 'switch'), wait(500), tap('Wallet', 'switch'), wait(500), tap('Phone', 'switch'), wait(1100)]],
  FieldNotes: ['FieldNotes', [wait(500), type('What did you notice?', 'Heron by the reeds'), wait(1300)]],
  Habits: ['Agent/Habits', [wait(400), tap('喝够八杯水打卡'), wait(600), tap('阅读 20 分钟打卡'), wait(600), tap('日历', 'tab'), wait(1100), tap('统计', 'tab'), wait(1100)]],
  Recipes: ['Agent/Recipes', [wait(400), tap('甜品'), wait(800), tap('全部'), wait(500), tap(/^番茄炒蛋/), wait(1600)]],
  Workouts: ['Agent/Workouts', [wait(900), tap('添加训练'), wait(1700)]],
  Trips: ['Agent/Trips', [wait(500), tap(/^京都慢行/), wait(1800)]],
  Reading: ['Agent/Reading', [wait(500), tap('摘录', 'tab'), wait(1000), tap('书架', 'tab'), wait(400), tap(/^人间词话/), wait(1500)]],
  Water: ['Agent/Water', [wait(400), tap('加 250 毫升'), wait(700), tap('加 500 毫升'), wait(900), tap('记录', 'tab'), wait(1200)]],
  Todo: ['Agent/Todo', [type('添加待办…', '买牛奶'), tap('添加'), wait(500), type('添加待办…', '寄快递'), tap('添加'), wait(1200)]],
  Pomodoro: ['Agent/Pomodoro', [wait(400), tap('开始'), wait(2200), tap('休息'), wait(1000)]],
}

const names = process.argv.slice(2)
for (const name of names) assert(examples[name], 'Unknown example ' + name)
const work = await mkdtemp(join(tmpdir(), 'pocket-gifs-'))
await mkdir('docs/examples', { recursive: true })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  for (const [name, [source, steps, palette = 'max_colors=96:stats_mode=diff', fps = 10]] of Object.entries(examples)) {
    if (names.length && !names.includes(name)) continue
    const html = join(work, name + '.html')
    await promisify(execFile)(process.execPath, ['offline.js', 'examples/' + source, html])
    const page = await browser.newPage({ viewport: { width: 520, height: 1000 }, offline: true })
    page.setDefaultTimeout(8000)
    const failures = []
    page.on('pageerror', (e) => failures.push(e.message))
    await page.goto(pathToFileURL(html).href)
    const app = page.locator('#screen')
    await app.locator('[data-view]').first().waitFor({ timeout: 30000 })
    await page.waitForTimeout(1200)
    const clip = await page.locator('#shell').boundingBox()
    await page.evaluate(() => {
      const ring = document.createElement('div')
      ring.id = 'pointer'
      ring.style.cssText =
        'position:fixed;width:36px;height:36px;margin:-18px;border-radius:50%;pointer-events:none;' +
        'z-index:99999;background:rgba(40,120,255,.3);border:2px solid rgba(40,120,255,.9);opacity:0;transition:opacity .25s'
      document.body.append(ring)
    })
    const point = async (x, y) => {
      await page.evaluate(([x, y]) => {
        const ring = document.getElementById('pointer')
        ring.style.left = x + 'px'
        ring.style.top = y + 'px'
        ring.style.opacity = 1
        clearTimeout(ring.timer)
        ring.timer = setTimeout(() => (ring.style.opacity = 0), 450)
      }, [x, y])
    }
    const press = async (target) => {
      await target.scrollIntoViewIfNeeded()
      const box = await target.boundingBox()
      await point(box.x + box.width / 2, box.y + box.height / 2)
      await page.waitForTimeout(200)
      await target.click()
    }
    // Chrome sends each new picture of the page with its time.
    const frames = []
    const session = await page.context().newCDPSession(page)
    session.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      frames.push([metadata.timestamp, Buffer.from(data, 'base64')])
      session.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    await session.send('Page.startScreencast', { format: 'jpeg', quality: 96 })
    const began = Date.now() / 1000
    for (const [kind, a, b, c, d] of steps) {
      if (kind === 'wait') await page.waitForTimeout(a)
      else if (kind === 'tap')
        await press(app.getByRole(a, { name: b, exact: typeof b === 'string' }).or(app.getByText(b, { exact: true })).filter({ visible: true }).first())
      else if (kind === 'type') {
        const field = app.getByRole('textbox', { name: a }).or(app.getByPlaceholder(a)).first()
        await press(field)
        await field.pressSequentially(b, { delay: 70 })
      } else if (kind === 'drag') {
        const x = (v) => clip.x + clip.width * v
        const y = (v) => clip.y + clip.height * v
        await point(x(a), y(b))
        await page.mouse.move(x(a), y(b))
        await page.mouse.down()
        await page.mouse.move(x(c), y(d), { steps: 12 })
        await page.mouse.up()
      } else if (kind === 'steer') {
        // Hold the control to one side, then to the other.
        const box = await app.getByLabel('Steer').boundingBox()
        const move = async (side) => {
          const at = [box.x + box.width * (0.5 + side * 0.3), box.y + box.height / 2]
          await point(...at)
          await page.mouse.move(...at)
        }
        await move(0)
        await page.mouse.down()
        await move(a)
        await page.waitForTimeout(b)
        await move(c)
        await page.waitForTimeout(d)
        await page.mouse.up()
      } else if (kind === 'flip') {
        // The Flip button only scores in the air, when it is yellow.
        const flip = app.getByRole('button', { name: 'Flip' })
        const box = await flip.boundingBox()
        const ready = () => flip.evaluate((el) => [el, ...el.querySelectorAll('*')].some((part) => /^rgb\(2\d\d, (1[89]|2\d)\d, \d{1,2}\)$/.test(getComputedStyle(part).backgroundColor)))
        for (let i = 0; i < 100 && !(await ready()); i++) await page.waitForTimeout(40)
        await page.waitForTimeout(250)
        await point(box.x + box.width / 2, box.y + box.height / 2)
        await flip.click()
        await app.getByText('BACKFLIP').waitFor()
        assert(await app.getByText('BACKFLIP').count(), 'No backflip')
      }
    }
    await session.send('Page.stopScreencast')
    const ended = Date.now() / 1000
    assert.deepEqual(failures, [], name)
    await page.close()
    const folder = join(work, name)
    await mkdir(folder)
    await Promise.all(frames.map(([, data], i) => writeFile(join(folder, i + '.jpg'), data)))
    // Show each picture until the next one came.
    await writeFile(join(folder, 'list.txt'), frames.map(([time], i) =>
      `file '${i}.jpg'\nduration ${Math.max(0, (frames[i + 1]?.[0] ?? ended) - (i ? time : Math.min(time, began)))}\n`).join(''))
    const output = 'docs/examples/' + name + '.gif'
    const ffmpeg = spawn(
      process.env.FFMPEG || 'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-i', join(folder, 'list.txt'),
        '-vf', `crop=${clip.width}:${clip.height}:${clip.x}:${clip.y},fps=${fps},scale=260:-1:flags=lanczos,split[a][b];[a]palettegen=${palette}[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
        output],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    )
    const [code] = await once(ffmpeg, 'close')
    assert.equal(code, 0, 'FFmpeg')
    console.log(output, frames.length + ' frames', Math.round((await stat(output)).size / 1024) + ' KB')
  }
} finally {
  await browser.close()
  await rm(work, { recursive: true, force: true })
}
