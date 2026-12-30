// Verify the release locally without executing any HTML from an archive.
// Each pass spawns a new process, including a new Swift compilation cache.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { unzipSync } from 'fflate'

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const paths = [
  'play/index.html',
  'play/index-Offline.zip',
  'play/index.zip',
  'PocketSwift-Play.zip',
  'site/index.html',
  'site/cover.png',
  'PocketSwift-Site.zip',
]
async function build() {
  await promisify(execFile)(process.execPath, ['scripts/showcase.mjs'])
  const records = []
  for (const name of paths) records.push(hash(await readFile('dist/' + name)) + '  ' + name)
  assert.equal(await readFile('dist/SHA256SUMS', 'utf8'), records.join('\n') + '\n')
  return records
}
const first = await build()
assert.deepEqual(
  await build(),
  first,
  'Two independent builds differ. Check the active toolchains.',
)
async function unpack(path, names) {
  const files = unzipSync(await readFile(path))
  assert.deepEqual(
    Object.keys(files).sort(),
    names.slice().sort(),
    path + ' includes unexpected entries',
  )
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v)]))
}
const reference = await readFile('docs/Bloom-Play.zip')
assert.equal(
  await readFile('docs/Bloom-Play.sha256', 'utf8'),
  hash(reference) + '  Bloom-Play.zip\n',
)
const zip = await readFile('dist/PocketSwift-Play.zip')
assert.equal(hash(zip), hash(await readFile('dist/play/index-Offline.zip')))
const demo = await unpack('docs/Bloom-Play.zip', ['index.html', 'licenses.txt'])
const web = await unpack('dist/PocketSwift-Site.zip', ['index.html', 'cover.png'])
const ios = await unpack('dist/play/index.zip', [
  'Pocket/Pocket.xcodeproj/project.pbxproj',
  'Pocket/Bloom.swift',
])
const source = await readFile('examples/Bloom.swift', 'utf8')
assert.equal(ios['Pocket/Bloom.swift'].toString(), source)
assert.equal(hash(web['cover.png']), hash(await readFile('docs/bloom-card.png')))
assert.equal(hash(web['index.html']), hash(await readFile('dist/site/index.html')))
const html = demo['index.html'].toString()
function script(id) {
  const match = html.match(new RegExp('<script [^>]*id="' + id + '"[^>]*>([^<]*)</script>'))
  assert.ok(match, 'Missing ' + id)
  return match[1]
}
const project = JSON.parse(script('play-input'))
assert.deepEqual(project.files, [{ name: 'Bloom.swift', source }])
assert.ok(project.bloom && !project.editor && !project.repo)
assert.equal(demo['licenses.txt'].toString(), project.licenses)
assert.equal(script('play-state'), 'null')
const binary = gunzipSync(Buffer.from(script('pocket-program'), 'base64'))
assert.ok(WebAssembly.validate(binary))
assert.ok(WebAssembly.Module.exports(new WebAssembly.Module(binary)).some((e) => e.name === 'tune'))
for (const item of [
  binary,
  Buffer.from(script('pocket-worker'), 'base64'),
  demo['index.html'],
  web['index.html'],
]) {
  for (const marker of [
    '/Users/',
    '/private/var/folders/',
    process.cwd(),
    'OPENAI_API_KEY=',
    'BEGIN PRIVATE KEY',
  ])
    assert.ok(!item.includes(marker), 'Release contains a local path or credential marker.')
}
assert.equal(
  hash(zip),
  hash(reference),
  'README demo differs from this build. Verify toolchain versions, then run npm run showcase -- --refresh-readme if intentional.',
)
console.log('Two builds, seven artifacts and the bundled demo match. Bloom SHA-256', hash(zip))
