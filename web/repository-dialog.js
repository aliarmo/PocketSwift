import {parseRepository,commitURL} from './repository.js'
import {archiveBudget} from './package-pins.js'
import {highlights} from './highlights.js'

const find=id=>document.getElementById(id)

// A shared link may prefill a field. Only the explicit import action can
// start a request. A downloaded archive goes through the local ZIP loader.
export function repositoryPicker(open,projects=[]) {
  const dialog=find('openProject')
  const input=find('repositoryURL')
  const download=find('downloadRepository')
  const status=find('repositoryStatus')
  const tested=find('testedProject')
  const controls=[input,download,tested,find('chooseFiles'),find('chooseFolder'),find('choosePackage')]
  const catalog=new Map()
  if(projects.length){
    tested.hidden=false
    tested.add(new Option('Choose from '+projects.length+' tested SwiftUI projects…',''))
    const ranked=new Map([...highlights.keys()].map((name,i)=>[name,i]))
    for(const featured of [true,false]){
      const group=document.createElement('optgroup')
      group.label=featured?'Start here':'More projects'
      const rows=projects.filter(p=>highlights.has(p.repo)===featured).sort((a,b)=>featured?
        ranked.get(a.repo)-ranked.get(b.repo):a.repo.localeCompare(b.repo))
      for(const project of rows){
        const {repo,commit,swift}=project
        const url=commitURL(repo,commit)
        catalog.set(url,project)
        const name=highlights.get(repo)?.[0]??repo
        group.append(new Option(name+' · '+swift+' Swift files',url))
      }
      if(rows.length)tested.append(group)
    }
  }
  let active
  function message(value,failed=false){
    status.textContent=value
    status.toggleAttribute('data-error',failed)
    input.setAttribute('aria-invalid',String(failed))
  }
  function loading(busy){
    for(const control of controls)control.disabled=busy
    find('repositoryForm').setAttribute('aria-busy',String(busy))
  }
  dialog.addEventListener('close',()=>{
    active?.abort()
    active=undefined
    loading(false)
    message('')
  })
  async function submit(){
    if(active||!dialog.open)return
    const controller=new AbortController()
    active=controller
    const source=input.value.trim()
    let archive,origin
    try{
      const {repo,ref,commit}=parseRepository(source)
      loading(true)
      message('Downloading '+repo+' at '+ref+'…')
      const response=await fetch('/repository-source',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({input:source}),signal:controller.signal,
      })
      if(!response.ok)throw Error((await response.text()).slice(0,500)||'Could not download the project.')
      const revision=response.headers.get('X-PocketSwift-Revision')
      const url=commitURL(repo,revision)
      if(commit&&revision!==ref)throw Error('The source revision does not match the requested commit.')
      const blob=await response.blob()
      if(blob.size>archiveBudget)throw Error('ZIP exceeds 64 MiB.')
      archive=new File([blob],repo.split('/')[1]+'.zip')
      origin={repo,revision,url}
    }catch(error){
      if(dialog.open&&active===controller)message(error.message,true)
    }finally{
      if(active===controller){
        active=undefined
        loading(false)
      }
    }
    if(!archive||controller.signal.aborted||!dialog.open)return
    dialog.close()
    await open([archive],origin)
  }
  find('repositoryForm').hidden=false
  function describe(url){
    try{
      const pin=parseRepository(url)
      if(pin.commit)url=commitURL(pin.repo,pin.ref)
    }catch{ /* Invalid or incomplete input gets a diagnostic on submit. */ }
    const project=catalog.get(url)
    tested.value=project?url:''
    if(!project)return message('')
    const {repo,commit,target,packages}=project
    message([repo+' · '+commit.slice(0,7),target&&'Select '+target+'.',
      packages&&'Review '+packages+' package '+(packages===1?'source.':'sources.'),
      highlights.get(repo)?.[1]].filter(Boolean).join(' '))
  }
  tested.onchange=()=>{
    input.value=tested.value
    describe(input.value)
    if(!input.value)input.focus()
  }
  input.oninput=()=>describe(input.value.trim())
  input.onkeydown=event=>{
    if(event.key==='Enter'&&!event.isComposing){
      event.preventDefault()
      submit()
    }
  }
  download.onclick=submit
  return source=>{
    input.value=source
    describe(source)
    dialog.showModal()
    input.focus()
  }
}
