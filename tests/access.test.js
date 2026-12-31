import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { request } from 'node:http'
import test from 'node:test'
import { accessKey } from '../access.js'

test('Only addresses beyond this computer need a key', () => {
  for (const HOST of [undefined, '', '127.0.0.1', 'localhost', '::1']) assert.equal(accessKey({ HOST }), undefined)
  const first = accessKey({ HOST: '0.0.0.0' })
  assert.ok(first.length >= 24)
  assert.notEqual(accessKey({ HOST: '0.0.0.0' }), first)
  assert.ok(accessKey({ HOST: '192.168.1.25' }))
  assert.equal(accessKey({ HOST: '0.0.0.0', POCKET_KEY: 'mine' }), 'mine')
})

test('Forged Host and Origin headers cannot compile without the key', { timeout: 60000 }, async (t) => {
  const key = 'a key/with+signs'
  const port = 37000 + (process.pid % 10000), origin = 'http://127.0.0.1:' + port
  const server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), ORIGIN: origin, POCKET_KEY: key, POCKET_NATIVE: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => server.kill())
  const [output] = await once(server.stdout, 'data')
  const link = String(output).match(/PocketSwift {2}(\S+)/)[1]
  const get = (path, headers = {}) => fetch(origin + path, { headers, redirect: 'manual' })
  const compile = (headers) => fetch(origin + '/compile', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ source: 'not swift' }),
  })
  for (const path of ['/', '/app.js', '/capabilities', '/play', '/agent/projects', '/?key=wrong'])
    assert.equal((await get(path)).status, 403, path)
  assert.equal((await compile()).status, 403)
  assert.equal((await compile({ Cookie: 'pocketswift=%E0%A4%A' })).status, 403)

  const opened = await fetch(link, { redirect: 'manual' })
  assert.equal(opened.status, 303)
  assert.equal(opened.headers.get('location'), '/')
  assert.match(opened.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/)
  const Cookie = opened.headers.get('set-cookie').split(';')[0]
  assert.equal((await get('/', { Cookie })).status, 200)
  assert.equal((await get('/samples/Movies.json')).status, 200)
  // The request reaches the compiler, which rejects the source.
  assert.equal((await compile({ Cookie })).status, 400)

  // Unusual request targets must neither redirect elsewhere nor stop the server.
  const raw = (path) => new Promise((resolve, reject) =>
    request({ host: '127.0.0.1', port, path }, (res) => resolve(res.resume())).on('error', reject).end())
  assert.equal((await raw('//')).statusCode, 400)
  const elsewhere = await raw('/%2F..//example.com/?key=' + encodeURIComponent(key))
  assert.ok(!elsewhere.headers.location.startsWith('//'))
  assert.equal((await get('/', { Cookie })).status, 200)
})
