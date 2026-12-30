import {projectGraph} from './xcode.js'
import {validModule} from './project.js'

const list=value=>Array.isArray(value)?value.filter(item=>typeof item==='string'):[]
const projectFile='Pods.xcodeproj/project.pbxproj'
export const inPods=path=>/(?:^|\/)Pods(?:\/|$)/.test(path)
export const podMetadata=path=>/(?:^|\/)(?:Podfile\.lock|Pods\/(?:Manifest\.lock|Pods\.xcodeproj\/project\.pbxproj))$/.test(path)

// Only the PODS section is data. In particular Podfile, .podspec, scripts,
// download URLs, compiler settings and user-defined variables are never run.
function lockedNames(text){
  const names=new Map()
  let reading=false
  for(const line of text.split(/\r?\n/)){
    if(!reading){reading=line==='PODS:';continue}
    if(/^\S/.test(line))break
    const match=/^  - ([a-zA-Z0-9_][a-zA-Z0-9_.+-]*)(?:\/[^ ]+)? \(([0-9][^ ()]*)\):?\s*$/.exec(line)
    if(!match)continue
    const [,name,version]=match
    if(names.has(name)&&names.get(name)!==version)throw Error('Conflicting locked versions for '+name+'.')
    names.set(name,version)
  }
  return names
}

// Follow the selected target's CocoaPods base configuration. The aggregate
// target and its dependency edges determine membership, never a filename
// search across all installed Pods (which may include test-only targets).
export function podSelection(app,metadata){
  if(!metadata.size)return
  const roots=new Map()
  for(const path of app.configurations??[]){
    const match=/^((?:.*\/)?Pods\/)Target Support Files\/(Pods-[^/]+)\/([^/]+\.xcconfig)$/i.exec(path)
    if(!match||!match[3].startsWith(match[2]+'.'))continue
    if(roots.has(match[1])&&roots.get(match[1])!==match[2])
      throw Error('Select a target with one CocoaPods configuration.')
    roots.set(match[1],match[2])
  }
  const sources=new Map(),licenses=new Map(),modules=new Set()
  let visits=0
  for(const [root,aggregate] of roots){
    const path=root+projectFile
    const lock=metadata.get(root.slice(0,-'Pods/'.length)+'Podfile.lock')
    const manifest=metadata.get(root+'Manifest.lock')
    const source=metadata.get(path)
    if(!source&&!manifest)continue // Pods not checked in. Report missing imports normally.
    if(!lock||!manifest||!source||lock.replace(/\r\n/g,'\n')!==manifest.replace(/\r\n/g,'\n'))
      throw Error('Include the installed Pods project and a Manifest.lock matching Podfile.lock.')
    const locked=lockedNames(lock)
    const graph=projectGraph(path,source)
    if(!graph||graph.base+'/'!==root)throw Error('Invalid Pods project.')
    const {objects,project,paths,configs}=graph
    const ids=new Set(list(project.targets))
    const targets=[...ids].filter(id=>objects[id]?.name===aggregate)
    if(targets.length!==1)throw Error('Missing or ambiguous Pods target '+aggregate+'.')
    const seen=new Set()
    function link(id,depth){
      if(!ids.has(id)||depth>32)throw Error('Invalid Pods target dependency.')
      if(seen.has(id))return
      seen.add(id)
      const target=objects[id]
      if(!target||!['PBXNativeTarget','PBXAggregateTarget'].includes(target.isa))throw Error('Invalid Pods target.')
      for(const edge of list(target.dependencies)){
        if(++visits>60000)throw Error('Too many Pods references.')
        const dep=objects[edge]
        if(dep?.isa==='PBXTargetDependency'&&typeof dep.target==='string')link(dep.target,depth+1)
      }
      if(depth===0||!['com.apple.product-type.framework','com.apple.product-type.library.static'].includes(target.productType))return
      const name=target.name
      if(!locked.has(name))throw Error('Missing Podfile.lock entry for '+name+'.')
      const folder=root+name+'/'
      const files=new Set()
      for(const key of list(target.buildPhases)){
        const phase=objects[key]
        if(phase?.isa!=='PBXSourcesBuildPhase')continue
        for(const buildID of list(phase.files)){
          if(++visits>60000)throw Error('Too many Pods references.')
          const build=objects[buildID]
          if(build?.isa!=='PBXBuildFile'||(build.platformFilter&&build.platformFilter!=='ios')||
            (list(build.platformFilters).length&&!list(build.platformFilters).includes('ios')))continue
          const path=paths.get(build.fileRef)
          if(!path?.endsWith('.swift'))continue
          if(!path.startsWith(folder)||path.endsWith('/Package.swift'))throw Error('Expected Swift sources inside '+name+'.')
          files.add(path)
        }
      }
      if(!files.size)return
      const settings=configs(target).map(c=>c.buildSettings??{})
      const names=new Set((settings.length?settings:[{}]).map(c=>c.PRODUCT_MODULE_NAME??c.PRODUCT_NAME??name))
      const module=[...names][0]
      if(names.size!==1||!validModule(module))throw Error('Unsupported Swift module name for '+name+'.')
      if(modules.has(module))throw Error('Duplicate Pods module '+module+'.')
      modules.add(module)
      for(const path of files)sources.set(path,module)
      licenses.set(folder,module)
    }
    link(targets[0],0)
  }
  if(!sources.size)return
  const missing=new Set(sources.keys())
  return {
    includes:path=>sources.has(path),
    moduleFor(path){missing.delete(path);return sources.get(path)},
    licenseFor(path){
      const parent=path.slice(0,path.lastIndexOf('/')+1)
      const module=licenses.get(parent)
      const kind=/^(licen[cs]e|copying|notice|copyright)(?:\.(?:txt|md))?$/i.exec(path.slice(parent.length))?.[1]
      if(module&&kind)return {module,name:kind.toUpperCase()+'-'+module+'.txt'}
    },
    verify(files){
      if(missing.size)throw Error('Incomplete Pods sources. Missing '+[...missing][0]+'.')
      if(files.some(file=>modules.has(file.module)&&!file.name.endsWith('.txt')&&!file.name.endsWith('.swift')) ||
        files.filter(file=>modules.has(file.module)&&file.name.endsWith('.swift')).length!==sources.size)
        throw Error('Conflicting Swift package and Pods modules.')
    },
  }
}
