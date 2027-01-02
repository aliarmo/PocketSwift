import { Directory,File,OpenFile,OpenDirectory,PreopenDirectory,wasi } from '@bjorn3/browser_wasi_shim'
import {mediaBytes,binaryFile,modelFile} from './media.js'
import {readModel,modelOutline} from './usd.js'

const utf8=new TextEncoder()
const decoder=new TextDecoder()
const maximum=16*1024*1024
// Only file descriptions open in this WASI instance participate. Two opens
// of the same inode are independent, while a rename preserves the lock.
// Closed handles disappear from the descriptor table, including after reuse.
export function fileLocks(fds){
  const locks=new WeakMap()
  const shared=1,exclusive=2,nonblocking=4,unlock=8
  return (fd,operation)=>{
    const handle=fds[fd],mode=operation&~nonblocking
    if(!(handle instanceof OpenFile))return wasi.ERRNO_BADF
    if(mode!==shared&&mode!==exclusive&&mode!==unlock)return wasi.ERRNO_INVAL
    let held=locks.get(handle.file)
    if(held){
      for(const owner of held.keys())if(!fds.includes(owner))held.delete(owner)
    }else{
      held=new Map()
      locks.set(handle.file,held)
    }
    if(mode===unlock){held.delete(handle);return 0}
    for(const [owner,kind] of held){
      if(owner!==handle&&(kind===exclusive||mode===exclusive)){
        // Blocking a synchronous call here would prevent the one worker
        // capable of releasing the other handle from ever doing so.
        return operation&nonblocking?wasi.ERRNO_AGAIN:wasi.ERRNO_DEADLK
      }
    }
    held.set(handle,mode)
    return 0
  }
}
const invalid=/[/\\\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u
export function validDocumentName(name){
  return typeof name==='string' && !!name && name!=='.' && name!=='..' && utf8.encode(name).length<=255 && !invalid.test(name)
}

// No host file descriptors. A bounded scratch directory is discarded on
// Restart. Count cumulative writes too, including writes through renamed FDs.
function volume(path,contents,writable=false,changed){
  const root=new PreopenDirectory(path,contents)
  let budget=64*1024*1024,creates=0
  const room=(end,addition)=>end>=0n && end<=BigInt(maximum) && addition<=budget
  function guard(fd){
    if(fd instanceof OpenFile){
      for (const op of ['fd_allocate','fd_filestat_set_size','fd_pwrite','fd_write']){
        const apply=fd[op].bind(fd)
        fd[op]=(...args)=>{
          const sized=op==='fd_allocate' || op==='fd_filestat_set_size'
          const end=sized?args[0]+(args[1]??0n):(args[1]??fd.file_pos)+BigInt(args[0].byteLength)
          const growth=Number(end-fd.file.size)
          const amount=sized?Math.max(0,growth):Math.max(growth,args[0].byteLength)
          if(!writable || !room(end,amount)){
            const ret=writable?wasi.ERRNO_NOSPC:wasi.ERRNO_ROFS
            return sized?ret:{ret,nwritten:0}
          }
          budget-=amount
          changed?.()
          return apply(...args)
        }
      }
    }
    if(fd instanceof OpenDirectory){
      const open=fd.path_open.bind(fd)
      fd.path_open=(flags,name,oflags,...args)=>{
        if(oflags & (wasi.OFLAGS_CREAT|wasi.OFLAGS_TRUNC)){
          if(!writable)return {ret:wasi.ERRNO_ROFS,fd_obj:null}
          if(++creates>2048)return {ret:wasi.ERRNO_NOSPC,fd_obj:null}
          changed?.()
        }
        const result=open(flags,name,oflags,...args)
        if(result.fd_obj)guard(result.fd_obj)
        return result
      }
      if(writable){
        for(const op of ['path_create_directory','path_unlink','path_unlink_file','path_remove_directory','path_link','path_rename']){
          if(typeof fd[op]!=='function')continue
          const apply=fd[op].bind(fd)
          fd[op]=(...args)=>{
            // path_link runs on the destination directory. The read-only
            // source only participates via path_lookup, so enforce the
            // mount boundary here too. Renames use path_link(...,true).
            if(op==='path_link' && args[1]?.readonly)return wasi.ERRNO_ROFS
            // mkdir delegates to path_open, so it is already counted there.
            if(op==='path_link' && !args[2] && ++creates>2048)
              return wasi.ERRNO_NOSPC
            const result=apply(...args)
            if((result?.ret??result)===wasi.ERRNO_SUCCESS)changed?.()
            return result
          }
        }
      }
      if(!writable){
        for(const op of ['path_create_directory','path_unlink_file','path_remove_directory','path_link','path_rename']){
          fd[op]=()=>wasi.ERRNO_ROFS
        }
        fd.path_unlink=()=>({ret:wasi.ERRNO_ROFS,inode_obj:null})
      }
    }
    return fd
  }
  return guard(root)
}
// SceneKit loads a model from its outline: nodes, materials and mesh numbers.
// The page reads the meshes and images from the same file.
function outline(bytes){
  try{return modelOutline(readModel(bytes))}catch(error){return 'error\t'+error.message}
}
export function programFiles(memory){
  const inbox=volume('/Pocket.inbox',new Map())
  let sandbox,dirty=false
  let counter=0,received=0,offer
  return {
    mounts(resources,storage=[]){
      dirty=false
      const roots=[volume('/tmp',new Map(),true),inbox]
      // This volume belongs to a single imported session, never the host
      // or a shared iOS group. Only it survives a preview Restart.
      const contents=new Map(['Documents','Library','Groups'].map(key=>[key,new Directory([])]))
      contents.get('Library').contents.set('Caches',new Directory([]))
      sandbox=volume('/Pocket.storage',contents,true,()=>{dirty=true})
      for(const [path,bytes] of storage){
        const parts=path.split('/')
        if(!parts.every(validDocumentName)||parts.length>32)continue
        const name=parts.pop()
        let dir=sandbox.dir
        for(const part of parts){
          if(!dir.contents.has(part))dir.contents.set(part,new Directory([]))
          dir=dir.contents.get(part)
          if(!(dir instanceof Directory))throw Error('Invalid preview documents directory.')
        }
        if(bytes!==null)dir.contents.set(name,new File(bytes))
        else if(!dir.contents.has(name))dir.contents.set(name,new Directory([]))
      }
      roots.push(sandbox)
      const bundles=new Map()
      const outlines=new Map()
      for(const [name,text,module] of resources??[]){
        const parts=typeof name==='string'?name.split('/'):[]
        if(!parts.length||parts.length>12||!parts.every(validDocumentName)||module!=null&&!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(module))
          throw Error('Invalid resource name.')
        const folder=module?'/Pocket.'+module+'.bundle':'/Pocket.bundle'
        if(!bundles.has(folder))bundles.set(folder,new Map())
        let contents=bundles.get(folder)
        const filename=parts.pop()
        for(const part of parts){
          if(!contents.has(part))contents.set(part,new Directory([]))
          const dir=contents.get(part)
          if(!(dir instanceof Directory))throw Error('Conflicting resource path.')
          contents=dir.contents
        }
        if(contents.has(filename))throw Error('Duplicate resource path.')
        const bytes=binaryFile(name)?mediaBytes(text):utf8.encode(text)
        contents.set(filename,new File(bytes,{readonly:true}))
        if(modelFile(name))outlines.set((folder+'/'+name).replaceAll('/','|'),new File(utf8.encode(outline(bytes)),{readonly:true}))
      }
      if(outlines.size)roots.push(volume('/Pocket.models',outlines))
      for(const [folder,contents] of bundles)roots.push(volume(folder,contents))
      return roots
    },
    snapshot(){
      if(!dirty)return
      const entries=[],seen=new Set()
      let total=0
      function visit(dir,base,depth){
        if(seen.has(dir)||depth>32)throw Error('The preview storage directory is too deep.')
        seen.add(dir)
        for(const [name,node] of dir.contents){
          if(!validDocumentName(name))continue
          const path=base+name
          if(node instanceof File){
            total+=node.data.byteLength
            entries.push([path,node.data])
          }else if(node instanceof Directory){
            entries.push([path,null])
            visit(node,path+'/',depth+1)
          }
          if(total>8*1024*1024||entries.length>1024)throw Error('Preview documents exceed 8 MiB or 1,024 entries.')
        }
      }
      visit(sandbox.dir,'',1)
      dirty=false
      return entries
    },
    accept(files){
      if(!files?.length)return []
      const size=files.reduce((bytes,f)=>bytes+f.size,0)
      if(files.length>32 || size>maximum || received+size>64*1024*1024 || counter+files.length>256 ||
        files.some(file=>!validDocumentName(file.name)))throw Error('File limit exceeded')
      const entries=files.map(file=>new Directory([[file.name,new File(new FileReaderSync().readAsArrayBuffer(file),{readonly:true})]]))
      received+=size
      return entries.map((entry,i)=>{
        const folder=String(++counter)
        inbox.dir.contents.set(folder,entry)
        return '/Pocket.inbox/'+folder+'/'+files[i].name
      })
    },
    imports:{
      offer(address,length,ptr,size){
        if(offer || length<1 || length>255 || size>maximum)return
        const name=decoder.decode(new Uint8Array(memory(),address,length))
        if(!validDocumentName(name))return
        offer={name,bytes:size<0?null:new Uint8Array(memory(),ptr,size).slice()}
      }
    },
    take(){
      const pending=offer
      offer=undefined
      return pending
    }
  }
}
