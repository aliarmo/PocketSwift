import { resolve, basename, dirname, join } from 'node:path'
import {openAsBlob} from 'node:fs'
import { pathToFileURL } from 'node:url'
import { projectLoader, excluded } from './web/imports.js'
import { fetchPackages,repositorySource } from './package-source.js'
import { commitURL } from './web/repository.js'
import { sourceBudget,zipBudget } from './web/package-pins.js'
import { artworkFile, bundleFile } from './web/project.js'
import { languageOf,stringCatalog } from './web/locales.js'
import { compilerInput } from './web/abi.js'
import { build } from 'esbuild'
import { readFile, writeFile, stat, readdir, mkdir } from 'node:fs/promises'
import { gzip, gunzip } from 'node:zlib'
import { zip, strToU8 } from 'fflate'
import { parseArgs, promisify } from 'node:util'
import { appTarget } from './web/swift.js'
import { chooseComponent } from './web/isolated.js'
import { controlsFor, replaceValues } from './web/tuning.js'
import { xcodeArchive } from './web/files.js'
import {parseResponseSet,responseSetLimit} from './web/response-set.js'
const origin = process.env.ORIGIN
const read = (path) => readFile(path, 'utf8')
const expand = promisify(gunzip)
const compress = (program) => promisify(gzip)(program, { level: 9 })
export async function loadProject(path, target, packages=[],resolvePackages) {
  const loader = projectLoader(target,resolvePackages)
  async function walk(base, relative = '') {
    const items=await readdir(base, { withFileTypes: true })
    const locked=items.some(item=>item.name==='Podfile.lock'&&item.isFile())
    for (const item of items) {
      const name = relative + item.name
      if (excluded(name,true) || (item.name==='Pods'&&!locked)) continue
      const file = join(base, item.name)
      if (item.isDirectory()) await walk(file, name + '/')
      else if (item.isFile()) await loader.file(name,(await stat(file)).size,()=>readFile(file))
    }
  }
  // Local relative paths, including owner/repo, always stay local. Only
  // the CLI's explicit HTTPS source input opts into a GitHub request.
  if(/^https:\/\//i.test(path)){
    const {repo,revision,data}=await repositorySource(path)
    process.stderr.write('Imported '+commitURL(repo,revision)+'\n')
    await loader.zip(new File([data],repo.split('/')[1]+'.zip'))
  }else{
    const info = await stat(path)
    if (info.isFile() && /\.zip$/i.test(path)) {
      if (info.size > sourceBudget) throw Error('ZIP exceeds '+(sourceBudget>>20)+' MiB.')
      await loader.zip(await openAsBlob(path))
    } else if (info.isDirectory()) await walk(path)
    else await loader.file(basename(path),info.size,()=>readFile(path))
  }
  for(const archive of packages){
    const info=await stat(archive)
    if(!info.isFile()||!archive.toLowerCase().endsWith('.zip')||info.size>zipBudget)
      throw Error('Use --package with a source ZIP up to 32 MiB.')
    await loader.zip(new File([await readFile(archive)],basename(archive)),true)
  }
  return loader.finish()
}
// Keep attribution beside the compiled program even in exports without
// an editor. Only explicit per-module notices belong in this text.
function dependencyNotices(files) {
  return files.filter(f=>f.module&&f.name==='LICENSE-'+f.module+'.txt')
    .map(f=>'\n'+f.module+'\n\n'+f.source)
}
const notices = (play = false, files = []) =>
  Promise.all(
    [
      'LICENSE',
      'notices/Swift.txt',
      'notices/ICU.txt',
      'notices/Rust.txt',
      'notices/browser-wasi-shim.txt',
      'notices/three.txt',
      'node_modules/fflate/LICENSE',
      'node_modules/@noble/hashes/LICENSE',
      ...(play ? ['node_modules/highlight.js/LICENSE'] : []),
    ].map(read),
  ).then((parts) => parts.concat(dependencyNotices(files)).join('\n'))

// fflate moves large entries to a Worker so packaging cannot stall iOS input.
export async function offlineArchive(viewer, play = false, options = {}, files = []) {
  const entries = { 'index.html': strToU8(viewer), 'licenses.txt': strToU8(await notices(play, files)) }
  return new Promise((resolve, reject) =>
    zip(entries, { level: 3, ...options }, (error, bytes) =>
      error ? reject(error) : resolve(bytes),
    ),
  )
}

// With local inputs this command runs without a server or network by default.
// The compiler and both exports resolve the same standalone launcher.
async function bundle() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      preview: { type: 'string' },
      component: { type: 'string' },
      target: { type: 'string' },
      package: {type:'string',multiple:true},
      'fetch-packages': {type:'boolean'},
      xcode: { type: 'boolean' },
      wasm: { type: 'boolean' },
      zip: { type: 'boolean' },
      play: { type: 'boolean' },
      responses: {type:'string'},
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) {
    console.log(
      'node offline.js [source.swift | folder | project.zip | https://github.com/owner/repository] [output.html] [--target name] [--package checkout.zip ...] [--fetch-packages] [--preview index | --component File.swift:1] [--xcode] [--zip] [--wasm] [--play] [--responses file.json]\nAn HTTPS GitHub URL downloads one public source ZIP. Use /commit/<40 hex digits> to pin the revision.\n--package attaches a Swift library ZIP matching Package.resolved. Repeat for dependencies.\n--fetch-packages downloads missing public GitHub sources at the revisions in Package.resolved.\n--component selects one independent #Preview and its inferred dependencies.\n--play includes source, assets and live @tune controls for the selected project.\n--responses embeds a local response set in the HTML. Use shareable data only.',
    )
    return
  }
  const [path = 'examples/Tide.swift', output = 'dist/PocketSwift.html'] = positionals
  if (positionals.length > 2 || !/\.html$/i.test(output))
    throw Error('Expected one input path and an output.html path.')
  const stem = output.slice(0, -5)
  let responseSet
  if(values.responses!==undefined){
    const info=await stat(values.responses)
    if(!info.isFile()||info.size>responseSetLimit)throw Error('Expected a response set file up to 8 MiB.')
    responseSet=await read(values.responses)
    const {count}=parseResponseSet(responseSet)
    console.log('Embedding '+count+' responses in the HTML. Anyone with the file can read them.')
  }
  let originals = await loadProject(path,values.target,values.package,values['fetch-packages']?fetchPackages:undefined)
  if (values.component !== undefined) {
    if (values.preview !== undefined) throw Error('Choose either --component or --preview.')
    const candidate=chooseComponent(originals,values.component)
    originals=candidate.files
    values.preview=candidate.key
    console.log('Independent #Preview '+candidate.key+' · '+candidate.swift+' Swift files')
  }
  const tuning = values.play ? controlsFor(originals) : []
  const inputs = replaceValues(originals, tuning)
  const files = appTarget(inputs, values.preview, { forPreview: true })
  if(responseSet)parseResponseSet(responseSet,files)
  async function raw(files) {
    if (!origin) {
      const { compile } = await import('./compiler.js')
      return expand(await compile(files))
    }
    const response = await fetch(origin + '/compile', {
      method: 'POST',
      headers: {
        origin,
        'Content-Type': 'application/json',
        ...(process.env.POCKET_KEY ? { Cookie: 'pocketswift=' + encodeURIComponent(process.env.POCKET_KEY) } : {}),
      },
      body: JSON.stringify({
        files,
        source: files.length === 1 ? compilerInput(files[0].source) : undefined,
      }),
    })
    if (!response.ok) throw Error(await response.text())
    return Buffer.from(await response.arrayBuffer())
  }
  const wasm = await raw(files)
  const program = await compress(wasm)
  const viewer = values.play
    ? await playHTML(program, originals, values.preview,{responseSet})
    : await offlineHTML(program, files, false, {responseSet})
  const outputs = new Map([[output, viewer]])
  if (values.xcode)
    outputs.set(
      stem + '.zip',
      xcodeArchive(originals, await read('web/project.pbxproj'), values.preview),
    )
  if (values.zip) outputs.set(stem + '-Offline.zip', await offlineArchive(viewer, values.play, {}, files))
  if (values.wasm && dependencyNotices(files).length)
    outputs.set(stem + '-licenses.txt', await notices(false,files))
  // A raw module can run without a player to populate the live slots.
  if (values.wasm)
    outputs.set(
      stem + '.wasm',
      tuning.length ? await raw(appTarget(originals, values.preview, { forPreview: true })) : wasm,
    )
  for (const name of outputs.keys())
    if (resolve(name) === resolve(path))
      throw Error('Choose an output name different from the input project.')
  await mkdir(dirname(output), { recursive: true })
  for (const [name, bytes] of outputs) {
    await writeFile(name, bytes)
    console.log(name, Buffer.byteLength(bytes), 'bytes')
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    await bundle()
  } catch (e) {
    console.error(e.stderr || e.message)
    process.exitCode = 1
  }
}

// The editor, lightweight offline viewer and source-inclusive player must
// expose the same devices, settings and safe-area rules.
async function deviceUI() {
  const ui = await read('web/index.html')
  const controls = ui.slice(ui.indexOf('<select id="device"'), ui.indexOf('<button id="restart"'))
  const settings = ui.slice(
    ui.indexOf('<dialog id="displayMenu"'),
    ui.indexOf('<dialog id="fileDialog"'),
  )
  return { controls, settings }
}

export async function compilePlay(files, selection, options) {
  const { compile } = await import('./compiler.js')
  const prepared = replaceValues(files, controlsFor(files))
  const fast = await compile(appTarget(prepared, selection, { forPreview: true }))
  return playHTML(await compress(await expand(fast)), files, selection, options)
}

// Standalone exports contain a fixed asset inventory. Omit the catalog PDF
// decoder altogether if there are no vector files to display or inspect.
function artworkPlugins(files){
  if(files.some(f=>/\.pdf$/i.test(f.name)))return []
  return [{name:'no-vector-catalog',setup(builder){
    builder.onLoad({filter:/[/\\]artwork\.wasm$/},()=>({contents:'export default null',loader:'js'}))
  }}]
}

export async function playHTML(program, files, selection = '', { editor = false, repo = '', responseSet } = {}) {
  const [template, css, playStyle, tuneStyle, layout, project, licenses, worker, bundle] =
    await Promise.all([
      read('web/play.html'),
      read('web/style.css'),
      read('web/play.css'),
      read('web/tune.css'),
      deviceUI(),
      read('web/project.pbxproj'),
      notices(true,files),
      readFile('dist/worker.js'),
      build({
        entryPoints: ['web/play.js'],
        plugins:artworkPlugins(files),
        bundle: true,
        write: false,
        loader: { '.wasm': 'binary' },
        format: 'esm',
        minify: true,
      }),
    ])
  const name =
    files.find((f) => f.name.endsWith('.swift'))?.name.replace(/\.swift$/, '') || 'Pocket'
  const shape = (files) => replaceValues(files, controlsFor(files))[0].source
  const bloom =
    name === 'Bloom' &&
    files.length === 1 &&
    shape(files) === shape([{ name: 'Bloom.swift', source: await read('examples/Bloom.swift') }])
  const parts = {
    NAME: name.replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
    CONTROLS: layout.controls,
    SETTINGS: layout.settings,
    SIZE: program.readUInt32LE(program.length - 4),
  }
  const content = {
    ...parts,
    STYLE: css + '\n' + tuneStyle + '\n' + playStyle,
    STATE: 'null',
    PROJECT: JSON.stringify({
      files,
      selection,
      project,
      licenses,
      name,
      bloom,
      editor,
      repo,
      responseSet,
      template,
      parts,
    }).replaceAll('<', '\\u003c'),
    PROGRAM: program.toString('base64'),
    WORKER: worker.toString('base64'),
    SCRIPT: bundle.outputFiles[0].text,
  }
  // Only replace tokens in the trusted template. Swift source may itself
  // contain arbitrary HTML, substitution patterns or closing script tags.
  return template.replace(/@@([A-Z]+)@@/g, (_, key) => content[key])
}

export async function offlineHTML(program, files = [], embedded = false, {responseSet} = {}) {
  const title = embedded ? 'Preview' : responseSet ? 'Offline · Local data' : 'Offline'
  const assets = JSON.stringify(
    files.filter((f) => artworkFile(f.name) || languageOf(f.name) || stringCatalog(f.name) || bundleFile(f.name)).map(({ name, source, module, namespace }) => ({ name, source, module, namespace })),
  ).replaceAll('<', '\\u003c')
  // zlib emits one gzip member whose footer contains its original byte length.
  const originalSize = program.readUInt32LE(program.length - 4)
  const bytes = program.toString('base64')
  const renderer = await build({
    plugins:artworkPlugins(files),
    stdin: {
      contents:
        "export {mount} from './web/render.js';export {deviceControls} from './web/device.js'",
      resolveDir: process.cwd(),
    },
    bundle: true,
    loader: { '.wasm': 'binary' },
    format: 'iife',
    globalName: 'Pocket',
    write: false,
  })
  const licenses = await notices(false,files)
  const worker = Buffer.from(await read('dist/worker.js')).toString('base64')
  const { controls, settings } = await deviceUI()
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PocketSwift · ${title}</title><style>${await read('web/style.css')}
body{background:#f3f4f6}header{justify-content:center;padding:9px}#screen{width:390px;height:844px}dialog{max-width:90%;max-height:85%;border:none}pre{white-space:pre-wrap}</style>
<body id="stage"><header><b>PocketSwift</b> ${title} <button onclick="document.querySelector('dialog').showModal()">Licenses</button></header>
<div class="bar">${controls}<button id="restart">Restart</button></div>
<div id="canvas"><div id="shell"><div id="screen">Loading…</div></div></div>
<div id="performanceReadout" hidden aria-label="Last measured performance sample"></div>
<dialog><button onclick="this.parentElement.close()">Close</button><pre>${licenses.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</pre></dialog>
${settings}
<script>${renderer.outputFiles[0].text}</script>
<script type="application/octet-stream" id="pocket-worker">${worker}</script>
<script type="application/octet-stream" id="pocket-program" data-size="${originalSize}">${bytes}</script>
<script type="module">
const screen=document.querySelector('#screen')
const controls=Pocket.deviceControls(${embedded ? 'layout=>{if(parent!==self)parent.postMessage({layout},"*")}' : ''})
function decode(id){
  const block=document.getElementById(id)
  const data=block.textContent
  block.remove()
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(data)
  const raw=atob(data), bytes=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
  return bytes
}
const workerURL=URL.createObjectURL(new Blob([decode('pocket-worker')],{type:'text/javascript'}))
const stream=new Blob([decode('pocket-program')]).stream().pipeThrough(new DecompressionStream('gzip'))
const program=await WebAssembly.compileStreaming(new Response(stream,{headers:{'Content-Type':'application/wasm'}}))
const images=${assets}
const network=${JSON.stringify({responseSet}).replaceAll('<','\\u003c')}
let active
function restart(){
  active?.stop()
  active=Pocket.mount(screen,new Worker(workerURL),program,()=>controls.setSession(null,null,false,active),e=>screen.textContent=e.message,undefined,images,controls.environment(),undefined,network)
}
document.querySelector('#restart').onclick=restart
restart()
</script></body></html>`
  return html
}
