import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
const origin = process.env.ORIGIN || 'http://127.0.0.1:4173'
const read = (path) => readFile(path, 'utf8')
const source = await read(process.argv[2] || 'examples/Tide.swift')
const response = await fetch(origin + '/compile', {
  method: 'POST',
  headers: { origin, 'Content-Type': 'application/json' },
  body: JSON.stringify({ source }),
})
if (!response.ok) throw Error(await response.text())
const bytes = gzipSync(new Uint8Array(await response.arrayBuffer())).toString('base64')
const renderer = await build({
  entryPoints: ['web/render.js'],
  bundle: true,
  format: 'iife',
  globalName: 'Pocket',
  write: false,
})
const notices = await Promise.all(
  ['LICENSE', 'notices/Swift.txt', 'notices/browser-wasi-shim.txt'].map(read),
)
const worker = Buffer.from(await read('dist/worker.js')).toString('base64')
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PocketSwift · Offline</title><style>${await read('web/style.css')}
body{background:#f3f4f6}header{justify-content:center;padding:9px}#screen{width:390px;height:844px}dialog{max-width:90%;max-height:85%;border:none}pre{white-space:pre-wrap}</style>
<header><b>PocketSwift</b> Offline <button onclick="location.reload()">Restart</button><button onclick="document.querySelector('dialog').showModal()">Licenses</button></header>
<div id="canvas"><div id="shell"><div id="screen">Loading…</div></div></div>
<dialog><button onclick="this.parentElement.close()">Close</button><pre>${notices.join('\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</pre></dialog>
<script>${renderer.outputFiles[0].text}</script>
<script type="module">
const canvas=document.querySelector('#canvas'),screen=document.querySelector('#screen')
new ResizeObserver(()=>document.querySelector('#shell').style.transform='translate(-50%,-50%) scale('+Math.min(1,(canvas.clientWidth-10)/408,(canvas.clientHeight-14)/862)+')').observe(canvas)
const worker=new Worker(URL.createObjectURL(new Blob([atob('${worker}')],{type:'text/javascript'})))
worker.onerror=e=>screen.textContent='Worker: '+e.message
worker.onmessage=({data})=>{
  if(data.error)screen.textContent=data.error
  else screen.replaceChildren(...data.tree.map(item=>Pocket.makeView(item,id=>worker.postMessage(id))))
}
const stream=new Blob([Uint8Array.from(atob('${bytes}'),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))
worker.postMessage(await new Response(stream).arrayBuffer())
</script></html>`
await writeFile(process.argv[3] || 'dist/PocketSwift.html', html)
