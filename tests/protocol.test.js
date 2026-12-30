import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('Swift node numbers agree with the Rust layout engine and the browser host', async () => {
  const read = (path) => readFile(path, 'utf8')
  const [swift, rust, browser] = await Promise.all([
    read('runtime/Preview.swift'),
    read('scene/src/lib.rs'),
    read('web/render.js'),
  ])
  const cases = swift.match(/enum Kind: UInt32 \{([^}]+)\}/)[1]
  assert.match(cases, /case text = 1/)
  const kinds = [
    'root',
    ...cases
      .replace(/\bcase\b|= 1/g, '')
      .trim()
      .split(/[\s,]+/),
  ]
  const names = browser.match(/const names\s*=\s*'([^']+)'/)[1].split(' ')
  assert.deepEqual(names, kinds)
  const aliases = {
    TABBAR: 'tabBar',
    TABPAGE: 'tabPage',
    UIHOST: 'uiHost',
    SCENE3D: 'scene3D',
    COLUMN: 'v',
    ROW: 'h',
    STACK: 'z',
    DISABLED_GROUP: 'disabled',
    FORMATTED_FIELD: 'formattedField',
    INLINE_PICKER: 'inlinePicker',
    SWIPE_ROW: 'swipeRow',
    LINE_LIMIT: 'lineLimit',
    TEXT_ALIGN: 'textAlign',
    SECTION_HEADER: 'sectionHeader',
    SECTION_FOOTER: 'sectionFooter',
    TEXT_STYLE: 'textStyle',
    CLIP_SHAPE: 'clipShape',
    SAFE_AREA: 'safeArea',
  }
  const layout = rust.match(/mod kind \{([^}]+)\}/)[1]
  for (const [, name, id] of layout.matchAll(/pub const (\w+): u32 = (\d+);/g)) {
    if (name === 'LAST') assert.equal(+id, kinds.length - 1)
    else assert.equal(kinds[id], aliases[name] ?? name.toLowerCase())
  }
})

test('release scene WASM is self-contained and exposes the frame ABI', async () => {
  const mod = new WebAssembly.Module(await readFile('dist/scene.wasm'))
  assert.deepEqual(WebAssembly.Module.imports(mod), [])
  const api = new WebAssembly.Instance(mod).exports
  for (const name of ['reserve', 'commit', 'commands', 'action']) {
    assert.equal(typeof api[name], 'function')
  }
  assert.equal(api.reserve(4 * 1024 * 1024 + 1), 0)
  const frame = [1, 0, 1, 0, 0, 1, 65]
  const ptr = api.reserve(frame.length)
  new Uint32Array(api.memory.buffer, ptr, frame.length).set(frame)
  assert.equal(api.commit(), 10)
  assert.deepEqual(
    [...new Uint32Array(api.memory.buffer, api.commands(), 10)],
    [1, 1, 1, 0, 1, 65, 2, 1, 0, 0],
  )
  const next = api.reserve(frame.length)
  new Uint32Array(api.memory.buffer, next, frame.length).set(frame)
  const sum=new TextEncoder().encode('48-3*(2+1)')
  const address=api.arithmetic_input(sum.length)
  new Uint8Array(api.memory.buffer,address,sum.length).set(sum)
  assert.equal(api.arithmetic_value(sum.length),39)
  assert.equal(api.arithmetic_input(4097),0)
  assert.ok(Number.isNaN(api.arithmetic_value(4097)))
  assert.equal(api.commit(), 0)
})
