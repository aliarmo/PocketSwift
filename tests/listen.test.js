import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { listen } from '../listen.js'

test('default local start can move while explicit bindings stay fixed', async (t) => {
  const make = () => {
    const server = createServer((req, res) => res.end('online'))
    t.after(() => {
      if (server.listening) server.close()
    })
    return server
  }
  const first = await listen(make(), { PORT: '0' })
  const occupied = first.port
  const fallback = await listen(make(), {}, occupied)
  assert.equal(fallback.moved, true)
  assert.ok(fallback.port > occupied && fallback.port <= occupied + 9)
  assert.equal(fallback.origin, 'http://127.0.0.1:' + fallback.port)
  for (const url of [first.origin, fallback.origin]) {
    assert.equal(await (await fetch(url)).text(), 'online')
  }
  await assert.rejects(listen(make(), { PORT: String(occupied) }), /already in use/)
  await assert.rejects(listen(make(), { ORIGIN: first.origin }, occupied), /already in use/)
})
