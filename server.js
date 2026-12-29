import { createServer } from 'node:http'
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const port = Number(process.env.PORT || 4173)
const origin = process.env.ORIGIN || 'http://127.0.0.1:' + port
const files = {
  '/': 'web/index.html',
  '/style.css': 'web/style.css',
  '/app.js': 'dist/app.js',
  '/worker.js': 'dist/worker.js',
  '/Tide.swift': 'examples/Tide.swift',
  '/Kit.swift': 'examples/Kit.swift',
  '/project': 'web/project.pbxproj',
}
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript' }
const cache = new Map()
let busy = false

async function compile(source) {
  if (cache.has(source)) return cache.get(source)
  const entry = /^\s*@main\s+struct\s+(\w+)\s*:\s*App\b/m.exec(source)
  if (!entry) throw Error('Expected @main struct Name: App')
  const dir = await mkdtemp(join(tmpdir(), 'pocketswift-'))
  try {
    const code = source
      .replace(/^\s*import SwiftUI\s*$/gm, (s) => s.replace(/[^\n]/g, ' '))
      .replace(entry[0], entry[0].replace('@main', '     '))
    await writeFile(
      join(dir, 'App.swift'),
      code + '\n@_cdecl("boot") public func boot() { start(' + entry[1] + '()) }\n',
    )
    await promisify(execFile)('bash', ['compile.sh', dir], { timeout: 60000, maxBuffer: 256000 })
    const data = gzipSync(await readFile(join(dir, 'app.wasm')))
    if (cache.size >= 8) cache.delete(cache.keys().next().value)
    cache.set(source, data)
    return data
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function edit(source, prompt) {
  const key = process.env.OPENAI_API_KEY
  if (!key)
    throw Error('AI edits need OPENAI_API_KEY on the server. You can still edit Swift directly.')
  const runtime = await readFile('runtime/Preview.swift', 'utf8')
  const response = await fetch(
    (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1') + '/chat/completions',
    {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(90000),
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
        messages: [
          {
            role: 'system',
            content:
              'Return only one complete SwiftUI source file with import SwiftUI, @main struct Name: App, WindowGroup and one root View. Use only native SwiftUI syntax supported by this browser runtime. No other imports or runtime internals. Use @State in the root View.\n' +
              runtime,
          },
          { role: 'user', content: source + '\nRequested change: ' + prompt },
        ],
      }),
    },
  )
  if (!response.ok) throw Error('Model returned HTTP ' + response.status)
  return (await response.json()).choices[0].message.content.replace(
    /^```(?:swift)?\s*|\s*```$/g,
    '',
  )
}

createServer(async (req, res) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  )
  res.setHeader('Cache-Control', 'no-store')
  if (req.headers.host !== new URL(origin).host) return res.writeHead(403).end()
  try {
    if (req.method === 'GET' && Object.hasOwn(files, req.url)) {
      const path = files[req.url]
      const data = await readFile(path)
      return res
        .writeHead(200, {
          'Content-Type': (types[path.split('.').pop()] || 'text/plain') + '; charset=utf-8',
        })
        .end(data)
    }
    if (req.method !== 'POST' || !['/compile', '/edit'].includes(req.url))
      return res.writeHead(404).end()
    if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
      return res.writeHead(403).end()
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 100000) return res.writeHead(413).end('Source too large')
    }
    const { source, prompt } = JSON.parse(raw)
    if (typeof source !== 'string') throw Error('Expected Swift source')
    if (busy) return res.writeHead(429).end('Compiler busy. Try again shortly.')
    busy = true
    try {
      if (req.url === '/edit') return res.end(await edit(source, prompt))
      const wasm = await compile(source)
      res
        .writeHead(200, { 'Content-Type': 'application/wasm', 'Content-Encoding': 'gzip' })
        .end(wasm)
    } finally {
      busy = false
    }
  } catch (e) {
    res.writeHead(400).end((e.stderr || e.message).slice(0, 5000))
  }
}).listen(port, process.env.HOST || '127.0.0.1', () => console.log('PocketSwift  ' + origin))
