// A running editor and an embedded viewer have different privileges.
// The editor alone gets a one-use version for updating a stable viewer URL.
import { randomUUID } from 'node:crypto'
import { gzip } from 'node:zlib'
import { promisify } from 'node:util'

const stored = new Map()
const limit = 64 * 1024 * 1024
let used = 0
export async function snapshot(html, previous) {
  const page = await promisify(gzip)(html, { level: 1 })
  if (page.length > limit) throw Error('The viewer exceeds the snapshot size limit.')
  const id = previous?.id || randomUUID()
  if (previous) {
    // No await between the version check and the atomic replacement.
    const existing = stored.get(id)
    if (!existing || existing.version !== previous.version) {
      throw Object.assign(Error('Preview changed or expired. Open a new preview.'), {
        statusCode: 409,
      })
    }
    used -= existing.page.length
    stored.delete(id)
  }
  while (stored.size >= 8 || used + page.length > limit) {
    const oldest = stored.keys().next().value
    used -= stored.get(oldest).page.length
    stored.delete(oldest)
  }
  const version = randomUUID()
  stored.set(id, { page, version })
  used += page.length
  return { url: '/preview/' + id, id, version }
}

const allowed = [
  'device',
  'orientation',
  'fold',
  'zoom',
  'theme',
  'size',
  'width',
  'height',
  'insets',
]
function parameters(search, keys) {
  const input = new URLSearchParams(search)
  const layout = new URLSearchParams()
  for (const key of keys) {
    const value = input.get(key)
    if (value && /^[\w.-]{1,24}$/.test(value)) layout.set(key, value)
  }
  return layout.toString()
}

export function serveSnapshot(req, res) {
  const url = new URL(req.url, 'http://localhost')
  const [, kind, id] = url.pathname.split('/')
  const page = stored.get(id)?.page
  if (!page)
    return res.writeHead(404).end('This snapshot expired. Open a new preview in PocketSwift.')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  if (kind === 'simulator') {
    res.setHeader(
      'Content-Security-Policy',
      "sandbox allow-scripts allow-downloads; default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; worker-src blob:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    )
    res.setHeader('Content-Encoding', 'gzip')
    return res.end(page)
  }
  const query = parameters(url.search, allowed).replaceAll('&', '&amp;')
  const nonce = randomUUID()
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'nonce-" +
      nonce +
      "'; style-src 'unsafe-inline'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  )
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8">
    <title>PocketSwift · Preview</title>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <style>html,body,iframe{display:block;margin:0;width:100%;height:100%;border:0}</style>
    <iframe title="SwiftUI simulator" sandbox="allow-scripts allow-downloads" src="/simulator/${id}?${query}"></iframe>
    <script nonce="${nonce}">
      const frame=document.querySelector("iframe")
      ${parameters.toString()}
      window.addEventListener("message",e=>{
        if(e.source!==frame.contentWindow || e.origin!=="null" || typeof e.data?.layout!=="string" || e.data.layout.length>512)return
        const layout=parameters(e.data.layout,${JSON.stringify(allowed)})
        if(layout)history.replaceState(null,"","?"+layout)
      })
    </script></html>`)
}
