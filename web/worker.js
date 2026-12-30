import { WASI, File, OpenFile, ConsoleStdout } from '@bjorn3/browser_wasi_shim'
import binary from '../dist/scene.wasm'
import {digestBridge} from './digest.js'
import {launchProcess} from './launch-values.js'

import { photoBridge } from './photo-data.js'
import {audioBuffers} from './audio-worker.js'
import { fileLocks,programFiles } from './program-files.js'
import { pdfRenderer } from './pdf.js'
import { textMetrics } from './text-metrics.js'
import { urlReads } from './url-reads.js'
let app, scene, fatal
const sounds=audioBuffers(()=>app.memory.buffer,()=>scene)
const urls=urlReads(()=>app.memory.buffer,data=>self.postMessage(data))
const photos = photoBridge(() => app.memory.buffer,WebAssembly,()=>scene)
const documents=programFiles(()=>app.memory.buffer)
const utf8 = new TextEncoder()

function tune(values) {
  if (!values?.length) return
  if (!app.tune) throw Error('Live controls require a newer build. Restart PocketSwift.')
  for (let i = 0; i < values.length; i++) app.tune(i, values[i])
}

function installStrings(table) {
  if(!table || !app.install_strings) return
  const bytes=utf8.encode(table)
  const address=app.input_ptr(bytes.length)
  new Uint8Array(app.memory.buffer,address,bytes.length).set(bytes)
  app.install_strings()
}
async function boot(bytes, defaults = [], environment, values, strings, resources, storage, launch) {
  // WASI has no system time-zone database. Foundation uses its own ICU
  // tables when the app needs Calendar, and reads the IANA identifier here.
  // Only browser preferences and chosen preview values, never host variables.
  const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions()
  const {argv,variables}=launchProcess(launch)
  const wasi = new WASI(
    argv,
    ['TZ=' + timeZone, 'LANG=' + locale.replaceAll('-', '_') + '.UTF-8','TMPDIR=/tmp',...variables],
    [
      new OpenFile(new File([],{readonly:true})),
      ConsoleStdout.lineBuffered(console.log),
      // Swift explains a trap here. WebAssembly itself only says "unreachable".
      ConsoleStdout.lineBuffered((line) => {
        if (/\bFatal error\b/.test(line)) fatal = line.replace(/^app\//, '').slice(0, 2000)
        console.warn(line)
      }),
      ...documents.mounts(resources,storage)
    ],
  )
  const [swift, rust] = await Promise.all([
    WebAssembly.instantiate(bytes, {
      wasi_snapshot_preview1: wasi.wasiImport,
      pocket_photo: photos.imports,
      pocket_audio:sounds.imports,
      pocket_markdown:{
        parse(ptr,len,blocks){
          const input=scene.markup_reserve(len)
          if(!input)return -1
          new Uint8Array(scene.memory.buffer,input,len).set(new Uint8Array(app.memory.buffer,ptr,len))
          return scene.markup_parse(blocks)
        },
        read(ptr,words){
          new Uint32Array(app.memory.buffer,ptr,words).set(new Uint32Array(scene.memory.buffer,scene.markup_runs(),words))
        },
      },
      pocket_text: textMetrics(()=>app.memory.buffer),
      pocket_documents: {...documents.imports,lock:fileLocks(wasi.fds)},
      pocket_math: {
        evaluate(address,count){
          const ptr=scene.arithmetic_input(count)
          if(!ptr)return NaN
          new Uint8Array(scene.memory.buffer,ptr,count).set(new Uint8Array(app.memory.buffer,address,count))
          return scene.arithmetic_value(count)
        }
      },
      pocket_pdf: pdfRenderer(()=>app.memory.buffer),
      pocket_url: urls.imports,
      pocket_digest:digestBridge(()=>app.memory.buffer),
    }),
    WebAssembly.instantiate(binary),
  ])
  const program = swift.instance ?? swift
  app = urls.install(program.exports,swift.module??bytes)
  scene = rust.instance.exports
  if (!app.scene_ptr) throw Error('Incompatible cached build. Restart the preview server.')
  wasi.initialize(program)
  if (app.restore_default)
    for (const [key, value] of defaults) {
      const bytes = utf8.encode(key + value)
      const address = app.input_ptr(bytes.length)
      new Uint8Array(app.memory.buffer, address, bytes.length).set(bytes)
      app.restore_default(utf8.encode(key).length)
    }
  if (environment) app.configure_display?.(...environment)
  installStrings(strings)
  tune(values)
  await app.boot()
}

function commit(start, exporter) {
  const split = start !== undefined ? performance.now() : undefined
  const size = app.scene_len()
  const offset = app.scene_ptr()
  const addr = scene.reserve(size)
  if (!addr) throw Error('Scene exceeds 16 MiB')
  new Uint32Array(scene.memory.buffer, addr, size).set(
    new Uint32Array(app.memory.buffer, offset, size),
  )
  const length = scene.commit()
  if (length < 0) throw Error('Invalid scene or scene too deep: ' + length)
  // Only changed nodes cross the worker boundary. Transfer ownership instead of cloning.
  const offsetBytes = scene.commands()
  const patch = scene.memory.buffer.slice(offsetBytes, offsetBytes + length * 4)
  const result = { patch, duration: app.animation_ms(), wake: app.wakeup_ms?.() ?? -1 }
  if (app.preferred_scheme) result.scheme = app.preferred_scheme()
  if (result.duration && app.motion_ptr) {
    const motion = app.motion_ptr()
    if (motion) {
      const fields=new Float64Array(app.memory.buffer,motion,7)
      const count=fields[1]===5?11:fields[1]===6?104:7
      result.motion=Array.from(count===7?fields:new Float64Array(app.memory.buffer,motion,count))
    }
  }
  if (split !== undefined) result.cost = [split - start, performance.now() - split]
  const images = photos.drain()
  const transfer=[patch]
  const audio=sounds.take(transfer)
  if(audio)result.audio=audio
  const document=documents.take()
  const storage=documents.snapshot()
  if(storage)result.storage=storage
  if(document){
    if(exporter)document.exporter=exporter
    result.document=document
    if(document.bytes)transfer.push(document.bytes.buffer)
  }
  if (images) {
    result.images = images
    for(const image of images)transfer.push(image.bytes.buffer)
  }
  self.postMessage(result, transfer)
}

self.onmessage = async ({ data }) => {
  try {
    if(urls.receive(data))return
    let result
    const start = data.trace ? performance.now() : undefined
    if (data.program) await boot(data.program, data.defaults, data.environment, data.tuning,data.strings,data.resources,data.storage,data.launch)
    else if (data instanceof ArrayBuffer) await boot(data)
    else if(data.strings){
      installStrings(data.strings)
      result=app.dispatch_event(0,18,0,0,0,0)
    }
    else if (data.tuning) {
      tune(data.tuning)
      result=app.dispatch_event(0, 16, 0, 0, 0, 0)
    } else if (data.environment) {
      app.configure_display?.(...data.environment)
      result=app.dispatch_event(0, 13, data.environment[6], data.environment[7], 0, 0)
    } else if (data.measurements) {
      // Resolve action slots while all IDs still refer to the same scene.
      for (const { id, x, y, plot } of data.measurements) {
        const slot = scene.action(id)
        if (!slot) continue
        if(plot)app.measure_plot?.(slot,...plot)
        else if (app.measure) app.measure(slot, x, y)
        else app.dispatch_event(slot, 6, x, y, 0, 0)
      }
      if (app.measure) result=app.dispatch_event(0, 6, 0, 0, 0, 0)
    } else {
      const { id, phase, text, x = 0, y = 0, sx = 0, sy = 0 } = data
      const slot = scene.action(id)
      if (id && !slot) return self.postMessage({ patch: new ArrayBuffer(0) })
      if (phase === 9 && data.file) photos.select(x, data.file)
      let selected
      if(phase===19){
        try {
          selected=documents.accept(data.files)
        }catch{selected=null}
      }
      if (phase === 1 || phase===17 || phase===19) {
        const bytes = phase===17 ? (data.bytes ?? new Uint8Array()) : utf8.encode(phase===19?(selected||[]).join('\0'):text)
        const address = app.input_ptr(bytes.length)
        new Uint8Array(app.memory.buffer, address, bytes.length).set(bytes)
      }
      result=app.dispatch_event(slot, phase, phase===19?(selected?.length??-1):x, y, sx, sy,data.vx??0,data.vy??0)
    }
    if(result instanceof Promise)await result
    commit(start,data.phase===22?data.id:undefined)
  } catch (e) {
    self.postMessage({ error: (fatal ? fatal + '\n' : '') + e })
  }
}
