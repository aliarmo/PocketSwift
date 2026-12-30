import test from 'node:test'
import assert from 'node:assert/strict'
import {zipSync,strToU8} from 'fflate'
import {importProject} from '../web/files.js'
import {sourceArchive} from '../web/archive.js'
import {projectLoader} from '../web/imports.js'
import {sourceBudget} from '../web/package-pins.js'
import {textBudget,MAX_SOURCE,MAX_LIBRARY_SOURCE,MAX_RESOURCES} from '../web/project.js'

const app=strToU8('import SwiftUI\nstruct Example: View { var body: some View { Text("中文") } }\n')
const zip=(bytes)=>new File([bytes],'Example.zip')
const member=(bytes)=>sourceArchive(zip(bytes)).then(read=>read(()=>true))

test('Large archives read only directory, metadata and selected target ranges',async()=>{
  const skipped=new Uint8Array(10*1024*1024)
  const bytes=zipSync({
    'Example/Notes.swift':app,
    'Example/docs/video.mov':[skipped,{level:0}],
    'Example/Model.swift':strToU8('struct Model {}'),
  })
  const blob=zip(bytes)
  const reads=[]
  const files=await importProject([{
    name:'Example.zip',size:blob.size,
    arrayBuffer(){throw Error('Unexpected full-file read')},
    slice(start,end){reads.push(end-start);return blob.slice(start,end)}
  }])
  assert.deepEqual(files.map(f=>f.name),['Notes.swift','Model.swift'])
  assert.equal(files[0].source,new TextDecoder().decode(app))
  assert(reads.length>=3&&reads.reduce((a,b)=>a+b,0)<70000)
  const loader=projectLoader()
  await assert.rejects(loader.zip({size:sourceBudget+1}),/256 MiB/)
})

test('ZIP decoding preserves order, Unicode, empty entries, comments and DEFLATE data',async()=>{
  const input={
    '空目录/':new Uint8Array(),
    '空目录/演示.swift':app,
    'empty':[new Uint8Array(),{level:0}],
    'lots':strToU8('abcdef-01234'.repeat(30000)),
    'raw':[app,{level:0,extra:{1234:new Uint8Array(220)}}]
  }
  const entries=await member(zipSync(input,{comment:'Example'}))
  assert.deepEqual(entries.map(([name])=>name),Object.keys(input))
  for(const [key,data] of entries)assert.deepEqual(data,Array.isArray(input[key])?input[key][0]:input[key])
})
test('The central directory and selected local headers must agree and pass CRC checks',async()=>{
  const bytes=zipSync({'Example.swift':[app,{level:0}]})
  const bad=async mutate=>{
    const copy=bytes.slice()
    const view=new DataView(copy.buffer)
    const end=copy.length-22
    mutate(view,view.getUint32(end+16,true),end)
    await assert.rejects(member(copy),/Invalid (?:ZIP member|or unsupported ZIP)/)
  }
  await bad(v=>v.setUint8(30,42)) // mismatched local name
  await bad(v=>v.setUint8(48,12)) // content mutation
  await bad((v,c)=>v.setUint32(c+24,app.length-1,true))
  await bad((v,c)=>v.setUint32(c+42,0xffffffff,true))
  await bad((v,c)=>{v.setUint16(c+8,1,true);v.setUint16(6,1,true)})
  await bad((v,c,end)=>v.setUint16(end+10,30001,true))
  await bad((v,c,end)=>v.setUint32(end+12,0xffffffff,true))
  const malformed=zipSync({'A.swift':strToU8('abc'.repeat(10000))})
  const v=new DataView(malformed.buffer)
  const central=v.getUint32(malformed.length-6,true)
  v.setUint32(22,128,true)
  v.setUint32(central+24,128,true)
  await assert.rejects(member(malformed),/Invalid ZIP member/)
  await assert.rejects(member(bytes.subarray(0,bytes.length-1)),/ZIP/)
})
test('Per-file and aggregate code limits are independent of localized data',()=>{
  const charge=textBudget()
  const chunk=2*1024*1024
  for(let i=0;i<MAX_SOURCE/chunk;i++)charge(i+'.swift',chunk)
  for(let i=0;i<MAX_LIBRARY_SOURCE/chunk;i++)charge('Sources/'+i+'.swift',chunk,'Lib')
  charge('Localizable.xcstrings',MAX_RESOURCES)
  assert.throws(()=>charge('Another.swift',1),/App source/)
  assert.throws(()=>charge('Other.swift',1,'Lib'),/Library source/)
  assert.throws(()=>charge('Strings.json',1),/Text resources/)
  assert.throws(()=>textBudget()('One.swift',chunk+1),/2 MiB/)
})
