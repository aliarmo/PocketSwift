// Requests are inert scene records until the developer supplies a local
// response or explicitly selects one credential-free GET. No proxy exists.
import {parseResponseSet,redactedAddress,responseLimit as limit,responseSetLimit} from './response-set.js'
const tooLarge='Responses must be 2 MiB or smaller.'
import {mediaFile,mediaBytes} from './media.js'

export function requestOrigins(raw=''){
  if(!raw.trim())return []
  const origins=new Set()
  for(const item of raw.split(',')){
    const url=new URL(item.trim())
    if(url.protocol!=='https:' || url.username || url.password || url.pathname!=='/' ||
      url.search || url.hash || !/^[a-z0-9.-]+$/i.test(url.hostname)) {
      throw Error('POCKET_REQUEST_ORIGINS accepts comma-separated HTTPS origins only.')
    }
    origins.add(url.origin)
  }
  return [...origins]
}
async function readResponse(response) {
  if(Number(response.headers.get('content-length'))>limit) throw Error(tooLarge)
  const body=response.body
  if(!body)return new Uint8Array()
  const parts=[]
  let length=0
  const stream=body.getReader()
  try {
    while(true){
      const {value,done}=await stream.read()
      if(done)break
      length+=value.byteLength
      if(length>limit)throw Error(tooLarge)
      parts.push(value)
    }
  } finally {
    await stream.cancel().catch(()=>{})
  }
  const output=new Uint8Array(length)
  let at=0
  for(const part of parts){output.set(part,at);at+=part.length}
  return output
}

// Only offer a uniquely named response that is already in this target's
// resources. Never use URL paths to read from disk or automatically grant
// a network request. Use textContent even for a file supplied by the app.
export function localResponse(url,files) {
  let name
  try{name=decodeURIComponent(url.pathname.split('/').at(-1))}catch{return}
  if(!name||!mediaFile(name)&&!/\.(?:json|csv|txt|png|jpe?g)$/i.test(name))return
  const matches=files.filter(file=>file.name===name)
  const app=matches.filter(file=>!file.module)
  const file=matches.length===1?matches[0]:app.length===1?app[0]:null
  if(!file||typeof file.source!=='string')return
  const binary=/\.(?:png|jpe?g)$/i.test(name)||mediaFile(name)
  if(file.source.length>(binary?Math.ceil(limit/3)*4:limit))return
  return {label:(file.module?file.module+'/':'')+name,read:()=>{
    const bytes=binary?mediaBytes(file.source):new TextEncoder().encode(file.source)
    if(bytes.length>limit)throw Error(tooLarge)
    return bytes
  }}
}
export function previewRequests(send,origins=[],files=[],onSet,samples=[],initialResponses) {
  const queue=new Map()
  let active,responses,stopped=false,disconnected=false
  if(initialResponses){
    responses=parseResponseSet(initialResponses,files)
    onSet?.(initialResponses,responses.images)
  }
  // A project can carry its own optional fixture. Offer it only on an
  // exact match and only if it belongs to the selected app target.
  let projectSet
  function bundledSet(){
    if(projectSet!==undefined)return projectSet
    projectSet=null
    const matches=files.filter(f=>f.name==='PocketSwift.responses.json'&&!f.module)
    if(matches.length===1){
      const source=matches[0].source
      try{projectSet={source,set:parseResponseSet(source,files)}}catch{/* ordinary resource */}
    }
    return projectSet
  }
  function reply(el,status,bytes){
    if(el.finishRead)el.finishRead(status,bytes)
    else send({id:el.nodeID,phase:17,x:status,bytes})
  }
  function remove(el){
    if(!queue.delete(el))return
    if(active?.el===el){
      active.dispose()
      active=undefined
      queueMicrotask(next)
    }
  }
  function next(){
    if(stopped || active || !queue.size)return
    const [el,address]=queue.entries().next().value
    if(disconnected){
      remove(el)
      reply(el,0)
      queueMicrotask(next)
      return
    }
    let url
    try {
      url=new URL(address)
    } catch {
      remove(el)
      reply(el,0)
      queueMicrotask(next)
      return
    }
    const fixture=responses?.read(url)
    if(fixture){
      remove(el)
      reply(el,fixture.status,fixture.bytes)
      queueMicrotask(next)
      return
    }
    const canFetch=origins.includes(url.origin) && url.protocol==='https:' && !url.username && !url.password
    const dialog=document.createElement('dialog')
    dialog.className='preview-request'
    dialog.setAttribute('aria-label','Preview data request')
    dialog.innerHTML='<h3>Preview data request</h3><p></p><code dir="ltr"></code>'+
      '<label>Local data <select aria-label="Local data"><option value="file">Single response</option><option value="set">JSON response set</option></select></label>'+
      '<input type="file" aria-label="Use a local response"><small></small>'+
      '<p role="status" hidden></p><div class="actions"><button>Simulate offline</button><button>Offline for this run</button><button>Request once</button></div>'
    const [offline,skip,load]=dialog.querySelectorAll('button')
    const file=dialog.querySelector('input')
    const format=dialog.querySelector('select')
    const hint=dialog.querySelector('small')
    const status=dialog.querySelector('[role=status]')
    format.onchange=()=>{
      const set=format.value==='set'
      file.value=''
      file.accept=set?'.json,application/json':''
      hint.textContent=set?'Match exact GET URLs during this run. Up to 128 responses, 8 MiB total.':
        'Returns this file as HTTP 200. Maximum size 2 MiB.'
      status.hidden=true
    }
    format.onchange()
    dialog.querySelector('p').textContent=canFetch?
      'This preview wants to read a URL. A one-time GET sends the full URL from this browser without cookies.':
      'No request was sent. This preview is waiting for data. You can supply a file from this device.'
    const display=redactedAddress(url)
    dialog.querySelector('code').textContent='GET '+display
    if(canFetch&&display!==url.href)
      dialog.querySelector('p').textContent+=' Hidden query credentials will also be sent.'
    const local=localResponse(url,files)
    const bundled=document.createElement('button')
    if(local){
      bundled.className='bundled-response'
      bundled.textContent='Use bundled '+local.label
      bundled.onclick=()=>{
        try{finish(200,local.read())}catch(error){failed(error)}
      }
      dialog.querySelector('code').after(bundled)
    }
    const project=bundledSet()
    const matching=samples.filter(s=>s.addresses.includes(s.redactQueryCredentials?display:url.href))
    const choices=[]
    function choice(label,read){
      const button=document.createElement('button')
      button.className='sample-response'
      button.textContent=label
      button.onclick=async()=>{
        try{
          disable(true)
          controller=new AbortController()
          applySet(await read(controller.signal))
        }catch(error){failed(error)}
      }
      choices.push(button)
      dialog.querySelector('code').after(button)
    }
    for(const sample of matching){
      choice('Use '+sample.label+' sample data',async signal=>{
        const response=await fetch('/samples/'+sample.id+'.json',{
          signal,credentials:'omit',mode:'same-origin',redirect:'error',referrerPolicy:'no-referrer',
        })
        if(!response.ok)throw Error('The sample data could not be loaded.')
        return {source:await response.text()}
      })
    }
    if(project?.set.has(url))choice('Use PocketSwift.responses.json',()=>project)
    if(choices.length){
      const note=document.createElement('small')
      note.textContent='Local data applies to matching requests for this run only.'
      choices[0].after(note)
    }
    load.hidden=!canFetch
    let controller
    function disable(value){
      for(const control of [load,file,bundled,format,...choices])control.disabled=value
    }
    function applySet({source,set}){
      if(active?.dialog!==dialog)return
      set??=parseResponseSet(source,files)
      if(set.launch)throw Error('Supply launch settings before running, using Display options or --responses.')
      if(!set.has(url))throw Error('This response set has no entry for the current URL.')
      const item=set.read(url)
      responses=set
      onSet?.(source,set.images)
      finish(item.status,item.bytes)
    }
    function finish(status,bytes) {
      if(active?.el!==el || active.dialog!==dialog)return
      remove(el)
      reply(el,status,bytes)
    }
    function failed(error){
      if(active?.dialog!==dialog)return
      status.hidden=false
      status.textContent=error.message||'The browser could not load this response.'
      disable(false)
      file.value=''
    }
    offline.onclick=()=>finish(0)
    skip.onclick=()=>{
      responses={read:()=>({status:0})}
      onSet?.('')
      finish(0)
    }
    dialog.oncancel=event=>{event.preventDefault();finish(0)}
    file.onchange=async()=>{
      const chosen=file.files[0]
      if(!chosen)return
      try {
        disable(true)
        if(format.value==='set'){
          if(chosen.size>responseSetLimit)throw Error('Response sets must be 8 MiB or smaller.')
          applySet({source:await chosen.text()})
        }else{
          if(chosen.size>limit)throw Error(tooLarge)
          finish(200,new Uint8Array(await chosen.arrayBuffer()))
        }
      }catch(error){failed(error)}
    }
    if(canFetch) load.onclick=async()=>{
      controller=new AbortController()
      const timeout=setTimeout(()=>controller.abort(),15000)
      try {
        disable(true)
        status.hidden=false
        status.textContent='Waiting for a response…'
        const response=await fetch(url.href,{
          credentials:'omit',mode:'cors',redirect:'error',cache:'no-store',
          referrerPolicy:'no-referrer',signal:controller.signal
        })
        finish(response.status,await readResponse(response))
      }catch(error){failed(error)}
      finally{clearTimeout(timeout)}
    }
    active={el,dialog,dispose(){
      controller?.abort()
      dialog.close()
      dialog.remove()
    }}
    document.body.append(dialog)
    dialog.showModal()
  }
  return {
    bundleDefaults:responses?.bundleDefaults??[],
    launch:responses?.launch,
    setDisconnected(value){
      disconnected=value
      if(value&&active){
        const {el}=active
        remove(el)
        reply(el,0)
      }
    },
    read(address,finishRead){
      const entry={finishRead}
      queue.set(entry,address)
      queueMicrotask(next)
      return ()=>remove(entry)
    },
    add(el,value) {
      el.hidden=true
      const address=value.slice(value.indexOf('\0')+1)
      if(queue.get(el)===address)return
      remove(el)
      queue.set(el,address)
      queueMicrotask(next)
    },
    remove,
    stop(){
      stopped=true
      responses=undefined
      projectSet=null
      queue.clear()
      active?.dispose()
      active=undefined
    }
  }
}
