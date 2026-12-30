// Source ZIPs only. Preview bundles use their own size limits and
// viewer. Both the CLI and browser use this range reader and the Rust decoder.
const MiB=1024*1024
let compiled
async function moduleBytes(){
  if(globalThis.process?.versions?.node){
    const fs='node:fs/promises'
    const {readFile}=await import(fs)
    return readFile(new URL('../dist/archive.wasm',import.meta.url))
  }
  const response=await fetch('/archive.wasm')
  if(!response.ok)throw Error('The ZIP reader is unavailable. Run npm run build and restart the server.')
  return response.arrayBuffer()
}
async function reader(){
  compiled??=moduleBytes().then(bytes=>WebAssembly.compile(bytes)).catch(error=>{
    compiled=undefined
    throw error
  })
  return new WebAssembly.Instance(await compiled).exports
}
const invalid=()=>Error('Invalid or unsupported ZIP directory. Use a single, non-encrypted source ZIP.')

export async function sourceArchive(file){
  const rust=await reader()
  const size=file.size
  if(!Number.isSafeInteger(size)||size<22)throw invalid()
  const small=size<=MiB?new Uint8Array(await file.arrayBuffer()):null
  async function range(start,end){
    if(start<0||end<start||end>size||end-start>65*MiB)throw invalid()
    const bytes=small?small.subarray(start,end):new Uint8Array(await file.slice(start,end).arrayBuffer())
    if(bytes.length!==end-start)throw Error('Incomplete ZIP read.')
    const address=rust.prepare(bytes.length)
    if(!address)throw invalid()
    new Uint8Array(rust.memory.buffer,address,bytes.length).set(bytes)
    return bytes
  }
  await range(Math.max(0,size-65557),size)
  const central=rust.locate(size)
  if(central<0)throw invalid()
  const directory=await range(central,central+rust.directory_size())
  const offset=rust.entries()
  if(!offset)throw invalid()
  const count=rust.entry_count()
  const records=new Uint32Array(rust.memory.buffer,offset,8*count)
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
  const entries=[]
  for(let i=0;i<count;i++){
    const at=i*8
    const name=directory.subarray(records[at],records[at]+records[at+1])
    const start=records[at+2]
    let path
    try{path=decoder.decode(name)}
    catch{
      if(records[at+7]&2048)throw invalid()
      // Legacy archives without the UTF-8 flag use byte-oriented names.
      path=Array.from(name,b=>String.fromCharCode(b)).join('')
    }
    entries.push({path,index:i,size:records[at+4],start,end:start+30+name.length+records[at+3]})
  }
  // Charge all budgets before reading the first selected byte. Keep archive
  // order for the importer even when local headers are not in directory order.
  return async accept=>{
    const selected=[],names=new Set()
    for(const item of entries){
      if(!accept(item.path,item.size))continue
      if(names.has(item.path))throw Error('Duplicate ZIP entry: '+item.path)
      names.add(item.path)
      selected.push({...item,order:selected.length})
    }
    const output=new Array(selected.length)
    selected.sort((a,b)=>a.start-b.start)
    // Coalesce adjacent sources. Skip gaps such as videos, screenshots,
    // other targets, package caches and excluded asset variants.
    for(let i=0;i<selected.length;){
      const start=selected[i].start
      let end=selected[i].end
      let j=i+1
      while(j<selected.length&&selected[j].start<=end+4096&&selected[j].end-start<=MiB){
        if(selected[j].start<end)throw invalid()
        end=selected[j++].end
      }
      await range(start,Math.min(central,end+128))
      const base=start
      for(;i<j;i++){
        const item=selected[i]
        let ptr=rust.extract(item.index,base)
        if(ptr<0){
          await range(item.start,item.start-ptr)
          ptr=rust.extract(item.index,item.start)
          // An extended local header may force a fresh range. Read the
          // remainder as a new batch rather than holding stale WASM views.
          j=i+1
        }
        if(ptr<=0)throw Error('Invalid ZIP member, checksum or compression method: '+item.path)
        const data=new Uint8Array(rust.memory.buffer,ptr,item.size).slice()
        output[item.order]=[item.path,data]
      }
    }
    return output
  }
}
