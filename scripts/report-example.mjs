// Build only from the built-in comparison run. A hand-exported report
// might contain user-entered text or photos.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { zipSync, strToU8 } from 'fflate'
import { comparisonHTML } from '../web/report.js'
const read = (name) => readFile('dist/fidelity/' + name)
const data = await read('results.json')
const frames = JSON.parse(data)
const names =
  'Prism,Cobalt,Tide,Kit,Queue,FieldNotes,Closet,Daybook,Swatches,Relay,Orbit,Bloom'.split(',')
assert.deepEqual(
  frames.map((x) => x.name),
  names,
  'Run a full bench:fidelity before refreshing the public example.',
)
for (const record of frames) {
  for (const side of ['web', 'ios']) {
    const bytes = await read(record.name + '-' + side + '.png')
    assert.equal(bytes.readUInt32BE(16), record.width)
    assert.equal(bytes.readUInt32BE(20), record.height)
    record[side] = 'data:image/png;base64,' + bytes.toString('base64')
  }
}
const html = comparisonHTML(
  await readFile('web/report.html', 'utf8'),
  await readFile('dist/host.wasm'),
  frames,
)
assert.ok(
  (await read('index.html')).equals(Buffer.from(html)),
  'The report or Rust host has changed. Refresh the benchmark first.',
)
const archive = zipSync(
  {
    'index.html': strToU8(html),
    'results.json': data,
    'licenses.txt': strToU8(
      (await readFile('LICENSE', 'utf8')) + '\n' + (await readFile('notices/Rust.txt', 'utf8')),
    ),
  },
  { mtime: new Date(2026, 0, 1), level: 7 },
)
await writeFile('docs/iOS-Compare.zip', archive)
console.log(
  'Verified all ' +
    frames.length +
    ' scenes and wrote docs/iOS-Compare.zip (' +
    archive.byteLength +
    ' bytes)',
)
