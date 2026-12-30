import { swiftCode } from './swift.js'

// Local numeric constants opt in with a trailing Swift comment. Offsets are
// UTF-16 indices into the unmodified source, shared by the editor and exports.
const declaration =
  /^([ \t]*let[ \t]+([\p{L}_][\p{L}\p{N}_]*)(?:[ \t]*:[ \t]*(Int|Double|CGFloat))?[ \t]*=[ \t]*)(-?\d+(?:\.\d+)?)[ \t]*\/\/[ \t]*@tune\b([^\r\n]*)/gmu
const range =
  /^(-?\d+(?:\.\d{1,5})?)\s*\.\.\.\s*(-?\d+(?:\.\d{1,5})?)(?:\s+step\s+(\d+(?:\.\d{1,5})?))?$/
const digits = (s) => s?.split('.')[1]?.length || 0

export function valueAt(control, index) {
  return Number((control.min + index * control.step).toFixed(control.precision))
}

export function indexOfValue(control, number) {
  const index = Math.round((number - control.min) / control.step)
  if (index < 0 || index > control.steps || valueAt(control, index) !== number) return -1
  return index
}

function bounds(spec, whole) {
  const match = spec.match(range)
  if (!match) {
    const labels = spec.split('|').map((s) => s.trim())
    if (
      !whole ||
      labels.length < 2 ||
      labels.length > 12 ||
      new Set(labels).size !== labels.length ||
      labels.some((s) => !s || s.length > 32)
    )
      throw Error('Use 1...10, 0...1 step 0.01 or integer choices such as Red | Blue.')
    return { min: 0, step: 1, steps: labels.length - 1, precision: 0, labels }
  }
  const [, from, to, increment = '1'] = match
  const min = Number(from),
    max = Number(to),
    step = Number(increment)
  const steps = Math.round((max - min) / step)
  const precision = Math.max(digits(from), digits(to), digits(increment))
  if (
    min < -1e6 ||
    max > 1e6 ||
    !(step > 0) ||
    steps < 1 ||
    steps > 10000 ||
    Number((min + steps * step).toFixed(precision)) !== max
  )
    throw Error('Choose an increasing range within ±1000000 with 1 to 10000 equal steps.')
  if (whole && ![min, max, step].every(Number.isInteger))
    throw Error('Use a decimal literal or a Double annotation for fractional steps.')
  return { min, step, steps, precision }
}

export function controlsFor(files) {
  const controls = []
  for (const { name, source, module } of files) {
    if (module || !name.endsWith('.swift') || !source.includes('@tune')) continue
    const code = swiftCode(source)
    // A global or stored let can outlive a redraw. Only opt in constants
    // evaluated inside a function, computed property or closure.
    const scopes = []
    let start = 0
    for (const match of source.matchAll(declaration)) {
      const [, prefix, key, type, literal, spec] = match
      const from = match.index + prefix.length
      if (
        code.slice(match.index, from) !== prefix ||
        !code.slice(match.index, from).includes('let')
      )
        continue
      for (let i = start; i < match.index; i++) {
        if (code[i] === '{') {
          scopes.push(
            !/\b(?:struct|class|enum|extension|actor|protocol)\s+[\p{L}_][^{};]*$/u.test(
              code.slice(start, i),
            ),
          )
          start = i + 1
        } else if (code[i] === '}') {
          scopes.pop()
          start = i + 1
        }
      }
      start = from
      const line = source.slice(0, from).split('\n').length
      const initial = Number(literal)
      const whole = type ? type === 'Int' : !literal.includes('.')
      const label =
        key[0].toUpperCase() +
        key
          .slice(1)
          .replace(/([A-Z])/g, ' $1')
          .replaceAll('_', ' ')
      try {
        if (!scopes.at(-1)) throw Error('Move this let inside the view body or a drawing function.')
        if (whole && literal.includes('.')) throw Error('Use a whole number with Int.')
        if (controls.length >= 24) throw Error('Use up to 24 adjustable values.')
        const control = {
          file: name,
          line,
          from,
          to: from + literal.length,
          initial,
          whole,
          label,
          ...bounds(spec.trim(), whole),
        }
        if (indexOfValue(control, initial) < 0)
          throw Error('The initial value must be one of the available steps.')
        controls.push(control)
      } catch (error) {
        throw Error(name + ':' + line + ' @tune ' + key + ' — ' + error.message)
      }
    }
  }
  return controls
}

export function swiftLiteral(control, value) {
  if (indexOfValue(control, value) < 0) throw Error('Invalid value for ' + control.label)
  return !control.whole && Number.isInteger(value) ? value + '.0' : String(value)
}

// Always apply substitutions against the frozen inputs. The compiled Swift
// expression never leaks into a source download or native simulator build.
export function replaceValues(files, controls, values) {
  if (!controls.length) return files
  return files.map((file) => {
    let cursor = 0,
      source = ''
    for (const [slot, control] of controls.entries()) {
      if (file.module || file.name !== control.file) continue
      const { from, to, whole, initial } = control
      if (values && values[slot] === initial) continue
      source += file.source.slice(cursor, from)
      source += values
        ? swiftLiteral(control, values[slot])
        : 'SwiftUI.PocketTuning.' + (whole ? 'whole' : 'real') + '(' + slot + ')'
      cursor = to
    }
    return cursor ? { ...file, source: source + file.source.slice(cursor) } : file
  })
}

export function recipe(controls, values) {
  if (!controls.length) return ''
  const indices = controls.map((c, i) => indexOfValue(c, values[i]))
  if (values.length !== controls.length || indices.includes(-1))
    throw Error('Invalid control values.')
  return '#v1.' + indices.map((n) => n.toString(36)).join('.')
}

// A link only contains numeric positions, never Swift source or UI input.
// Invalid and stale fragments must not produce partially applied recipes.
export function fromRecipe(controls, hash) {
  if (typeof hash !== 'string' || hash.length > 128 || !/^#v1(?:\.[a-z0-9]{1,3})+$/.test(hash))
    return null
  const indices = hash
    .slice(4)
    .split('.')
    .map((part) => parseInt(part, 36))
  if (controls.length !== indices.length || indices.some((n, i) => n > controls[i].steps))
    return null
  return controls.map((c, i) => valueAt(c, indices[i]))
}
