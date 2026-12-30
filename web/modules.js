// Only inspect literal SwiftPM declarations inside the supplied selection.
// A manifest is never evaluated. Compiler flags, plugins, remote packages,
// executable tools, build scripts and paths on the host are not inputs.
import {swiftCode} from './swift.js'
import {platformSource} from './platform.js'
import {relative} from './xcode.js'
import {bundleFile,validModule,artworkFile,colorFile} from './project.js'
import {languageOf,languagePath,stringCatalog} from './locales.js'
import {validRepository} from './package-pins.js'
import {numericsFile,numericsPin,numericsModule} from './numerics.js'
export const packageFile=path=>/(^|\/)Package\.swift$/.test(path)

function githubRepo(url){
  if(typeof url!=='string')return
  const repo=/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url)?.[1].toLowerCase()
  return validRepository(repo)?repo:undefined
}

// Lockfiles are identifiers only. Support both SwiftPM formats and treat
// duplicate pins as ambiguous. Only a selected product can request a pin.
function resolvedPins(text){
  const revisions=new Map()
  if(!text)return revisions
  let pins
  try{
    const record=JSON.parse(text)
    pins=record.pins??record.object?.pins
  }catch{return revisions}
  if(!Array.isArray(pins)||pins.length>1024)return revisions
  for(const pin of pins){
    const repo=githubRepo(pin?.location??pin?.repositoryURL)
    if(!repo)continue
    const rev=pin.state?.revision
    revisions.set(repo,!revisions.has(repo)&&typeof rev==='string'&&/^[a-f0-9]{40}$/i.test(rev)?rev.toLowerCase():null)
  }
  return revisions
}
// Without a lock, only use an already reviewed revision, or a tagged
// archive matching the exact release or literal lower bound. Never use
// this fallback if a lockfile is present, even an unreadable one.
function reviewedRequirement(library,requirement){
  if(!requirement||typeof requirement!=='object')return false
  switch(requirement.kind){
    case 'revision':return typeof requirement.revision==='string'&&library.revision===requirement.revision.toLowerCase()
    case 'exactVersion':return !!library.version&&library.version===requirement.version
    case 'upToNextMajorVersion':
    case 'upToNextMinorVersion':return !!library.version&&library.version===requirement.minimumVersion
    default:return false
  }
}
export async function lockedLibraries(target,lockfiles,files){
  if(!target.remotes?.length||lockfiles.size&&!lockfiles.has(target.lockfile))return []
  const revisions=resolvedPins(lockfiles.get(target.lockfile))
  const {libraries}=await import('./locked.js')
  const taken=new Set(files.map(f=>f.module))
  const result=[]
  for(const {product,url,requirement} of target.remotes){
    if(taken.has(product))continue
    const repo=githubRepo(url)
    const match=libraries.find(library=>library.module===product&&library.repo.toLowerCase()===repo
      &&(lockfiles.size?library.revision===revisions.get(repo):reviewedRequirement(library,requirement)))
    if(!match)continue
    taken.add(product)
    for(const [name,source] of Object.entries(match.files)){
      const entry={name,source,module:product}
      if(target.minimumIOS&&name.endsWith('.swift'))entry.minimumIOS=target.minimumIOS
      result.push(entry)
    }
  }
  return result
}

// Resolve in rounds: a package's own declarations determine which (if any)
// of the other pins are transitive dependencies. Do not fetch unused pins,
// other targets' dependencies or copies of available offline libraries.
export async function missingCheckouts(app,lockfiles){
  if(!app.remotes?.length||!lockfiles.has(app.lockfile))return []
  const pins=resolvedPins(lockfiles.get(app.lockfile))
  const {libraries}=await import('./locked.js')
  const requests=new Map()
  for(const {product,url} of app.remotes){
    const repo=githubRepo(url)
    const revision=pins.get(repo)
    if(!repo||!revision||!product)continue
    if(libraries.some(lib=>lib.module===product&&lib.repo.toLowerCase()===repo&&lib.revision===revision))continue
    if(!requests.has(repo))requests.set(repo,{repo,revision,products:[]})
    const items=requests.get(repo).products
    if(!items.includes(product))items.push(product)
  }
  return [...requests.values()]
}

const parent=path=>path.split('/').slice(0,-1).join('/')
const at=(root,path)=>root?root+'/'+path:path
const repositoryName=repo=>repo.split('/').at(-1)
export const licensePath=file=>/(?:^|\/)(?:licen[cs]e|copying|notice|copyright)(?:\.(?:txt|md))?$/i.test(file)
// Separate package checkouts before discovering app targets. An attached
// repository may contain its own demo Xcode projects, test apps and locks.
// This is source association, not authentication of a user-provided ZIP.
export function checkoutRoots(manifests,lockfiles,explicit=new Set(),projects=new Map()){
  const roots=new Set(explicit)
  const candidates=new Map()
  function candidate(repo,caller){
    const name=repositoryName(repo)
    if(!candidates.has(name))candidates.set(name,new Set())
    candidates.get(name).add(caller)
  }
  for(const [lock,text] of lockfiles){
    for(const repo of resolvedPins(text).keys())candidate(repo,lock)
  }
  // A missing lockfile must not turn a dependency's sample app into an
  // alternative entry point. A URL alone may exclude such examples, never
  // include the library. The target and its lock are checked separately.
  if(manifests.size>1||projects.size)for(const input of [manifests,projects]){
    for(const [path,source] of input){
      for(const ref of source.matchAll(/(?:url\s*:|repositoryURL\s*=)\s*["']?(https:\/\/github\.com\/[\w.-]+\/[\w.-]+)/ig)){
        const repo=githubRepo(ref[1])
        if(repo)candidate(repo,path)
      }
    }
  }
  for(const manifest of manifests.keys()){
    const root=parent(manifest)
    const match=/^(.+)-([a-f0-9]{40})$/i.exec(root.split('/').at(-1))
    if(match&&[...candidates.get(match[1].toLowerCase())??[]].some(caller=>!contains(root,caller)))roots.add(root)
  }
  return roots
}

function literal(raw){
  return /^\s*"([^"\\\r\n]*)"\s*$/.exec(raw)?.[1]
}
// Split one call or list while ignoring nested calls, comments and string
// contents. Work only on bounded manifests and fixed declaration forms.
function argumentsIn(raw,code,at){
  const args=[]
  let depth=1,start=at+1
  for(let i=start;i<code.length;i++){
    const c=code[i]
    if('([{'.includes(c))depth++
    if(')]}'.includes(c))depth--
    if(!depth || (depth===1 && c===',')){
      const key=/^\s*(\w+)\s*:/.exec(code.slice(start,i))
      const offset=start+(key?.[0].length??0)
      args.push([key?.[1],raw.slice(offset,i)])
      if(!depth)return {args,end:i+1}
      start=i+1
    }
  }
  throw Error('Unclosed declaration in Package.swift.')
}
function references(input){
  if(!input)return []
  const code=swiftCode(input),at=code.indexOf('[')
  if(at<0)return []
  const result=[]
  for(const [,raw] of argumentsIn(input,code,at).args){
    const name=literal(raw)??/^\s*\.(?:target|byName|product)\s*\(\s*name\s*:\s*"([A-Za-z0-9_-]+)"/.exec(raw)?.[1]
    if(name)result.push(name)
  }
  return result
}
function resources(input,folder){
  if(!input)return []
  const code=swiftCode(input),at=code.indexOf('[')
  if(at<0)return []
  const result=[]
  for(const [,raw] of argumentsIn(input,code,at).args){
    const path=/^\s*\.(?:process|copy)\s*\(\s*"([^"\\\r\n]+)"/.exec(raw)?.[1]
    if(!path||path.split('/').includes('..'))continue
    const file=relative(folder,path)
    if(file!=null)result.push(file)
  }
  return result
}
function readPackage(root,source){
  const targets=new Map(),products=new Map(),apps=[],dependencies=[],remotes=[],ios=[]
  const code=swiftCode(source)
  const platform=/\.iOS\s*\(/.exec(code)
  let minimumIOS
  if(platform){
    const {args}=argumentsIn(source,code,platform.index+platform[0].length-1)
    const value=args[0]?.[1]??''
    const version=literal(value)??/^\s*\.v(\d+(?:_\d+){0,2})\s*$/.exec(value)?.[1].replaceAll('_','.')
    if(version && /^[1-9]\d(?:\.\d{1,2}){0,2}$/.test(version) && parseFloat(version)>17)
      minimumIOS=version.includes('.')?version:version+'.0'
  }
  const call=/\.\s*(target|library|executableTarget|iOSApplication|package)\s*\(/g
  for(let match;(match=call.exec(code));){
    const {args,end}=argumentsIn(source,code,call.lastIndex-1)
    call.lastIndex=end
    const fields=new Map(args)
    if(match[1]==='package'){
      const url=literal(fields.get('url')),repo=githubRepo(url)
      if(repo)remotes.push({url,repo,id:(literal(fields.get('name'))??repositoryName(repo)).toLowerCase()})
      const path=literal(fields.get('path'))
      const folder=path?relative(root,path):null
      if(folder!=null&&folder!==root)dependencies.push(folder)
      continue
    }
    const name=literal(fields.get('name'))
    if(!name)continue
    if(match[1]==='library'){
      products.set(name,references(fields.get('targets')))
      continue
    }
    if(match[1]==='iOSApplication'){
      ios.push({name,targets:references(fields.get('targets'))})
      continue
    }
    const path=fields.has('path')?literal(fields.get('path')):'Sources/'+name
    if(!path || /(?:^|\/)\.\.(?:\/|$)/.test(path))continue
    const folder=relative(root,path)
    if(folder==null)continue
    const dependencyList=fields.get('dependencies')
    const productOwners=new Map()
    if(dependencyList){
      const masked=swiftCode(dependencyList),product=/\.\s*product\s*\(/g
      for(let usage;(usage=product.exec(masked));){
        const {args,end}=argumentsIn(dependencyList,masked,product.lastIndex-1)
        product.lastIndex=end
        const fields=new Map(args)
        const item=literal(fields.get('name')),owner=literal(fields.get('package'))
        if(item && owner)productOwners.set(item,owner.toLowerCase())
      }
    }
    const target={name,folder,requires:references(dependencyList),productOwners,
      sources:references(fields.get('sources')).map(p=>relative(folder,p)).filter(p=>p!=null),
      excluded:references(fields.get('exclude')).map(p=>relative(folder,p)).filter(Boolean)}
    target.resources=resources(fields.get('resources'),folder)
    targets.set(name,target)
    if(match[1]==='executableTarget')apps.push(target)
    if(targets.size+products.size>128)throw Error('Too many Swift package targets.')
  }
  return {root,targets,products,apps,dependencies,remotes,ios,minimumIOS}
}
function contains(folder,path){return !folder||path===folder||path.startsWith(folder+'/')}
function member(target,path){
  if(!contains(target.folder,path)||target.excluded.some(p=>contains(p,path)))return false
  return !path.endsWith('.swift')||!target.sources.length||target.sources.some(p=>contains(p,path))
}
// A Swift Playgrounds archive can also contain helper executables and
// multiple apps named AppModule. The product name is the user's choice.
// Parse this fallback only when no Xcode app target has already been found.
export function packageTargets(manifests,readSources){
  const applications=[],executables=[],libraries=[]
  for(const [file,source] of manifests){
    const root=file.split('/').slice(0,-1).join('/')
    const pkg=readPackage(root,source)
    if(pkg.products.size)libraries.push(pkg)
    const choice=(name,target)=>({
      name,project:root.split('/').at(-1)||'Package.swift',minimumIOS:pkg.minimumIOS,
      includes:path=>member(target,path),executable:{pkg,target},lockfile:at(root,'Package.resolved'),
    })
    for(const product of pkg.ios){
      const target=product.targets.map(name=>pkg.targets.get(name)).find(t=>t&&pkg.apps.includes(t))
      if(target)applications.push(choice(product.name,target))
    }
    for(const target of pkg.apps)executables.push(choice(target.name,target))
    if(applications.length+executables.length>128)throw Error('Too many Swift package app targets.')
  }
  if(applications.length||executables.length||!libraries.length||!readSources)
    return applications.length?applications:executables
  return inferredApps(libraries,readSources)
}
// Repositories that generate their Xcode project at build time often keep a
// small app next to a library-only Package.swift. Read the imports in the
// entry's folder. No generated project, generator or manifest is executed.
async function inferredApps(packages,readSources){
  const folders=new Set()
  for(const pkg of packages){
    for(const target of pkg.targets.values())folders.add(target.folder)
    folders.add(at(pkg.root,'Sources'))
  }
  function outside(path){
    for(let dir=parent(path);dir;dir=parent(dir))if(folders.has(dir))return false
    return true
  }
  const files=await readSources(outside)
  const entries=[],sources=[]
  for(const [path,text] of files){
    const code=swiftCode(text)
    const main=/@main\s+(?:(?:public|internal|private|final|@MainActor)\s+)*struct\s+([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(?:SwiftUI\.)?App\b/u.exec(code)
    if(main)entries.push({path,name:main[1]})
    sources.push({path,imports:[...code.matchAll(/\bimport\s+(?:(?:class|struct|enum|protocol|func|var|let|typealias)\s+)?([A-Za-z_]\w*)/g)].map(m=>m[1])})
  }
  if(entries.length>128)throw Error('Too many Swift package app targets.')
  const result=[]
  for(const {path,name} of entries){
    const folder=parent(path)
    const includes=file=>contains(folder,file)&&outside(file)
    const imports=new Set(sources.filter(f=>includes(f.path)).flatMap(f=>f.imports))
    const products=[]
    for(const pkg of packages){
      for(const [product,targets] of pkg.products){
        if(targets.some(t=>imports.has(t)))products.push({name:product,roots:[pkg.root]})
      }
    }
    if(!products.length)continue
    const owner=packages.filter(p=>contains(p.root,path)).sort((a,b)=>b.root.length-a.root.length)[0]
    result.push({name,project:folder||'Package.swift',includes,products,minimumIOS:owner?.minimumIOS,
      lockfile:at(owner?.root??folder,'Package.resolved')})
  }
  return result
}
export function packageSelection(app,manifests,lockfiles=new Map(),checkouts=new Set()){
  if(!manifests.size)return app
  if(!app.executable&&!app.products?.length&&!app.remotes?.length){
    if(!checkouts.size)return app
    return {...app,includes:path=>![...checkouts].some(root=>contains(root,path))&&app.includes(path)}
  }
  const sources=new Map(),packages=new Map()
  for(const [file,source] of manifests)sources.set(parent(file),source)
  function lookup(root){
    if(!sources.has(root))return
    if(!packages.has(root))packages.set(root,readPackage(root,sources.get(root)))
    return packages.get(root)
  }
  const pins=resolvedPins(lockfiles.get(app.lockfile))
  const libraries=new Map(),licenses=new Map(),requested=[],boundaries=new Map(),generated=[]
  const attached=new Map(),ambiguous=new Set()
  for(const [repo,rev] of pins){
    if(!rev)continue
    const name=repositoryName(repo)+'-'+rev
    const roots=[...checkouts].filter(root=>root.split('/').at(-1).toLowerCase()===name)
    if(roots.length>1||[...attached.values()].includes(roots[0]))ambiguous.add(name)
    if(roots.length===1)attached.set(repo,roots[0])
  }
  function remote(product,url,optional=false,requirement){
    const repo=githubRepo(url)
    if(!repo)return false
    const name=repositoryName(repo)+'-'+pins.get(repo)
    if(ambiguous.has(name))throw Error('Multiple checkouts match '+name+'. Select one source archive per dependency.')
    const root=attached.get(repo)
    if(!root){
      const revision=pins.get(repo)
      const expected=repositoryName(repo)
      if(revision&&!optional&&[...checkouts].some(path=>path.split('/').at(-1).slice(0,-41).toLowerCase()===expected))
        throw Error('Wrong revision for '+repo+'. Include '+name+'.zip as pinned by Package.resolved.')
      if(!optional)requested.push({product,url,...(requirement&&{requirement})})
      return false
    }
    const pkg=lookup(root)
    const targets=pkg?.products.get(product)
    if(!targets?.length){
      if(optional)return false
      throw Error('The attached '+name+' package does not declare a literal library product named '+product+'.')
    }
    for(const module of targets)link(pkg,module,root)
    return true
  }
  function requireTarget(pkg,target,dependency,boundary){
    const packageID=target.productOwners.get(dependency)
    if(!packageID&&pkg.targets.has(dependency))return link(pkg,dependency,boundary)
    for(const folder of pkg.dependencies){
      if(boundary&&!contains(boundary,folder))continue
      const local=lookup(folder)
      if(!local?.products.has(dependency))continue
      for(const name of local.products.get(dependency))link(local,name,boundary)
      return
    }
    for(const ref of pkg.remotes){
      if(packageID&&ref.id!==packageID)continue
      if(remote(dependency,ref.url,!packageID&&pkg.remotes.length>1))return
    }
  }
  function link(pkg,name,boundary){
    const target=pkg.targets.get(name)
    if(!target)return
    if(!validModule(name))throw Error('Unsupported local Swift module name: '+name)
    if(libraries.get(name)===target)return
    if(libraries.has(name))throw Error('Conflicting local Swift libraries named '+name+'.')
    if(libraries.size>=24)throw Error('Use up to 24 local Swift libraries.')
    libraries.set(name,target)
    boundaries.set(target,boundary)
    if(name===numericsModule&&boundary){
      if(attached.get('apple/swift-numerics')!==boundary||pins.get('apple/swift-numerics')!==numericsPin)
        throw Error('This Swift Numerics version requires a C math module that is not available in the preview.')
      generated.push(numericsFile())
    }
    if(boundary && !licenses.has(boundary))licenses.set(boundary,name)
    for(const dependency of target.requires)requireTarget(pkg,target,dependency,boundary)
  }
  if(app.executable){
    const {pkg,target}=app.executable
    packages.set(pkg.root,pkg)
    for(const dep of target.requires)requireTarget(pkg,target,dep)
  }else{
    for(const {name,roots} of app.products??[]){
      for(const root of roots){
        const pkg=lookup(root)
        if(!pkg)continue
        for(const module of pkg.products.get(name)??[name])link(pkg,module)
      }
    }
    for(const {product,url,requirement} of app.remotes??[])remote(product,url,false,requirement)
  }
  const ordered=[...libraries.values()].sort((a,b)=>b.folder.length-a.folder.length)
  const roots=[...checkouts].sort((a,b)=>b.length-a.length)
  const owner=file=>{
    const boundary=roots.find(root=>contains(root,file))
    return ordered.find(target=>boundaries.get(target)===boundary&&member(target,file))
  }
  const moduleFor=file=>owner(file)?.name
  function licenseFor(file){
    if(!licensePath(file))return
    const name=licenses.get(parent(file))
    if(!name)return
    const kind=file.split('/').at(-1).split('.')[0].toUpperCase()
    return {module:name,name:kind+'-'+name+'.txt'}
  }
  return {...app,remotes:requested,moduleFor,licenseFor,generated,attached:new Set(licenses.keys()),includes:file=>{
    const target=owner(file)
    if(!target)return !roots.some(root=>contains(root,file)) && app.includes(file)
    // SwiftPM processes catalogs and localized resources automatically,
    // even when the manifest has no resources: array.
    if(file.endsWith('.swift')||languagePath(file)||stringCatalog(file)||/(?:^|\/)[^/]+\.xcassets\//.test(file))return true
    return (bundleFile(file)||artworkFile(file))&&target.resources.some(path=>contains(path,file))
  }}
}

// Build dependency order from the selected source imports. All compiler
// inputs come from validated Swift files. No .swiftmodule or .o is imported.
export function libraryPlan(files){
  const libraries=new Map()
  const modules=new Set(files.map(f=>f.module).filter(Boolean))
  for(const file of files){
    if(!file.module)continue
    if(!libraries.has(file.module))libraries.set(file.module,{name:file.module,files:[],imports:new Set()})
    const lib=libraries.get(file.module)
    lib.files.push(file)
    if(!file.name.endsWith('.swift'))continue
    const code=swiftCode(file.source)
    for(const match of platformSource(code,code,modules).matchAll(/\bimport\s+(?:(?:class|struct|enum|protocol|func|var|let|typealias)\s+)?([A-Za-z_]\w*)/g)){
      lib.imports.add(match[1])
    }
  }
  const result=[],done=new Set(),visiting=new Set()
  function append(name){
    if(done.has(name))return
    if(visiting.has(name))throw Error('Circular local module dependency involving '+name+'.')
    visiting.add(name)
    const lib=libraries.get(name)
    const dependencies=[...lib.imports].filter(item=>libraries.has(item)).sort()
    for(const dep of dependencies)append(dep)
    result.push({...lib,dependencies})
    visiting.delete(name)
    done.add(name)
  }
  for(const name of [...libraries.keys()].sort())append(name)
  return result
}

export function needsCSQLite(files){
  return !files.some(f=>f.module==='CSQLite')&&files.some(f=>f.module&&f.name.endsWith('.swift')&&
    f.source.includes('CSQLite')&&/\bimport\s+CSQLite\b/.test(swiftCode(f.source)))
}

export function packageManifest(files){
  const plan=libraryPlan(files)
  if(!plan.length)return
  const products=plan.map(({name})=>'        .library(name: "'+name+'", targets: ["'+name+'"])')
  const systemSQLite=needsCSQLite(files)
  const targets=plan.map(({name,dependencies,files,imports})=>{
    if(systemSQLite&&imports.has('CSQLite'))dependencies=[...dependencies,'CSQLite']
    const entries=files.filter(f=>bundleFile(f.name)).map(f=>'.copy('+JSON.stringify(f.name)+')')
    if(files.some(f=>artworkFile(f.name)||colorFile(f.name))) entries.push('.process("Assets.xcassets")')
    for(const file of files){
      const lang=languageOf(file.name)
      if(lang && !entries.includes('.process("'+lang+'.lproj")')) entries.push('.process("'+lang+'.lproj")')
      if(stringCatalog(file.name)) entries.push('.process('+JSON.stringify(file.name)+')')
    }
    return '        .target(name: "'+name+'", dependencies: '+JSON.stringify(dependencies)
      +(entries.length?', resources: ['+entries.join(', ')+']':'')
      +(name==='GRDB'&&systemSQLite?', swiftSettings: [.define("SQLITE_ENABLE_FTS5")]':'')+')'
  })
  if(systemSQLite)targets.unshift('        .systemLibrary(name: "CSQLite")')
  return [
    '// swift-tools-version: 5.9',
    'import PackageDescription',
    'let package = Package(',
    '    name: "PocketLibraries",',
    ...(files.some(f=>f.module&&(languageOf(f.name)||stringCatalog(f.name)))?['    defaultLocalization: "en",']:[]),
    '    platforms: [.iOS(.v17)],',
    '    products: [', products.join(',\n'), '    ],',
    '    targets: [', targets.join(',\n'), '    ]',')','',
  ].join('\n')
}

export function moduleDirectories(files){
  return new Map(libraryPlan(files).map(({name},i)=>[name,String(i).padStart(2,'0')+'.'+name]))
}
