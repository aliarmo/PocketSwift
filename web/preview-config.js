import {parseResponseSet} from './response-set.js'

// A project may deliberately omit the local API configuration from Git.
// Match a declared resource and the same service in the Swift sources.
// Do not execute any app code or send source text to find a match.
export function missingConfig(files,samples=[]){
  const candidates=samples.filter(s=>s.preflight?.length)
  if(!candidates.length)return
  const sources=files.filter(f=>!f.module&&f.name.endsWith('.swift'))
  const provided=new Set(files.filter(f=>!f.module).map(f=>f.name.toLowerCase()))
  for(const item of candidates){
    const names=item.preflight.filter(name=>!provided.has(name.toLowerCase())&&
      sources.some(f=>f.source.includes('"'+name.slice(0,-6)+'"')&&f.source.includes('"plist"')&&/\bBundle\s*\.\s*main/.test(f.source)))
    if(!names.length)continue
    const origins=new Set(item.addresses.map(url=>new URL(url).origin+'/'))
    if(sources.some(f=>[...origins].some(origin=>f.source.includes(origin))))return {...item,names}
  }
}

export async function choosePreviewConfig(files,samples){
  const sample=missingConfig(files,samples)
  if(!sample)return
  const dialog=document.createElement('dialog')
  dialog.className='preview-request preview-config'
  dialog.setAttribute('aria-label','Missing app configuration')
  dialog.innerHTML='<h3>Missing app configuration</h3><code></code>'+
    '<p>This project expects a file that is missing from the selected target. Try the app offline with a temporary placeholder and local responses. Your project and Xcode export stay unchanged.</p>'+
    '<button class="sample-response"></button><div class="actions"><button>Run without sample data</button></div>'
  dialog.querySelector('code').textContent=sample.names.join(', ')
  const [choose,skip]=dialog.querySelectorAll('button')
  choose.textContent='Use '+sample.label+' sample data'
  choose.onclick=()=>dialog.close('use')
  skip.onclick=()=>dialog.close('skip')
  document.body.append(dialog)
  try{
    await new Promise(resolve=>{
      dialog.onclose=resolve
      dialog.showModal()
    })
    if(dialog.returnValue!=='use')return
    const result=await fetch('/samples/'+sample.id+'.json',{credentials:'omit',redirect:'error'})
    if(!result.ok)throw Error('The local preview configuration could not be loaded.')
    const source=await result.text()
    const {bundleDefaults}=parseResponseSet(source)
    if(!sample.names.every(name=>bundleDefaults.some(([file])=>file===name)))
      throw Error('The sample does not provide the missing configuration.')
    return source
  }finally{dialog.remove()}
}
