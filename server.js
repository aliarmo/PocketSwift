import { serveSnapshot, snapshot } from './snapshots.js'
import { downloadMovie } from './native/recording.js'
import { createServer } from 'node:http'
import { listen } from './listen.js'
import { accessKey, refuse } from './access.js'
import { readFile,readdir,stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { compile } from './compiler.js'
import { packageSource,repositorySource,verifiedSources } from './package-source.js'
import { MAX_UPLOAD } from './web/project.js'
import { appTarget } from './web/swift.js'
import { nativePreview, simulatorProblem } from './native/server.js'
import { localAgent } from './agent/server.js'
import {requestOrigins} from './web/requests.js'
import {responseSamples,sampleIndex} from './response-samples.js'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const loadPins=list=>readFile('tests/'+list+'.json','utf8').then(JSON.parse,error=>{
    if(error.code==='ENOENT')return []
    throw error
  })
const catalog=await loadPins('upstream')
const reportFile='dist/PocketSwift-Compatibility.html'
const hasReport=()=>stat(reportFile).then(info=>info.isFile(),()=>false)
const testedProjects=catalog.map(({repo,commit,swift,target,dependencies})=>({
  repo,commit,swift,target,packages:dependencies?.filter(dep=>dep.attach).length||undefined,
}))
const verified=process.env.POCKET_SOURCE_CACHE==='0'?null:verifiedSources([
  ...catalog,...await loadPins('browser-projects'),...await loadPins('components'),
])
function diagnostic(error) {
  const message=String(error.stderr || error.message || error)
  // Dependency warnings can fill the entire response before Swift gets
  // to the first actionable diagnostic. Keep the source excerpt with it.
  const first=message.search(/^(?:[^\r\n]*:\d+:\d+:\s*)?(?:fatal )?error:/m)
  return message.slice(first<0 ? 0 : first).slice(0,5000)
}
const origins=requestOrigins(process.env.POCKET_REQUEST_ORIGINS)
const connections=origins.length ? "; connect-src 'self' "+origins.join(" ") : ''
const files = {
  '/archive.wasm': 'dist/archive.wasm',
  ...Object.fromEntries(responseSamples.map(({id})=>['/samples/'+id+'.json','docs/'+id+'.responses.json'])),
  '/': 'web/index.html',
  '/style.css': 'web/style.css',
  '/tune.css': 'web/tune.css',
  '/agent.css': 'web/agent.css',
  '/app.js': 'dist/app.js',
  '/spec.js': 'dist/spec.js',
  '/locked.js': 'dist/locked.js',
  '/worker.js': 'dist/worker.js',
  '/package-worker.js': 'dist/package-worker.js',
  '/isolated': 'web/isolated.html',
  '/Tide.swift': 'examples/Tide.swift',
  '/Kit.swift': 'examples/Kit.swift',
  '/project': 'web/project.pbxproj',
}
const agentApps = JSON.parse(await readFile('examples/Agent/apps.json', 'utf8'))
  .flatMap(({ id, english }) => (english ? [id, id + 'English'] : [id]))
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', json:'application/json', wasm:'application/wasm' }
let previews = 0
let downloads = 0
let busy = false
let showcase

async function playPage(files, selection, editor = false) {
  const { compilePlay } = await import('./offline.js')
  return compilePlay(files, selection, { editor })
}

// The only player served inline is the bundled, trusted Bloom example.
// User code is always an explicit attachment and never selected by a GET.
async function examplePage() {
  const source = await readFile('examples/Bloom.swift', 'utf8')
  return playPage([{ name: 'Bloom.swift', source }], '', true)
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

const key = accessKey(process.env)
const server = createServer(async (req, res) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; media-src blob:; worker-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"+connections,
  )
  res.setHeader('Cache-Control', 'no-store')
  if (req.headers.host !== new URL(origin).host) return res.writeHead(403).end()
  try {
    if (refuse(req, res, key)) return
    if (req.method === 'GET' && /^\/compatibility(?:\?|$)/.test(req.url)) {
      if (!await hasReport())
        return res.writeHead(404,{'Content-Type':'text/plain'}).end('Run the project suites and npm run report:compatibility first.')
      const [html,script]=await Promise.all([readFile(reportFile),readFile('web/compatibility-report.js','utf8')])
      const hash=createHash('sha256').update(script.replace(/\r\n?/g,'\n')).digest('base64')
      res.setHeader('Content-Security-Policy',
        "default-src 'none'; img-src data:; script-src 'sha256-"+hash+"'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
      return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html)
    }
    if (req.method === 'GET' && req.url === '/capabilities') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(
        JSON.stringify({
          multiFile: true,
          artworkReferences: true,
          fastPreview: true,
          packageSources: true,
          repositories: true,
          compatibilityReport: await hasReport(),
          testedProjects,
          requestOrigins:origins,
          responseSamples:await sampleIndex(),
          workerBundle: true,
          snapshots: true,
          offlineZip: true,
          play: true,
          drafts: Boolean(process.env.OPENAI_API_KEY),
          agent: await agent.capability(),
          native: native.enabled,
          nativeReason: native.reason,
          foldable: native.foldable,
        }),
      )
    }
    if (req.method === 'GET' && /^\/play\/?(?:\?|$)/.test(req.url)) {
      showcase ??= examplePage().catch((error) => {
        showcase = undefined
        throw error
      })
      const html = await showcase
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; img-src data: blob:; media-src blob:; worker-src blob:; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      )
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html)
    }
    if (req.method === 'GET' && /^\/(?:preview|simulator)\/[\da-f-]{36}(?:\?|$)/.test(req.url))
      return serveSnapshot(req, res)
    if (native.enabled && req.method === 'GET' && req.url.startsWith('/movies/'))
      return downloadMovie(req, res)
    if (req.method === 'GET' && /^\/agent\/(?:projects|live)(?:\/|$)/.test(req.url)) return await agent.get(req, res, req.url)
    if (req.method === 'GET' && req.url === '/favicon.ico') return res.writeHead(204).end()
    const pathname = req.url.split('?', 1)[0]
    const app = req.method === 'GET' && /^\/examples\/(\w+)\.json$/.exec(pathname)?.[1]
    if (app === 'Slope' || agentApps.includes(app)) {
      const folder = 'examples/' + (app === 'Slope' ? '' : 'Agent/') + app + '/'
      const names = (await readdir(folder)).filter((name) => /\.(?:swift|usdz)$/.test(name)).sort()
      const sources = await Promise.all(
        names.map(async (name) => ({ name, source: await readFile(folder + name, name.endsWith('.swift') ? 'utf8' : 'base64') })),
      )
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(sources))
    }
    if (req.method === 'GET' && Object.hasOwn(files, pathname)) {
      const path = files[pathname]
      if (pathname === '/isolated') {
        res.setHeader(
          'Content-Security-Policy',
          "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; frame-src blob: data:; style-src 'unsafe-inline'; img-src data: blob:; worker-src blob:; media-src data: blob:; font-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
        )
        res.setHeader(
          'Permissions-Policy',
          'camera=(), microphone=(), geolocation=(), display-capture=(), clipboard-read=(), clipboard-write=(), payment=()',
        )
        res.setHeader('Referrer-Policy', 'no-referrer')
      }
      const data = await readFile(path)
      return res
        .writeHead(200, {
          'Content-Type': (types[path.split('.').pop()] || 'text/plain') + '; charset=utf-8',
        })
        .end(data)
    }
    if (
      req.method !== 'POST' ||
      !['/compile', '/edit', '/native', '/offline', '/preview', '/play','/agent','/package-source','/repository-source'].includes(req.url)
    )
      return res.writeHead(404).end()
    if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
      return res.writeHead(403).end()
    const checkout=req.url==='/package-source'||req.url==='/repository-source'
    const chunks=[]
    let received=0
    for await (const chunk of req) {
      received+=chunk.length
      if (received > (checkout?512:MAX_UPLOAD)) return res.writeHead(413).end('Source too large')
      chunks.push(chunk)
    }
    const raw=Buffer.concat(chunks,received).toString('utf8')
    chunks.length=0
    if(checkout){
      if(downloads>=3)return res.writeHead(429).end('Too many concurrent source downloads.')
      const {repo,revision,bytes,input}=JSON.parse(raw)
      const controller=new AbortController()
      res.once('close',()=>controller.abort())
      downloads++
      try{
        const options={signal:controller.signal,verified,
          onCacheHit:()=>res.setHeader('X-PocketSwift-Source','verified-local')}
        const project=req.url==='/repository-source'
          ? await repositorySource(input,options)
          : null
        const data=project?.data ?? await packageSource({repo,revision},{bytes,...options})
        if(project)res.setHeader('X-PocketSwift-Revision',project.revision)
        return res.writeHead(200,{
          'Content-Type':'application/zip',
          'Content-Length':data.length,
          'Content-Disposition':'attachment; filename="package.zip"',
          'X-Content-Type-Options':'nosniff',
        }).end(data)
      }finally{downloads--}
    }
    if (req.url === '/agent') return await agent.post(req, res, JSON.parse(raw))
    const {
      source,
      prompt,
      files: project,
      device,
      preferences,
      compare,
      fastPreview,
      scope,
      previous,
      selection,
    } = JSON.parse(raw)
    const preview = req.url === '/compile'
    const artworkReferences=preview && compare===false
    const inputs =
      req.url === '/edit' ? null : appTarget(project ?? [{ name: 'App.swift', source }],'',{artworkReferences})
    if (req.url === '/native') {
      if (!native.enabled || req.socket.remoteAddress !== '127.0.0.1')
        return res.writeHead(403).end()
      if (req.headers.accept === 'application/x-ndjson') {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
        const write = (message) => {
          if (!res.destroyed) res.write(JSON.stringify(message) + '\n')
        }
        try {
          const session = await native.launch(inputs, device, preferences, scope, (stage) =>
            write({ stage }),
          )
          write(session)
        } catch (e) {
          write({ error: diagnostic(e) })
        }
        return res.end()
      }
      const session = await native.launch(inputs, device, preferences, scope)
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(session))
    }
    // Only eight incoming preview requests can retain their source here.
    // The compiler merges matching jobs. Keep large HTML/ZIP exports serial.
    if (preview ? previews >= 8 : busy)
      return res.writeHead(429).end('Server busy. Try again shortly.')
    if (preview) previews++
    else busy = true
    try {
      if (req.url === '/play') {
        if (!Array.isArray(project) || (selection !== undefined && typeof selection !== 'string'))
          throw Error('Expected a source project and preview selection.')
        const html = await playPage(project, selection)
        return res
          .writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': 'attachment; filename="PocketSwift-Play.html"',
            'X-Content-Type-Options': 'nosniff',
          })
          .end(html)
      }
      if (req.url === '/edit') {
        if (typeof source !== 'string' || typeof prompt !== 'string')
          throw Error('Expected Swift source and prompt')
        return res.end(await edit(source, prompt))
      }
      if (preview && compare === true && req.socket.remoteAddress === '127.0.0.1')
        native.prebuild(inputs)
      // Exports are always optimized, regardless of the editor's build setting.
      const wasm = await compile(inputs, { fast: preview && fastPreview === true, artworkReferences })
      if (req.url === '/offline' || req.url === '/preview') {
        const { offlineHTML, offlineArchive } = await import('./offline.js')
        if (req.url === '/preview') {
          const viewer = await snapshot(await offlineHTML(wasm, inputs, true), previous)
          return res
            .writeHead(200, { 'Content-Type': 'application/json' })
            .end(JSON.stringify(viewer))
        }
        const html = await offlineHTML(wasm, inputs)
        const archive = req.headers.accept === 'application/zip'
        const content = archive ? await offlineArchive(html, false, {}, inputs) : html
        return res
          .writeHead(200, {
            'Content-Type': archive ? 'application/zip' : 'text/html; charset=utf-8',
            'Content-Disposition':
              'attachment; filename="' +
              (archive ? 'PocketSwift-Offline.zip' : 'PocketSwift.html') +
              '"',
          })
          .end(content)
      }
      res
        .writeHead(200, { 'Content-Type': 'application/wasm', 'Content-Encoding': 'gzip' })
        .end(wasm)
    } finally {
      if (preview) previews--
      else busy = false
    }
  } catch (e) {
    res.writeHead(e.statusCode === 409 ? 409 : 400).end(diagnostic(e))
  }
})
const problem = await simulatorProblem()
const { host, port, origin, moved } = await listen(server, process.env).catch((error) => {
  console.error(error.message)
  process.exit(1)
})
const native = nativePreview({ host, port, origin, problem })
native.attach(server)
const agent = localAgent({ host, origin })
// Started by mcp/server.js. Its end closes stdin, even when it is killed.
if (process.env.POCKET_LIVE) process.stdin.on('end', () => process.kill(process.pid, 'SIGTERM')).resume()
if (moved) console.warn('Port 4173 is in use. PocketSwift selected a free port.')
const suffix = key ? '?key=' + encodeURIComponent(key) : ''
console.log('PocketSwift  ' + origin + '/' + suffix + '\nTry Bloom    ' + origin + '/play' + suffix)
