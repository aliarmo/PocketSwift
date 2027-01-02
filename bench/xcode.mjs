// Time the same three apps in PocketSwift and in Xcode: the first build, then
// an update that changes one title. Needs Xcode with an iOS Simulator runtime,
// and Chrome.
// Both sides stop when the title is drawn on screen. In Chrome that is the
// animation frame after the text appears. In the Simulator it is the first
// captured frame whose title area matches the settled app. Starting the
// PocketSwift server and booting the Simulator are not counted. Opening the
// page counts towards the first PocketSwift build.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { availableParallelism, loadavg, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright-core'

const require = createRequire(import.meta.url)
const { SimCapture } = require(
  join(dirname(require.resolve('serve-sim/middleware')), 'native/serve-sim-native.node'))
const exec = promisify(execFile)
const run = (file, args, cwd) => exec(file, args, { cwd, maxBuffer: 64 * 1024 * 1024 })
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const rounds = 3
// Each title appears once in the main file and is on the first screen.
const examples = [
  { name: 'Tide', path: 'examples/Tide.swift', file: 'Tide.swift', title: 'Tide' },
  { name: 'Daybook', path: 'examples/Daybook.swift', file: 'Daybook.swift', title: 'Daybook' },
  { name: 'Closet', path: 'examples/Closet', file: 'App.swift', title: '搭配手记' },
]
const warm = { name: 'Orbit', path: 'examples/Orbit.swift' }
const median = (xs) => [...xs].sort((a, b) => a - b)[(rounds - 1) / 2]
const timed = async (work) => {
  const start = performance.now()
  await work()
  return performance.now() - start
}
const edited = (source, title, text) => {
  assert.equal(source.split(`Text("${title}")`).length, 2, title + ' must appear once')
  return source.replace(`Text("${title}")`, `Text("${text}")`)
}
async function idle() {
  const limit = availableParallelism() / 2
  for (let i = 0; loadavg()[0] > limit; i++) {
    assert.ok(i < 120, 'The computer is too busy to measure: load ' + loadavg()[0].toFixed(1))
    await sleep(5000)
  }
}

const dir = await mkdtemp(join(tmpdir(), 'pocket-xcode-'))
const times = Object.fromEntries(examples.map(({ name }) =>
  [name, { pocketFirst: [], xcodeFirst: [], pocketUpdate: [], xcodeUpdate: [] }]))
let server, browser, device, capture
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  await idle()
  for (let round = 0; round < rounds; round++) {
    // Programs are cached in the server's memory. A new server has none.
    const port = 38000 + (process.pid % 14000) + round
    const origin = 'http://127.0.0.1:' + port
    server = spawn(process.execPath, ['server.js'], {
      env: { ...process.env, PORT: String(port), ORIGIN: origin },
      stdio: ['ignore', 'ignore', 'inherit'],
    })
    for (let i = 0; !(await fetch(origin).then((r) => r.ok, () => false)); i++) {
      assert.ok(i < 100, 'The server did not start')
      await sleep(100)
    }
    for (const { name, title } of [warm, ...examples]) {
      const page = await browser.newPage()
      page.setDefaultTimeout(90000)
      const see = async (text) => {
        await page.waitForFunction(
          (text) => document.querySelector('#screen')?.textContent.includes(text), text)
        await page.evaluate(() => new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done))))
      }
      const first = await timed(async () => {
        await page.goto(origin + '/?example=' + name)
        await (title ? see(title) : page.waitForSelector('#status.live'))
      })
      if (title) {
        await page.waitForSelector('#status.live')
        times[name].pocketFirst.push(first)
        await page.fill('#source', edited(await page.inputValue('#source'), title, 'Updated'))
        times[name].pocketUpdate.push(await timed(async () => {
          await page.click('#run')
          await see('Updated')
        }))
      }
      await page.close()
    }
    server.kill()
    await once(server, 'exit')
  }
  // The Simulator starts only now, so it cannot slow the runs above. Keep one
  // for this benchmark: a new device is busy for minutes after its first boot.
  const saved = '.tools/bench-xcode-device'
  const { devices, runtimes } = JSON.parse((await run('xcrun', ['simctl', 'list', '-j'])).stdout)
  const id = await readFile(saved, 'utf8').catch(() => '')
  const known = Object.values(devices).flat().find((d) => d.udid === id && d.isAvailable)
  if (!known) {
    const runtime = runtimes.filter((r) => r.isAvailable && r.platform === 'iOS').at(-1)
    assert.ok(runtime, 'Install an iOS Simulator runtime')
    const phone = runtime.supportedDeviceTypes.find((d) => d.productFamily === 'iPhone')
    device = (await run('xcrun', ['simctl', 'create', 'PocketSwift · Benchmark',
      phone.identifier, runtime.identifier])).stdout.trim()
    await writeFile(saved, device)
  } else device = id
  if (known?.state !== 'Booted') await run('xcrun', ['simctl', 'boot', device])
  await run('xcrun', ['simctl', 'bootstatus', device])

  const project = ({ name }) => join(dir, name, 'Pocket')
  capture = new SimCapture(device, null)
  await capture.start()
  const decoder = await browser.newPage()
  // Return the first frame that shows the same title as the last one.
  // Every title is at the top left. Compare it with a blank area for scale.
  const firstMatch = (frames) => decoder.evaluate(async (frames) => {
    const read = async (data) => {
      const image = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + data)).blob())
      const canvas = new OffscreenCanvas(160, 60)
      const context = canvas.getContext('2d')
      context.drawImage(image, image.width * 0.04, image.height * 0.1,
        image.width * 0.38, image.height * 0.065, 0, 0, 160, 60)
      return context.getImageData(0, 0, 160, 60).data
    }
    const settled = await read(frames.at(-1))
    const distance = (pixel) => settled.reduce((sum, value, i) => sum + Math.abs(value - pixel(i)), 0)
    const blank = distance(() => 255)
    for (let i = 0; i < frames.length; i++) {
      const frame = await read(frames[i])
      if (distance((n) => frame[n]) < blank * 0.2) return i
    }
  }, frames)
  async function launch(example) {
    const start = performance.now()
    await run('xcodebuild', [
      '-project', 'Pocket.xcodeproj', '-scheme', 'Pocket', '-configuration', 'Debug',
      '-destination', 'id=' + device, '-derivedDataPath', 'Build',
      // Share SDK modules between projects, as Xcode does by default.
      'MODULE_CACHE_DIR=' + join(dir, 'Modules'),
      'CODE_SIGNING_ALLOWED=NO', 'ARCHS=arm64', 'build',
    ], project(example))
    await run('xcrun', ['simctl', 'install', device,
      'Build/Build/Products/Debug-iphonesimulator/Pocket.app'], project(example))
    const frames = []
    let changes = -1
    const stop = await capture.subscribe(0, async (data) => {
      const count = capture.contentChangeCount?.()
      if (count !== undefined && count === changes) return
      changes = count
      frames.push({ at: performance.now() - start, data: Buffer.from(data).toString('base64') })
    })
    await run('xcrun', ['simctl', 'launch', '--terminate-running-process', device, 'org.example.pocket'])
    const launched = performance.now() - start
    await sleep(3000)
    await stop()
    const index = await firstMatch(frames.map((frame) => frame.data))
    if (process.env.FRAMES && example.title) {
      await mkdir(process.env.FRAMES, { recursive: true })
      for (const [name, i] of [['before', index - 1], ['match', index], ['last', frames.length - 1]])
        if (frames[i]) await writeFile(join(process.env.FRAMES, `${example.name}-${name}.jpg`), Buffer.from(frames[i].data, 'base64'))
      console.log(example.name, 'launch returned', Math.round(launched), 'title', Math.round(frames[index].at), 'frame', index, 'of', frames.length)
    }
    return frames[index].at
  }
  await Promise.all([warm, ...examples].map(async ({ name, path }) => {
    await run(process.execPath, ['offline.js', path, join(dir, name + '.html'), '--xcode'])
    for (const [file, data] of Object.entries(unzipSync(await readFile(join(dir, name + '.zip'))))) {
      if (file.endsWith('/')) continue
      await mkdir(dirname(join(dir, name, file)), { recursive: true })
      await writeFile(join(dir, name, file), data)
    }
  }))
  await launch(warm)
  await idle()
  await mkdir('dist/xcode', { recursive: true })
  for (const example of examples) {
    const main = join(project(example), example.file)
    const source = await readFile(main, 'utf8')
    const { xcodeFirst, xcodeUpdate } = times[example.name]
    for (let round = 0; round < rounds; round++) {
      await rm(join(project(example), 'Build'), { recursive: true, force: true })
      await writeFile(main, source)
      xcodeFirst.push(await launch(example))
      await writeFile(main, edited(source, example.title, 'Updated'))
      xcodeUpdate.push(await launch(example))
    }
    // Keep proof that the updated app is running in the Simulator.
    await run('xcrun', ['simctl', 'io', device, 'screenshot', `dist/xcode/${example.name}.png`])
    const row = { example: example.name, load: loadavg()[0].toFixed(1) }
    for (const [key, xs] of Object.entries(times[example.name]))
      row[key] = (median(xs) / 1000).toFixed(2) + ' s (' + xs.map((ms) => (ms / 1000).toFixed(2)).join(', ') + ')'
    console.log(JSON.stringify(row))
  }
} finally {
  await browser?.close()
  server?.kill()
  await capture?.stop()
  if (device) await run('xcrun', ['simctl', 'shutdown', device]).catch(() => {})
  await rm(dir, { recursive: true, force: true })
}
// The capture add-on keeps the process alive after it stops.
process.exit()
