// Package only reviewable public material. Never walk dist/, which can also
// contain exports of someone's own Swift projects and simulator recordings.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { unzipSync, zipSync } from 'fflate'
import { designs } from './designs.mjs'

const root = 'PocketSwift-Launch/'
const output = 'dist/PocketSwift-Launch.zip'
const archive = {}
const digest = (data) => createHash('sha256').update(data).digest('hex')
const checks = []
function include(path, data) {
  archive[root + path] = data
  checks.push(digest(data) + '  ' + path)
}
async function file(path) {
  const bytes = await readFile(path)
  assert.ok(bytes.length, path)
  include(path, bytes)
  return bytes
}
const play = await file('docs/Bloom-Play.zip')
const checksum = await file('docs/Bloom-Play.sha256')
assert.equal(checksum.toString(), digest(play) + '  Bloom-Play.zip\n')
const source = await file('examples/Bloom.swift')
const xcode = unzipSync(await file('dist/play/index.zip'))
assert.ok(source.equals(xcode['Pocket/Bloom.swift']))
const hero = await file('docs/bloom-card.png')
const site = unzipSync(await file('dist/PocketSwift-Site.zip'))
assert.deepEqual(Object.keys(site).sort(), ['cover.png', 'index.html'])
assert.ok(hero.equals(site['cover.png']))
// Keep the portable copy usable without a hosted repository link even
// when the separate site was configured with --repo.
const local = Buffer.from(unzipSync(play)['index.html'])
include('dist/play/index.html', local)
for (const page of [site['index.html'], local]) {
  const data = Buffer.from(page)
    .toString()
    .match(/<script [^>]*id="play-input"[^>]*>([^<]*)<\/script>/)
  assert.ok(data)
  const project = JSON.parse(data[1])
  assert.ok(project.bloom && !project.editor)
  assert.deepEqual(project.files, [{ name: 'Bloom.swift', source: source.toString() }])
}
const example = unzipSync(await file('docs/iOS-Compare.zip'))
assert.equal(JSON.parse(Buffer.from(example['results.json']).toString()).length, 12)
for (const path of [
  'LICENSE',
  'docs/launch.md',
  'docs/compare.png',
  'docs/inspect.png',
  'docs/closet.png',
  'docs/bloom.webp',
  'dist/launch/Bloom.png',
])
  await file(path)
for (const [name, width, height] of [
  ['Bloom', 1920, 1080],
  ['Bloom-vertical', 1080, 1920],
]) {
  const path = 'dist/launch/' + name + '.mp4'
  const { stdout } = await promisify(execFile)(process.env.FFPROBE || 'ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_name,width,height,duration',
    '-of',
    'json',
    path,
  ])
  const { streams } = JSON.parse(stdout)
  assert.equal(streams.length, 1)
  const v = streams[0]
  assert.ok(
    v.duration > 10 &&
      v.duration < 60 &&
      v.width === width &&
      v.height === height &&
      v.codec_name === 'h264',
    path,
  )
  await file(path)
}
const { instance } = await WebAssembly.instantiate(await readFile('dist/host.wasm'))
const host = instance.exports
const start = host.artwork_buffer()
for (const [design, code] of designs) {
  for (const [kind, w, h] of [
    ['card', 1200, 630],
    ['wallpaper', 2160, 3840],
  ]) {
    const path = 'dist/launch/' + kind + '-' + design + '.png'
    const image = await file(path)
    assert.equal(image.readUInt32BE(16), w, path)
    assert.equal(image.readUInt32BE(20), h, path)
    const prefix = Buffer.from(host.memory.buffer, start, 128)
    image.copy(prefix, 0, 0, 128)
    assert.equal(prefix.toString('utf8', 0, host.artwork_read(128)), code, path)
    if (design === 'solar' && kind === 'card') assert.ok(hero.equals(image))
  }
}
const blocks = {
  CARDS: designs
    .map(
      ([design, code]) =>
        `<button type="button" data-code="${code}" data-design="${design}"><img alt="${design}" src="dist/launch/card-${design}.png" width="1200" height="630"></button>`,
    )
    .join('\n'),
  STYLE: await readFile('web/launch.css', 'utf8'),
  SCRIPT: await readFile('web/launch.js', 'utf8'),
}
const hub = (await readFile('web/launch.html', 'utf8')).replace(
  /@@([A-Z]+)@@/g,
  (_, key) => blocks[key],
)
include('index.html', Buffer.from(hub))
await writeFile('dist/Launch.html', hub.replace('<head>', '<head><base href="../">'))
include(
  'START-HERE.txt',
  Buffer.from(`PocketSwift

Extract the entire kit and open index.html. Pick a flower and choose Try it. Drop a card or wallpaper from dist/launch onto the playground to restore its design. The same code works in Open artwork.

完整解压后打开 index.html。选一张卡片，点「立即试玩」。也可以把 dist/launch 下的分享卡片或壁纸原图拖回试玩页，或在“导入花型”里输入下方任一短码。

${designs.map(([name, code]) => name.padEnd(10) + code).join('\n')}

Post copy · 中英文文案      docs/launch.md
Desktop clip · 英文横屏   dist/launch/Bloom.mp4
Vertical clip · 中文竖屏  dist/launch/Bloom-vertical.mp4
Swift · 示例源文件        examples/Bloom.swift
Xcode · 示例工程          dist/play/index.zip
iOS · 12 组离线对照       docs/iOS-Compare.zip
Web · 静态网站            dist/PocketSwift-Site.zip

Only the two files inside the site ZIP are for static hosting. The optional example gallery is distributed separately.
公开部署只需静态网站包里的两个文件。示例集另行分发。
`),
)
archive[root + 'SHA256SUMS'] = Buffer.from(checks.join('\n') + '\n')
const packed = zipSync(archive, { level: 0, mtime: new Date(2026, 0, 1) })
const actual = unzipSync(packed)
assert.deepEqual(Object.keys(actual).sort(), Object.keys(archive).sort())
for (const [name, bytes] of Object.entries(actual))
  assert.equal(digest(bytes), digest(archive[name]), name)
await writeFile(output, packed)
await writeFile(output + '.sha256', digest(packed) + '  PocketSwift-Launch.zip\n')
console.log(output, checks.length, 'verified files plus SHA256SUMS,', packed.length, 'bytes')
