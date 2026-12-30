// Local file -> static inspection -> transferable HTML. All unpacking happens
// off the editor's thread. Never evaluate the preview to identify its format.
import { unzipSync } from 'fflate'
import { host } from './host.js'
import { validate, copySource } from './project.js'
import { controlsFor, fromRecipe, replaceValues } from './tuning.js'
const mib = 1024 ** 2
const decode = new TextDecoder()
function extract(bytes) {
  let found = false,
    notices = false
  const contents = unzipSync(bytes, {
    filter: (entry) => {
      if (entry.name === 'index.html') {
        if (found || entry.originalSize > 96 * mib)
          throw Error('Expected one index.html below 96 MiB.')
        found = true
        return true
      }
      if (entry.name === 'licenses.txt') {
        if (notices || entry.originalSize > 8 * mib)
          throw Error('Expected one licenses.txt below 8 MiB.')
        notices = true
        return true
      }
      return false
    },
  })
  if (!contents['index.html'])
    throw Error(
      'Choose an offline preview ZIP with index.html. For Swift or Xcode projects choose Files or ZIP.',
    )
  return { page: contents['index.html'], notices: contents['licenses.txt'] }
}

function base64(value) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value)
  const raw = atob(value)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

async function expand(value, max, expected) {
  if (!value || expected > max) throw Error('Preview exceeds the unpacked size limit.')
  const stream = new Blob([base64(value)]).stream().pipeThrough(new DecompressionStream('gzip'))
  let size = 0
  // Current packages report their uncompressed size. Write once into a
  // bounded contiguous buffer instead of keeping a second copy of the app.
  const target = expected === undefined ? null : new Uint8Array(expected)
  const chunks = []
  for await (const part of stream) {
    const offset = size
    size += part.length
    if (size > max || size > expected) throw Error('Invalid preview block length.')
    if (target) target.set(part, offset)
    else chunks.push(part)
  }
  if (target) {
    if (size !== expected) throw Error('Incomplete preview block.')
    return target
  }
  const result = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}

function header(bytes) {
  const rust = host()
  const prefix = bytes.subarray(0, 4 * mib)
  const address = rust.package_buffer(prefix.length)
  if (!address) throw Error('Cannot inspect the application header.')
  new Uint8Array(rust.memory.buffer, address, prefix.length).set(prefix)
  const stats = rust.package_header()
  if (!stats) throw Error('Unsupported Swift WASM module header.')
  const [imports, namespaces, exports, entries] = new Uint32Array(rust.memory.buffer, stats, 4)
  return { imports, namespaces, exports, entries, bytes: bytes.length }
}

async function block(html, key, max) {
  const marker = 'id="' + key + '" data-size="'
  const from = html.indexOf(marker) + marker.length
  const start = html.indexOf('">', from)
  const end = html.indexOf('<', start + 2)
  const expected = Number(html.slice(from, start))
  if (
    from < marker.length ||
    start < from ||
    end < start + 2 ||
    !Number.isSafeInteger(expected) ||
    expected <= 0
  )
    throw Error('Invalid ' + key + ' block.')
  return expand(html.slice(start + 2, end), max, expected)
}

async function inspect(html) {
  if (html.includes('id="program" data-size="') && html.includes('id="assets" data-size="')) {
    const assets = JSON.parse(decode.decode(await block(html, 'assets', 32 * mib)))
    const app = await block(html, 'program', 160 * mib)
    if (!crypto.subtle) throw Error('Use localhost or HTTPS to check the preview digest.')
    const digest = await crypto.subtle.digest('SHA-256', app)
    const hash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('')
    if (hash !== assets.programHash) throw Error('The program does not match the package digest.')
    const stats = header(app)
    if ((stats.entries & 12) !== 12)
      throw Error('Expected a Swift Preview app_launch and app_render.')
    return {
      ...stats,
      format: 'Swift Preview',
      scene: typeof assets.scene === 'string' ? base64(assets.scene).length : 0,
      matched: true,
    }
  }
  let program
  if (html.includes('id="pocket-program" data-size="')) {
    program = await block(html, 'pocket-program', 160 * mib)
  } else {
    // Compatibility with previously exported single-file viewers.
    const marker = "const stream=new Blob([Uint8Array.from(atob('"
    const start = html.indexOf(marker) + marker.length
    const end = html.indexOf("')", start)
    if (start < marker.length || end <= start || !html.includes('<title>PocketSwift · ')) {
      throw Error(
        'Unsupported preview. Choose a PocketSwift HTML or a compatible Swift Preview offline package.',
      )
    }
    program = await expand(html.slice(start, end), 160 * mib)
  }
  const stats = header(program)
  if ((stats.entries & 3) !== 3) throw Error('This application uses a different runtime.')
  return { ...stats, format: 'PocketSwift' }
}
// Read only the two data blocks we write. Do not fetch, evaluate, or copy
// any script, DOM, project settings or runtime defaults from the package.
function savedProject(html) {
  function data(id) {
    const marker = '<script type="application/json" id="' + id + '">'
    const start = html.indexOf(marker)
    if (start < 0) return null
    const end = html.indexOf('</script>', start + marker.length)
    if (end < 0 || end - start > 32 * mib) throw Error('Incomplete or oversized project.')
    return JSON.parse(html.slice(start + marker.length, end))
  }
  const project = data('play-input')
  if (!project) return null
  const files = validate(project.files).map(copySource)
  const tuning = controlsFor(files)
  const values = fromRecipe(tuning, data('play-state'))
  const selection =
    typeof project.selection === 'string' && project.selection.length <= 256
      ? project.selection
      : ''
  return { files: values ? validate(replaceValues(files, tuning, values)) : files, selection }
}
self.onmessage = async ({ data: file }) => {
  try {
    if (file.size > 64 * mib) throw Error('Choose a preview file below 64 MiB.')
    const raw = new Uint8Array(await file.arrayBuffer())
    const { page, notices } = file.name.toLowerCase().endsWith('.zip')
      ? extract(raw)
      : { page: raw }
    const html = decode.decode(page)
    const stats = await inspect(html)
    const project = stats.format === 'PocketSwift' ? savedProject(html) : null
    const buffers = [...new Set([page.buffer, notices?.buffer].filter(Boolean))]
    self.postMessage({ page, notices, stats, project }, buffers)
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}
