import { randomBytes, timingSafeEqual } from 'node:crypto'

const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]']
const cookie = 'pocketswift'

// The server compiles whatever it receives and the compiler can read local
// files. Beyond loopback, Host and Origin headers prove nothing: any client on
// the network can forge them. Such a server needs a key, new on every start
// unless POCKET_KEY is set. The printed link stores it in a cookie.
export function accessKey(env) {
  if (!env.POCKET_KEY && loopback.includes(env.HOST || '127.0.0.1')) return
  return env.POCKET_KEY || randomBytes(18).toString('base64url')
}

function matches(value, key) {
  const given = Buffer.from(value ?? ''), expected = Buffer.from(key)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

// Returns true once it has answered a request that may not continue.
export function refuse(req, res, key) {
  if (!key) return false
  const url = new URL(req.url, 'http://localhost')
  if (req.method === 'GET' && matches(url.searchParams.get('key'), key)) {
    url.searchParams.delete('key')
    // A path such as //example.com must not become a redirect to another site.
    res.writeHead(303, {
      'Set-Cookie': cookie + '=' + encodeURIComponent(key) + '; HttpOnly; SameSite=Lax; Path=/',
      Location: url.pathname.replace(/^\/+/, '/') + url.search,
    }).end()
    return true
  }
  const stored = (req.headers.cookie ?? '').split(/;\s*/).find((item) => item.startsWith(cookie + '='))
  let value
  try {
    value = decodeURIComponent(stored?.slice(cookie.length + 1) ?? '')
  } catch {}
  if (matches(value, key)) return false
  // Sample data is public and requested without cookies. A sandboxed snapshot
  // cannot send them either, and its address already contains a random ID.
  if (req.method === 'GET' && /^\/(?:samples|simulator)\//.test(url.pathname)) return false
  res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
    .end('Open the link with ?key= that PocketSwift printed in the terminal.')
  return true
}
