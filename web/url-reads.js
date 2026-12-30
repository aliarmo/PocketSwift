import {parseResponseSet,responseLimit} from './response-set.js'

// A synchronous Data(contentsOf:) call may suspend the worker, never the UI.
// Keep exactly one continuation. Resolving it bypasses the scene event queue
// because that same queue is waiting for the suspended Swift call to finish.
export function urlReads(memory,post,wasm=WebAssembly){
  const decoder=new TextDecoder('utf-8',{fatal:true})
  const suspend=typeof wasm.Suspending==='function'&&typeof wasm.promising==='function'
  let body,pending,responses,sequence=0,disconnected=false
  function accept({status,bytes}={}){
    if(!(status>=200&&status<300)||!(bytes instanceof Uint8Array)||bytes.length>responseLimit)return -1
    body=bytes
    return bytes.length
  }
  function read(pointer,length){
    body=undefined
    if(disconnected||pending||length<1||length>8192)return -1
    let url
    try{
      url=new URL(decoder.decode(new Uint8Array(memory(),pointer,length)))
    }catch{return -1}
    if(!['http:','https:'].includes(url.protocol)||url.password||url.username)return -1
    // On browsers without JSPI a previously chosen response set can still
    // service a synchronous lookup. Missing entries fail without a fetch.
    if(!suspend)return accept(responses?.read(url))
    return new Promise(resolve=>{
      pending={resolve,id:++sequence}
      post({readURL:url.href,ticket:pending.id})
    })
  }
  function copy(pointer,length){
    const bytes=body
    body=undefined
    if(!bytes||bytes.length!==length)return -1
    new Uint8Array(memory(),pointer,length).set(bytes)
    return length
  }
  return {
    imports:{read:suspend?new wasm.Suspending(read):read,copy},
    install(program,module){
      if(!suspend||!wasm.Module.imports(module).some(i=>i.module==='pocket_url'||i.module==='pocket_photo'&&i.name==='encode'))return program
      return {...program,boot:wasm.promising(program.boot),dispatch_event:wasm.promising(program.dispatch_event)}
    },
    receive(data){
      if(data.environment)disconnected=!!(data.environment[12]&32)
      if(data.responseSet!==undefined){
        if(!suspend)responses=data.responseSet?parseResponseSet(data.responseSet,data.images??[]):undefined
        return true
      }
      if(data.readReply===undefined)return false
      if(pending&&pending.id===data.readReply){
        const {resolve}=pending
        pending=undefined
        resolve(accept(data))
      }
      return true
    }
  }
}
