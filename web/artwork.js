import { host } from './host.js'
import { fromRecipe, recipe } from './tuning.js'

const AFTER_IHDR = 33
const PREFIX = 128
let engine

// A short, printable fallback for platforms that recompress images.
export function bloomCode(controls, values) {
  return 'B1-' + recipe(controls, values).slice(4).replaceAll('.', '-').toUpperCase()
}
export function bloomValues(controls, code) {
  if (typeof code !== 'string' || code.length > 48) return null
  const canonical = code.trim().toUpperCase()
  if (!/^B1(-[0-9A-Z]{1,3}){4}$/.test(canonical)) return null
  const values = fromRecipe(
    controls,
    '#v1.' + canonical.slice(3).toLowerCase().replaceAll('-', '.'),
  )
  return values && bloomCode(controls, values) === canonical ? values : null
}
function buffer() {
  engine ??= host()
  return new Uint8Array(engine.memory.buffer, engine.artwork_buffer(), PREFIX)
}

// Use Blob slices so a large wallpaper never needs to be read back into
// JS memory. This path only receives a browser-encoded canvas PNG.
export function stampedPNG(png, code) {
  if (png.type !== 'image/png') throw Error('Expected PNG encoding.')
  const bytes = buffer()
  const source = new TextEncoder().encode(code)
  bytes.set(source)
  const count = engine.artwork_write(source.length)
  if (!count) throw Error('Could not encode these controls.')
  return new Blob([png.slice(0, AFTER_IHDR), bytes.subarray(0, count), png.slice(AFTER_IHDR)], {
    type: 'image/png',
  })
}
export async function readArtwork(file) {
  const header = await file.slice(0, PREFIX).arrayBuffer()
  const bytes = buffer()
  bytes.set(new Uint8Array(header))
  const count = engine.artwork_read(header.byteLength)
  return count ? new TextDecoder().decode(bytes.subarray(0, count)) : null
}
