import {inspectFile,inspectProject} from './compatibility.js'
import {platformSource} from './platform.js'
import {findPreviews,swiftCode,withoutPreviews} from './swift.js'
import {bundleFile,fileLabel} from './project.js'
import {appInfo} from './info.js'
import {declaredPreviews,viewKey} from './view-targets.js'

// Only used on explicit request. Index file-scope declarations and extension
// members once. The Swift compiler still decides whether a candidate builds.
const words = /[\p{L}_][\p{L}\p{N}_]*/gu
const tokens = /[{}.;]|[\p{L}_][\p{L}\p{N}_]*/gu
const declarations = /^(?:struct|enum|class|actor|protocol|typealias|func|let|var)$/
const entry = /@(?:main|UIApplicationMain)\b|\bUIApplicationMain\s*\(/
function register(table, name, file) {
  if (!table.has(name)) table.set(name, new Set())
  table.get(name).add(file)
}
function declarationsOf(code, file, globals, members, types, initializers) {
  let depth=0, extending='', hidden=false, previous=''
  for (const token of code.matchAll(tokens)){
    const word=token[0]
    if(word==='{') depth++
    if(word==='}'){
      if(--depth===0)extending=''
      hidden=false
    }
    if(depth>1 || (depth===1 && !extending))continue
    if(word==='private'||word==='fileprivate')hidden=true
    if(!depth && previous==='extension' && !hidden)extending=word
    if(depth===1&&extending&&word==='init'&&!hidden&&previous!=='.'){
      const label=/^init[?!]?\s*\(\s*([\p{L}_][\p{L}\p{N}_]*)/u.exec(code.slice(token.index,token.index+180))?.[1]
      if(label&&label!=='_'){
        if(!initializers.has(extending))initializers.set(extending,new Map())
        register(initializers.get(extending),label,file)
      }
    }
    if(declarations.test(previous)){
      if(!hidden && !declarations.test(word) && !/^[{}.;]$/.test(word)){
        if(depth)register(members,word,{file,owner:extending})
        else{
          register(globals,word,file)
          if(/^(?:struct|class|actor|enum)$/.test(previous))register(types,word,file)
        }
      }
      hidden=false
    }
    if(word===';'||word==='{'||word==='}')hidden=false
    previous=word
  }
}
function references(code, globals, members, types, initializers, edges, conditional) {
  for(const match of code.matchAll(words)){
    const name=match[0]
    const constructors=initializers.get(name)
    if(constructors){
      const suffix=match.index+name.length
      const label=/^\s*(?:\.\s*init\s*)?\(\s*([\p{L}_][\p{L}\p{N}_]*)\s*:/u.exec(code.slice(suffix,suffix+180))?.[1]
      for(const file of constructors.get(label)??[])edges.add(file)
    }
    if(code[match.index-1]!=='.'){
      for(const file of globals.get(name)??[])edges.add(file)
      continue
    }
    const extensions=members.get(name)
    if(!extensions)continue
    const environment=/\bEnvironment\s*\(\s*\\\s*$/.test(code.slice(Math.max(0,match.index-64),match.index-1))
    for(const {file,owner} of extensions){
      if(environment&&owner!=='EnvironmentValues')continue
      // A property like .shared or .title on an unrelated application type
      // cannot pull that type (and its packages) into a standalone preview.
      // Follow the extension only once its owning type is itself reachable.
      const bases=types.get(owner)
      if(bases)for(const base of bases)register(conditional,file,base)
      else edges.add(file)
    }
  }
}
export function independentPreviews(files, report=inspectProject(files),{infer=false}={}){
  const unavailable = new Set(report.missing.flatMap(m=>m.uses.map(u=>u.file)))
  const modules=new Set(report.modules)
  const info=appInfo(files)
  const globals=new Map(),members=new Map(),types=new Map(),libraries=new Map(),sources=new Map()
  const initializers=new Map()
  const choices=[]
  for (const file of files){
    if(!file.name.endsWith('.swift'))continue
    if(file.module)register(libraries,file.module,file)
    const blocked=unavailable.has(fileLabel(file))
    const {imports}=inspectFile(file,modules)
    const edges=new Set()
    const unit={file,blocked,edges,conditional:new Map(),code:'',imports}
    sources.set(file,unit)
    if(file.module||file.activity==='widget')continue
    try {
      const masked=swiftCode(file.source)
      const active=platformSource(masked,masked,modules)
      unit.blocked ||= entry.test(active)
      unit.code=withoutPreviews(active)
      declarationsOf(unit.code,file,globals,members,types,initializers)
      if(!unit.blocked && active.includes('#Preview')){
        choices.push(...findPreviews([file],modules))
      }
      if(infer&&!unit.blocked)choices.push(...declaredPreviews(file,unit.code))
    } catch {
      // One unfinished macro while typing must not hide all other previews.
      unit.blocked=true
    }
  }
  if(!choices.length)return []
  for(const {file,code,edges,conditional,imports} of sources.values()){
    if(!file.module)references(code,globals,members,types,initializers,edges,conditional)
    for(const {name} of imports)for(const other of libraries.get(name)??[])edges.add(other)
  }
  const result=[],referencesByFile=new Map()
  const resources=files.filter(f=>!f.module&&bundleFile(f.name))
    .map(f=>[f,f.name.replace(/\.[^.]+$/,'')])
  for(const {file,key,title,body,kind} of choices){
    const selected=new Set([file])
    const deferred=new Map(),conditional=new Map()
    function follow(conditions){
      for(const [extension,bases] of conditions){
        if(selected.has(extension))continue
        for(const base of bases){
          if(selected.has(base)){selected.add(extension);break}
          register(deferred,base,extension)
        }
      }
    }
    references(swiftCode(body),globals,members,types,initializers,selected,conditional)
    follow(conditional)
    let blocked=false
    const includedModules=new Set()
    // Set iteration visits additions, so cycles terminate without recursion.
    for(const item of selected){
      const unit=sources.get(item)
      if(unit.blocked){blocked=true;break}
      if(item.module)includedModules.add(item.module)
      for(const dependency of unit.edges)selected.add(dependency)
      for(const extra of deferred.get(item)??[])selected.add(extra)
      follow(unit.conditional)
    }
    if(blocked)continue
    const used=new Set()
    for(const item of selected){
      if(!referencesByFile.has(item))
        referencesByFile.set(item,resources.filter(([,name])=>item.source.includes(name)).map(([f])=>f))
      for(const resource of referencesByFile.get(item))used.add(resource)
    }
    const subset=[file]
    for(const other of files){
      if(file===other)continue
      if(other.name.endsWith('.swift')){
        if(selected.has(other))subset.push(other)
      }else if(other.module ? includedModules.has(other.module)
        : !bundleFile(other.name) || used.has(other)) {
        subset.push(other)
      }
    }
    if(info&&!appInfo(subset))subset[0]={...subset[0],info}
    result.push({key,title,file:file.name,files:subset,swift:selected.size,kind:kind??'macro'})
  }
  if(infer){
    // Prefer smaller dependency closures. For equal cost, honor the author's
    // explicit preview over an inferred initializer. Sort independent of locale.
    const rank={macro:0,provider:1,view:2}
    result.sort((a,b)=>a.swift-b.swift||rank[a.kind]-rank[b.kind]||
      (a.key<b.key?-1:a.key>b.key?1:0))
  }
  return result
}

export function chooseComponent(files, name) {
  const options=independentPreviews(files,undefined,{infer:viewKey.test(name)})
  const choice=options.find(o=>o.key===name || o.file===name)
  if(!choice)throw Error('No independent preview for '+name+
    (options.length?'. Available previews include '+options.slice(0,12).map(o=>o.key).join(', '):'.'))
  return choice
}
