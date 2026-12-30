import test from 'node:test'
import assert from 'node:assert/strict'
import {
  controlsFor,
  fromRecipe,
  indexOfValue,
  recipe,
  replaceValues,
  swiftLiteral,
  valueAt,
} from '../web/tuning.js'

function example(body, name = 'Face.swift') {
  return {
    name,
    source: 'struct Face: View {\n  var body: some View {\n' + body + '\n    Text("Hi")\n  }\n}\n',
  }
}
test('only local, marked Swift numbers become controls, with original Unicode and offsets intact', () => {
  const template = example(
    [
      '    let unused = 19',
      '    let example = #"""',
      '    let ghost = 4 // @tune A | B',
      '    """#',
      '    /* ignore /* nested */',
      '    let ghost = 5 // @tune 1...9',
      '    */',
      '    let emoji = "🌱 🪻" // let hidden = 5 // @tune 1...7',
      '    let lineWidth: CGFloat = 0.02 // @tune -1...1 step 0.01',
      '\tlet 色彩 = 1 // @tune 橙 | 蓝 | 紫',
    ].join('\r\n'),
  )
  const files = Object.freeze(
    [
      template,
      example('let count = 3 // @tune 1...20', 'Second.swift'),
      { name: 'Custom.metal', source: 'let nope = 9 // @tune invalid' },
    ].map(Object.freeze),
  )
  const controls = controlsFor(files)
  assert.deepEqual(
    controls.map((c) => [c.label, c.line, c.initial]),
    [
      ['Line Width', 11, 0.02],
      ['色彩', 12, 1],
      ['Count', 3, 3],
    ],
  )
  const prepared = replaceValues(files, controls)
  assert.match(prepared[0].source, /CGFloat = SwiftUI\.PocketTuning\.real\(0\)/)
  assert.match(prepared[0].source, /色彩 = SwiftUI\.PocketTuning\.whole\(1\)/)
  assert.match(prepared[1].source, /count = SwiftUI\.PocketTuning\.whole\(2\)/)
  const changed = replaceValues(files, controls, [-1, 0, 17])
  assert.equal(
    changed[0].source,
    template.source.replace('= 0.02', '= -1.0').replace('色彩 = 1', '色彩 = 0'),
  )
  assert.equal(changed[1].source, files[1].source.replace('= 3', '= 17'))
  assert.equal(changed[2], files[2])
  assert.deepEqual(replaceValues(changed, controlsFor(changed)), prepared)
  assert.deepEqual(replaceValues(files, controls, [0.02, 1, 3]), files)
  assert.throws(() => replaceValues(files, controls, [-1, 7, 3]), /Invalid value/)
})

test('tuning rejects stale stored constants and invalid ranges with a path and line number', () => {
  for (const invalid of [
    'n = 1 // @tune 1...3 step 0',
    'n = 1 // @tune 3...1',
    'n = 0 // @tune 0...10001',
    'n = 0 // @tune -1000001...0',
    'n = 1 // @tune 0...4 step 0.5',
    'n: Int = 1.0 // @tune 0...4',
    'n = 4 // @tune A | B',
    'n = 1 // @tune A | A',
    'n = 1 // @tune X | | Y',
    'n = 0.2 // @tune 0...1 step 0.3',
    'n = 0.23 // @tune 0...1 step 0.1',
    'n = 1.0 // @tune X | Y',
  ])
    assert.throws(() => controlsFor([example('    let ' + invalid)]), /Face\.swift:3 @tune n/)
  for (const source of ['let x = 1 // @tune 0...1', 'struct Tile {\nlet x = 1 // @tune 0...1\n}'])
    assert.throws(() => controlsFor([{ name: 'Tile.swift', source }]), /inside the view body/)
  assert.throws(
    () =>
      controlsFor([
        example(
          Array.from({ length: 25 }, (_, i) => 'let n' + i + ' = 1 // @tune 1...10').join('\n'),
        ),
      ]),
    /24 adjustable/,
  )
})

test('fractional ticks round-trip through Swift literals and compact, all-or-nothing fragments', () => {
  const controls = controlsFor([
    example(
      'let width: Double = 0 // @tune -0.5...0.5 step 0.0001\nlet palette = 0 // @tune A | B',
    ),
  ])
  const [width] = controls
  for (let i = 0; i <= width.steps; i += 17) {
    const value = valueAt(width, i)
    assert.equal(indexOfValue(width, value), i)
    assert.equal(Number(swiftLiteral(width, value)), value)
    assert.deepEqual(fromRecipe(controls, recipe(controls, [value, i % 2])), [value, i % 2])
  }
  assert.equal(swiftLiteral(width, 0), '0.0')
  assert.equal(recipe(controls, [0.5, 1]), '#v1.7ps.1')
  for (const hash of [
    null,
    '#v2.0.1',
    '#v1.0',
    '#v1.0.2',
    '#v1.0000.1',
    '#v1.0.1.2',
    '#v1.0.-1',
    '#v1.7pt.1',
    '#v1.0.1?query',
    '#v1.0.1\n',
    '#v1.' + 'z.'.repeat(100),
  ])
    assert.equal(fromRecipe(controls, hash), null)
  assert.equal(recipe([], []), '')
  assert.throws(() => recipe(controls, [1, 0]), /Invalid/)
})
