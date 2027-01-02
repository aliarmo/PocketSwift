import {targetInfo} from './info.js'
import {validModule} from './project.js'
// Read Xcode's text property list as data. Only known object references
// and relative names already present in the selection participate. Nothing
// here expands build settings, looks up paths on disk or runs build phases.
const list = (v) => Array.isArray(v) ? v.filter(item => typeof item === 'string') : []
function plist(text) {
  const token = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|[{}()=;,]|[^\s{}()=;,"]+/y
  let at = 0, count = 0
  function next(){
    while(at < text.length) {
      token.lastIndex = at
      const t = token.exec(text)?.[0]
      if(!t || ++count > 180000) throw Error('Invalid Xcode metadata')
      at = token.lastIndex
      if(!/^(?:\s|\/\/|\/\*)/.test(t)) return t
    }
    throw Error('Unexpected end of Xcode metadata')
  }
  const name = t => t[0] === '"' ? t.slice(1,-1).replace(/\\(["\\])/g, '$1') : t
  function value(t, depth){
    if(depth > 32) throw Error('Xcode metadata too deeply nested')
    if(t === '{'){
      const dict = Object.create(null)
      for(let k = next(); k !== '}'; k = next()){
        if(next() !== '=') throw Error('Expected property')
        dict[name(k)] = value(next(),depth+1)
        if(next() !== ';') throw Error('Expected semicolon')
      }
      return dict
    }
    if(t === '('){
      const a = []
      for(let el = next(); el !== ')'; el = next()){
        a.push(value(el,depth+1))
        const sep = next()
        if(sep === ')') break
        if(sep !== ',') throw Error('Expected comma')
      }
      return a
    }
    return name(t)
  }
  return value(next(),0)
}

export function relative(base, path = '') {
  if(typeof path !== 'string' || /^(?:\/|\$)|\\|\0/.test(path)) return null
  const parts = base ? base.split('/') : []
  for(const part of path.split('/')) {
    if(!part || part === '.') continue
    if(part === '..'){
      if(!parts.length) return null
      parts.pop()
    } else parts.push(part)
  }
  const suffix = parts.join('/')
  return suffix.length <= 2048 ? suffix : null
}
const supportsPhone = (settings) => {
  const platforms = settings?.SUPPORTED_PLATFORMS
  if(platforms && !String(platforms).includes('$')) return /\biphone(os|simulator)\b/.test(platforms)
  const sdk = settings?.SDKROOT
  return !sdk || /^iphone(os|simulator)|^\$/.test(sdk)
}
// The app and a vendored Pods project use the same path resolution. Return
// only IDs and paths from the plist, never handles or path lookups on disk.
export function projectGraph(path,source) {
  const {objects,rootObject} = plist(source)
  const project = objects?.[rootObject]
  if(project?.isa !== 'PBXProject') return
  const base = relative(path.split('/').slice(0,-2).join('/'),project.projectDirPath)
  if(base == null) return
  const paths = new Map()
  let visits = 0
  function visit(id,parent,depth){
    if(++visits > 20000 || depth>64) throw Error('Too many Xcode groups')
    const obj = objects[id]
    if(!obj || paths.has(id)) return
    const tree = obj.sourceTree ?? '<group>'
    if(tree !== '<group>' && tree !== 'SOURCE_ROOT') return
    const item = relative(tree === 'SOURCE_ROOT' ? base : parent,obj.path)
    if(item==null) return
    paths.set(id,item)
    for(const child of list(obj.children)) visit(child,item,depth+1)
  }
  visit(project.mainGroup,base,0)
  const configs = (o) => list(objects[o.buildConfigurationList]?.buildConfigurations)
    .map(id => objects[id]).filter(Boolean)
  return {objects,project,base,paths,configs}
}
const appProduct='com.apple.product-type.application'
const extensionProduct='com.apple.product-type.app-extension'
const sourceProduct=/^com\.apple\.product-type\.(?:framework(?:\.static)?|library\.(?:static|dynamic))$/
const iosFile=build=>build && (!build.platformFilter||build.platformFilter==='ios') &&
  (!list(build.platformFilters).length||list(build.platformFilters).includes('ios'))

// Recognize Xcode's built-in module name defaults, never evaluate arbitrary
// substitutions or forward project build settings to swiftc.
function sourceModule(target,settings){
  let value=settings?.PRODUCT_MODULE_NAME
  if(value==null || /^\$\(PRODUCT_NAME(?::c99extidentifier)?\)$/.test(value))
    value=settings?.PRODUCT_NAME
  if(value==null || /^\$\(TARGET_NAME(?::c99extidentifier)?\)$/.test(value))
    value=target.name
  if(typeof value!=='string' || !/^[\w .-]{1,64}$/.test(value))return
  return value.replace(/[ .-]/g,'_')
}
function selectedTarget(target) {
  if(!target.resolveLibraries)return target
  const libraries=target.resolveLibraries()
  if(!libraries.length)return target
  const all=[target,...libraries]
  return {
    ...target,
    products:all.flatMap(t=>t.products),
    remotes:all.flatMap(t=>t.remotes),
    includes:path=>all.some(t=>t.includes(path)),
    // Xcode permits the same source to belong to multiple targets. Keep
    // those independent copies when recreating the Swift module boundary.
    modulesFor:path=>all.filter(t=>t.includes(path)).map(t=>t.module),
  }
}
// Keep literal SDK and language settings, never compiler arguments or signing material.
// Includes are relative to an already imported file, never a host path.
export function xcconfig(source){
  const records=[]
  for(const raw of source.replace(/\/\*[\s\S]*?(?:\*\/|$)/g,'').split(/\r?\n/)){
    const line=raw.split('//',1)[0].trim()
    const include=/^#include\??\s+"([^"$\\]+\.xcconfig)"$/.exec(line)
    if(include){records.push({include:include[1]});continue}
    const item=/^(IPHONEOS_DEPLOYMENT_TARGET|SWIFT_DEFAULT_ACTOR_ISOLATION|SWIFT_VERSION)\s*(?:\[sdk=iphonesimulator\*\])?\s*=\s*("?)\s*([\w.]+)\2$/.exec(line)
    if(item && (item[1]==='IPHONEOS_DEPLOYMENT_TARGET'?/^[1-9]\d(?:\.\d{1,2}){0,2}$/:
        item[1]==='SWIFT_VERSION'?/^[56](?:\.0)?$/:/^(?:MainActor|nonisolated)$/).test(item[3]))
      records.push({name:item[1],value:item[3]})
  }
  return records
}
function readTargets(path,source,configsByPath) {
  const graph=projectGraph(path,source)
  if(!graph)return []
  const {objects,project,base,paths,configs}=graph
  const parsed=new Map()
  function settingsFor(config){
    if(!config)return {}
    if(parsed.has(config))return parsed.get(config)
    const values={},visited=new Set()
    function apply(path){
      if(!path||visited.size>=32||visited.has(path))return
      visited.add(path)
      for(const record of configsByPath.get(path)??[]){
        if(record.include)apply(relative(path.split('/').slice(0,-1).join('/'),record.include))
        else values[record.name]=record.value
      }
    }
    apply(paths.get(config.baseConfigurationReference))
    const settings={...values,...config.buildSettings}
    parsed.set(config,settings)
    return settings
  }
  let visits=0
  // Some projects add a local package as a wrapper file in the navigator.
  // In that format product dependencies have no package ID. Only consider
  // folders that are actually referenced by this project, never the host.
  const wrappers=[]
  for(const [id,folder] of paths){
    const ref=objects[id]
    if(ref?.isa==='PBXFileReference'&&['wrapper','wrapper.swift-package','wrapper.swiftPackage'].includes(ref.lastKnownFileType??ref.explicitFileType))
      wrappers.push(folder)
  }
  const parentConfigs = configs(project)
  const result = []
  const libraries=new Map(),productsByRef=new Map(),extensions=new Map()
  for(const id of new Set(list(project.targets))){
    const target = objects[id]
    if(target?.isa!=='PBXNativeTarget'||(target.productType!==appProduct&&target.productType!==extensionProduct&&!sourceProduct.test(target.productType)))continue
    const settings = configs(target)
    const candidates = (settings.length ? settings : parentConfigs).map(c=>({
      name:c.name, values:{
        ...settingsFor(parentConfigs.find(pc=>pc.name===c.name)),
        ...settingsFor(c)
      }
    })).filter(c=>supportsPhone(c.values))
    if((settings.length || parentConfigs.length) && !candidates.length) continue
    const settingsForApp=(candidates.find(c=>c.name==='Debug') ?? candidates[0])?.values
    const mainActor=settingsForApp?.SWIFT_DEFAULT_ACTOR_ISOLATION==='MainActor'
    const swift6=/^6(?:\.0)?$/.test(settingsForApp?.SWIFT_VERSION)
    const info=targetInfo(target.name,settingsForApp)
    const version = settingsForApp?.IPHONEOS_DEPLOYMENT_TARGET
    // Preserve only a literal deployment version. Never forward a setting
    // expression or any project-provided argument to the compiler.
    const minimumIOS = typeof version==='string' && /^[1-9]\d(?:\.\d{1,2}){0,2}$/.test(version)
      && parseFloat(version)>17 ? version.includes('.') ? version : version+'.0' : undefined
    const entries = new Set(), folders = new Map(), copied = new Set()
    const dependencies=new Set(),references=new Set()
    for(const edge of list(target.dependencies)){
      if(++visits>60000)throw Error('Too many Xcode dependencies')
      const dep=objects[edge]
      if(iosFile(dep)&&typeof dep.target==='string')dependencies.add(dep.target)
    }
    const packageIDs=new Set(list(target.packageProductDependencies))
    for(const phaseID of list(target.buildPhases)){
      const phase = objects[phaseID]
      if(phase?.isa==='PBXFrameworksBuildPhase'){
        for(const file of list(phase.files)){
          if(++visits>60000)throw Error('Too many Xcode references')
          const build=objects[file]
          if(!iosFile(build))continue
          if(typeof build.fileRef==='string')references.add(build.fileRef)
          const dep=build.productRef
          if(typeof dep==='string')packageIDs.add(dep)
        }
      }
      if(!['PBXSourcesBuildPhase','PBXResourcesBuildPhase'].includes(phase?.isa)) continue
      for(const buildID of list(phase.files)){
        if(++visits > 60000) throw Error('Too many Xcode references')
        const build = objects[buildID]
        const ref = build?.fileRef
        const file = paths.get(ref)
        if(!file || !iosFile(build))continue
        entries.add(file)
        if(phase.isa==='PBXResourcesBuildPhase'&&
          (objects[ref]?.lastKnownFileType??objects[ref]?.explicitFileType)==='folder'){
          copied.add(file)
          folders.set(file,new Set())
        }
        if(objects[ref]?.isa==='PBXVariantGroup'){
          for(const child of list(objects[ref].children)){
            if(paths.has(child)) entries.add(paths.get(child))
          }
        }
        if(/\.(?:xcassets|scnassets|xcdatamodeld?)$/.test(file) || objects[ref]?.lastKnownFileType === 'folder') folders.set(file,new Set())
      }
    }
    for(const groupID of list(target.fileSystemSynchronizedGroups)){
      const dir = paths.get(groupID)
      if(dir==null) continue
      const excluded = new Set()
      for(const exception of list(objects[groupID]?.exceptions)){
        const rule = objects[exception]
        if(rule?.target === id || (rule?.buildPhase && list(target.buildPhases).includes(rule.buildPhase))) {
          for(const item of list(rule.membershipExceptions)) excluded.add(relative(dir,item))
        }
      }
      folders.set(dir,excluded)
    }
    if(!folders.size && !entries.size) continue
    const includes = (file) => {
      if(entries.has(file)) return true
      let name = file
      const parts = []
      while(true){
        parts.push(name)
        const omit = folders.get(name)
        if(omit && !parts.some(part=>omit.has(part))) return true
        if(!name) return false
        name = name.slice(0,Math.max(0,name.lastIndexOf('/')))
      }
    }
    const products=[],remotes=[]
    for(const key of packageIDs){
      const dep=objects[key]
      if(dep?.isa!=='XCSwiftPackageProductDependency'||typeof dep.productName!=='string')continue
      const roots=dep.package?[]:wrappers.slice()
      for(const packageID of dep.package?[dep.package]:list(project.packageReferences)){
        const ref=objects[packageID]
        if(dep.package&&ref?.isa==='XCRemoteSwiftPackageReference'&&typeof ref.repositoryURL==='string')
          remotes.push({product:dep.productName,url:ref.repositoryURL,...(ref.requirement&&{requirement:ref.requirement})})
        if(ref?.isa!=='XCLocalSwiftPackageReference'||typeof ref.relativePath!=='string')continue
        const root=relative(base,ref.relativePath)
        if(root!=null)roots.push(root)
      }
      if(roots.length)products.push({name:dep.productName,roots:[...new Set(roots)]})
    }
    const lockfile=path.slice(0,-'project.pbxproj'.length)+'project.xcworkspace/xcshareddata/swiftpm/Package.resolved'
    const configurations=settings.map(c=>paths.get(c.baseConfigurationReference)).filter(Boolean)
    // A blue folder reference is a single resource. Xcode copies its whole
    // hierarchy, whereas ordinary group names do not form bundle paths.
    const bundlePath=file=>{
      for(let i=file.indexOf('/');i>=0;i=file.indexOf('/',i+1)){
        if(copied.has(file.slice(0,i)))return file.slice(file.lastIndexOf('/',i-1)+1)
      }
    }
    const details={name:String(target.name || id),project:path.split('/').at(-2),includes,bundlePath,
      resourceReference:file=>entries.has(file),minimumIOS,mainActor,swift6,info,products,remotes,lockfile,configurations}
    const links={dependencies,references}
    if(target.productType===appProduct){
      result.push({...details,resolveLibraries:()=>linked(links),
        linkedExtensions:()=>[...dependencies].map(id=>extensions.get(id)).filter(Boolean)})
    }else if(target.productType===extensionProduct){
      extensions.set(id,details)
    }else{
      libraries.set(id,{...details,...links,module:sourceModule(target,settingsForApp)})
      if(typeof target.productReference==='string')productsByRef.set(target.productReference,id)
    }
  }
  function linked(root){
    const found=new Map(),stack=new Set(),names=new Set()
    function follow({dependencies,references}){
      const ids=new Set(dependencies)
      for(const ref of references)ids.add(productsByRef.get(ref))
      for(const id of ids){
        const lib=libraries.get(id)
        if(!lib||found.has(id))continue
        if(stack.has(id))throw Error('Circular Xcode library dependency involving '+lib.name+'.')
        if(names.size>=24)throw Error('Use up to 24 local Swift libraries.')
        if(!validModule(lib.module))throw Error('Unsupported Xcode Swift module name for '+lib.name+'.')
        if(names.has(lib.module.toLowerCase()))throw Error('Duplicate Xcode module '+lib.module+'.')
        names.add(lib.module.toLowerCase())
        stack.add(id)
        follow(lib)
        stack.delete(id)
        found.set(id,lib)
      }
    }
    follow(root)
    return [...found.values()]
  }
  return result
}

const yamlFile=name=>/(?:^|\/)project\.ya?ml$/.test(name)
export const projectFile = name => /(?:^|\/)[^/]+\.xcodeproj\/project\.pbxproj$/.test(name)||yamlFile(name)

// Several sibling .xcodeproj files may reuse both the target and project
// names. Offer the shortest identifying path suffix to the UI and CLI.
// The actual target name and its original file membership stay unchanged.
function namedChoices(choices,roots){
  const repeated=new Map()
  for(const choice of choices){
    const group=repeated.get(choice.name)??[]
    group.push(choice)
    repeated.set(choice.name,group)
  }
  const taken=new Set(repeated.keys())
  const labels=new Map()
  for(const [name,group] of repeated){
    if(group.length===1)continue
    const sameProject=group.every(c=>c.project===group[0].project)
    const paths=group.map(c=>{
      const path=(roots.get(c)??c.path??'').split('/').filter(Boolean)
      if(!sameProject||!path.length)path.push(c.project?.replace(/\.xcodeproj$/,'')||'App')
      return path
    })
    const depth=Math.max(...paths.map(path=>path.length))
    let candidates
    for(let d=1;d<=depth;d++){
      candidates=paths.map(parts=>parts.slice(-d).join('/')+'/'+name)
      if(new Set(candidates).size===group.length)break
    }
    group.forEach((c,i)=>{
      const base=candidates[i]
      let label=base,n=1
      while(taken.has(label))label=base+' ('+(++n)+')'
      labels.set(c,label)
      taken.add(label)
    })
  }
  return choices.map(c=>labels.has(c)?{...c,name:labels.get(c)}:c)
}
export async function targetFilter(projects,choose,packageTargets,configsByPath=new Map()) {
  const choices = []
  const roots=new Map()
  for(const [path,source] of projects) {
    if(yamlFile(path))continue
    try {
      for(const option of readTargets(path,source,configsByPath)){
        roots.set(option,path.split('/').slice(0,-2).join('/'))
        choices.push(option)
      }
    } catch {
      // Older exports sometimes contain a placeholder, binary or truncated
      // project. Preserve the standalone Swift folder import in this case.
    }
  }
  if(!choices.length){
    for(const [path,source] of projects){
      if(!yamlFile(path))continue
      const {specTargets}=await import('./spec.js')
      for(const option of specTargets(path,source,relative)){
        roots.set(option,path.split('/').slice(0,-1).join('/'))
        choices.push(option)
      }
    }
  }
  if(!choices.length && packageTargets)choices.push(...await packageTargets())
  if(!choices.length) {
    if(typeof choose === 'string') throw Error('No Xcode or Swift package app targets found.')
    return {includes:()=>true}
  }
  if(choices.length === 1 && !choose) return selectedTarget(choices[0])
  const options=namedChoices(choices,roots)
  const index = typeof choose === 'function' ? choices.length === 1 ? 0 : await choose(options)
    : options.findIndex(t => t.name === choose)
  if(index === -1 && typeof choose === 'function') throw new DOMException('Cancelled','AbortError')
  if(!choices[index]) throw Error('Choose an iOS app target from '+options.map(t=>t.name).join(', ')+'.')
  return selectedTarget(choices[index])
}
