import {swiftCode} from './lex.js'
import {demoKey,launchValues} from './launch-values.js'

// Surface raw strings from a simple String enum parsing an environment
// value. Never evaluate Swift, schemes, .env files or build settings.
function choices(source,code,offset){
  const before=code.slice(Math.max(0,offset-4096),offset)
  const decl=[...before.matchAll(/\benum\s+[\p{L}_][\p{L}\p{N}_]*\s*:\s*String\b[^{}]{0,150}\{/gu)].at(-1)
  if(!decl)return []
  const tail=code.slice(offset,offset+240)
  if(!/\b(?:Self\s*\(|Self\s*\.\s*init|rawValue\s*:)/.test(tail))return []
  const start=offset-before.length+decl.index+decl[0].length
  const values=[]
  let depth=1
  for(let i=start;i<offset;i++){
    if(code[i]==='{')depth++
    if(code[i]==='}'&&!--depth)return []
  }
  const body=code.slice(start,offset)
  for(const match of body.matchAll(/^\s*case[ \t]+(\w+)(?=[ \t]*[=,\n\r]|$)/gm)){
    const at=start+match.index+match[0].length
    const rest=source.slice(at,at+160)
    const raw=rest.match(/^[ \t]*=[ \t]*"([-\w. ]{1,100})"/)?.[1]
    if(raw||!/^\s*=/.test(rest))values.push(raw??match[1])
    if(values.length>=32)break
  }
  return values
}
export function discoverLaunch(files){
  const keys=new Map(),args=new Set()
  let link=false
  for(const file of files){
    if(!file.name.endsWith('.swift')||file.module)continue
    const {source}=file
    if(!/\benvironment\s*\[|\barguments\b|onOpenURL|onContinueUserActivity/.test(source))continue
    const code=swiftCode(source)
    if(/\b(?:onOpenURL|onContinueUserActivity)\s*[({]/.test(code))link=true
    for(const match of source.matchAll(/\benvironment\s*\[\s*"([A-Z][A-Z0-9_]{1,63})"\s*\]/g)){
      const key=match[1]
      if(!code.startsWith('environment',match.index)||!demoKey(key)||keys.size>=16||keys.get(key)?.length)continue
      keys.set(key,choices(source,code,match.index))
    }
    for(const match of source.matchAll(/\barguments\s*\.\s*contains\s*\(\s*"([-\w.]{1,80})"\s*\)/g)){
      if(args.size<24&&code.startsWith('arguments',match.index))args.add(match[1])
    }
  }
  return {keys:[...keys],args:[...args],link}
}

export function launchControls(root,apply){
  const list=root.querySelector('.launch-fields')
  const status=root.querySelector('[role=status]')
  const inputs=new Map(),flags=new Map()
  let current,key,shape,url
  function add(label,control){
    const row=document.createElement('label'),text=document.createElement('span')
    text.textContent=label
    row.append(text,control)
    list.append(row)
    return control
  }
  function field(label,limit){
    const input=document.createElement('input')
    input.type='text'
    input.autocomplete='off'
    input.spellcheck=false
    input.maxLength=limit
    return add(label,input)
  }
  function read(){
    if(root.hidden)return
    return launchValues({
      environment:Object.fromEntries([...inputs].filter(([,c])=>c.value).map(([k,c])=>[k,c.value])),
      arguments:[...flags].filter(([,c])=>c.checked).map(([v])=>v),
      url:url?.value.trim()
    })
  }
  function reset(){
    for(const control of inputs.values())control.value=''
    for(const flag of flags.values())flag.checked=false
    if(url)url.value=''
    status.textContent=''
  }
  root.querySelector('[data-reset]').onclick=reset
  root.querySelector('[data-apply]').onclick=()=>{
    try{read()}catch(error){status.textContent=error.message;return}
    status.textContent=''
    apply()
  }
  function refresh(project,selection){
    const options=discoverLaunch(project)
    const id=JSON.stringify(options)
    if(project===current && selection===key && id===shape)return
    current=project
    key=selection
    shape=id
    inputs.clear()
    flags.clear()
    list.replaceChildren()
    status.textContent=''
    url=undefined
    root.open=false
    const {keys,args,link}=options
    root.hidden=!(link || keys.length || args.length)
    for(const [name,items] of keys){
      let control
      if(items.length){
        control=add(name,document.createElement('select'))
        control.append(new Option('App default',''),...items.map(v=>new Option(v,v)))
      }else control=field(name,128)
      inputs.set(name,control)
    }
    for(const arg of args){
      const flag=add(arg,document.createElement('input'))
      flag.type='checkbox'
      flags.set(arg,flag)
    }
    if(link){
      url=field('Launch URL',1024)
      url.placeholder='sample://item/3'
    }
  }
  return {refresh,read}
}
