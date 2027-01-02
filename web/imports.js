import {sourceArchive} from './archive.js'
import {swiftCode} from './lex.js'
import {activityExtension} from './live-activity.js'
import { projectFile, targetFilter, xcconfig } from './xcode.js'
import {inPods,podMetadata,podSelection} from './pods.js'
import {modelContents,modelSelection,selectedModel} from './data-model.js'
import {packageFile,packageTargets,packageSelection,lockedLibraries,checkoutRoots,licensePath,missingCheckouts} from './modules.js'
import {sourceBudget,zipBudget,packageLimit,checkoutName} from './package-pins.js'
import { colorVariants } from './colors.js'
import { languagePath,stringsFile,stringCatalog } from './locales.js'
import { assetName, encodeImage } from './assets.js'
import {binaryFile,modelFile} from './media.js'
import {symbolPath} from './symbol-asset.js'
import { validate, imageFile, colorFile, MAX_SOURCE, textBudget, MAX_IMAGES, MAX_FILES, bundleFile, plistResource, selectionLimits } from './project.js'

// Catalog artwork only. A repository's documents are not app icons.
const pdfAsset=path=>/\.xcassets\/(?:[^/]+\/)*[^/]+\.imageset\/[^/]+\.pdf$/i.test(path)
const lockfile=path=>/(^|\/)Package\.resolved$/.test(path)
export const excluded = (path,visitPods=false) =>
  (!visitPods&&inPods(path)) ||
  // TV brand assets contain a Content.imageset per icon layer. These
  // belong to the icon, and are not named images in the iOS app bundle.
  /\.xcassets\/(?:[^/]+\/)*[^/]+\.(?:brandassets|imagestack|imagestacklayer|launchimage|complicationset)(?:\/|$)/i.test(path) ||
  /(^|\/)(\.[^/]*|__MACOSX|DerivedData|build|node_modules|tests|[^/]*Tests|[^/]+\.(?:appiconset|icon|app|xcloc|xcworkspace|framework|bundle))(\/|$)/.test(
    path.replace(/(\.xcodeproj\/project)\.xcworkspace(?=\/|$)/,'$1')
      .replace(/\.xcdatamodeld\/\.xccurrentversion$/,'.xcdatamodeld/current'),
  )
const metadata = path => /\.(?:image|color|symbol)set\/Contents\.json$/.test(path) ||
  /\.xcassets\/(?:[^/.]+\/)+Contents\.json$/.test(path)
// Preserve text resources, but avoid adding arbitrary repository metadata,
// credentials or license files to a preview when no target is available.
function resource(path, target) {
  if (!bundleFile(path) || /(?:^|\/)[^/]+\.xcassets\//.test(path)) return false
  if (path.endsWith('.plist')&&!plistResource(path)) return false
  if (/(?:^|\/)(?:package(?:-lock)?|Contents|tsconfig|[^/]*(?:credentials|secrets?))\.json$/i.test(path)) return false
  return target || !path.includes('/') || modelFile(path) || /(?:^|\/)Resources?\//i.test(path)
}

// Load only resource metadata. The field names below describe files already
// selected by the user, never paths to resolve or read on their own.
function catalog(source) {
  const { images } = JSON.parse(source)
  if (!Array.isArray(images)) throw Error('Invalid image set Contents.json.')
  const variants = new Map()
  for (const item of images) {
    if (!item || !item.filename || !['universal', 'iphone', 'ipad', undefined].includes(item.idiom))
      continue
    const scale = item.scale ?? '1x'
    if (!/^[123]x$/.test(scale)) continue
    const dark = item.appearances?.some((a) => a.appearance === 'luminosity' && a.value === 'dark')
    const key = (dark ? '@dark' : '') + (scale === '1x' ? '' : '@' + scale)
    const score =
      (item.idiom === 'universal' ? 4 : item.idiom === 'iphone' ? 2 : 0) +
      (item.appearances?.length || 0) * -1
    if (!variants.has(key) || variants.get(key).score < score)
      variants.set(key, { score, filename: item.filename })
  }
  return new Map(Array.from(variants, ([key, item]) => [item.filename, key]))
}


// Source-only archives have no deployment setting. Raise their default
// only for unguarded SDK features detected in application code. A project
// or package always keeps its declared build settings and availability.
const recentSDK=[
  ['27.0',/\.\s*swipeActionsContainer\s*\(|\bToolbarItemVisibilityPriority\b/],
  ['26.0',/\b(?:Chart3DPose|Chart3D|GlassEffectContainer)\b|\.\s*glassEffect\s*\(/],
  ['18.0',/\b(?:TabViewCustomization|MeshGradient|AnyNavigationTransition)\b/],
]
function sourceDeployment(files){
  let version
  for(const file of files){
    if(file.module||file.activity||!file.name.endsWith('.swift')||!recentSDK.some(([,uses])=>uses.test(file.source)))continue
    const code=swiftCode(file.source)
    if(!/\bimport\s+(?:SwiftUI|Charts)\b/.test(code)||/(?:@available|#(?:un)?available)\s*\(/.test(code))continue
    const match=recentSDK.find(([,uses])=>uses.test(code))
    if(match&&(!version||version<match[0]))version=match[0]
  }
  if(version)for(const file of files)if(!file.module&&file.name.endsWith('.swift'))file.minimumIOS=version
}

// Discover target membership before charging budgets or inflating unrelated
// targets, tests, build artifacts and screenshots. ZIP, folder, drop and CLI
// share a single selection and the same limits.
export function projectLoader(choose,resolvePackages) {
  let count = 0, images = 0, manifests = 0, manifestBytes=0, projectBytes = 0, zipBytes = 0, total = 0
  const charge=textBudget()
  let checkoutBytes=0
  const files = [], zips = [], archiveRoots = [], projects = new Map(), sets = new Map(), inputs = []
  const packages=new Map(),lockfiles=new Map(),current=new Map(),explicit=new Set(),pods=new Map()
  const configs=new Map()
  let configBytes=0
  function descriptor(path,data){
    if(path.endsWith('.xcconfig')){
      if(configs.has(path))throw Error('Duplicate build configuration: '+path)
      configs.set(path,xcconfig(decoder.decode(data)))
      return
    }
    const records=podMetadata(path)?pods:modelSelection(path)?current:lockfile(path)?lockfiles:packageFile(path)?packages:projects
    if(records.has(path))throw Error('Duplicate project metadata: '+path)
    records.set(path,decoder.decode(data))
  }
  const decoder = new TextDecoder()
  function discover(path,n){
    if(++total > 30000) throw Error('Too many directory entries. Select a smaller folder.')
    const pod=podMetadata(path)
    if(path.length > 2048 || excluded(path,pod) || /(^\/|\\|\0)/.test(path)) return false
    if(path.endsWith('.xcconfig'))return n<=131072 && (configBytes+=n)<=2097152
    if(pod||projectFile(path)||packageFile(path)||lockfile(path)||modelSelection(path)){
      projectBytes += n
      if(projectBytes > 2097152 || n > 1048576) throw Error('Xcode project metadata is too large.')
      return true
    }
    return false
  }
  async function file(path,size,read){
    if(discover(path,size)) descriptor(path,await read())
    else if(modelContents(path)||languagePath(path) || stringCatalog(path) || metadata(path) || symbolPath(path) || licensePath(path) || bundleFile(path) || pdfAsset(path) || /\.(?:swift|metal|png|jpe?g)$/i.test(path)) files.push({path,size,read})
  }
  async function zip(file,asPackage=false) {
    zipBytes += file.size
    if(zipBytes > sourceBudget) throw Error('Combined ZIP size exceeds '+(sourceBudget>>20)+' MiB.')
    if(asPackage && (checkoutBytes+=file.size)>zipBudget)throw Error('Package ZIPs exceed 32 MiB.')
    const read = await sourceArchive(file)
    const top=new Set()
    const descriptors = await read((path,n)=>{
      if(!excluded(path))top.add(path.split('/',1)[0])
      return discover(path,n)
    })
    if(asPackage){
      const roots=descriptors.map(([p])=>p).filter(p=>/^[^/]+-[a-f0-9]{40}\/Package\.swift$/i.test(p))
      if(roots.length!==1||top.size!==1)throw Error('Use a source ZIP with one <repository>-<40-character revision>/Package.swift root for --package.')
      const root=roots[0].split('/')[0]
      if(typeof asPackage==='object'&&root.toLowerCase()!==checkoutName(asPackage).toLowerCase())
        throw Error('Unexpected checkout root for '+asPackage.repo+'.')
      explicit.add(root)
    }
    for(const [path,data] of descriptors) descriptor(path,data)
    archiveRoots.push(top)
    zips.push(read)
  }
  async function finish() {
    const checkouts=checkoutRoots(packages,lockfiles,explicit,projects)
    const roots=[...checkouts].map(root=>root+'/')
    const primary=entries=>!roots.length?entries:new Map([...entries].filter(([path])=>!roots.some(root=>path.startsWith(root))))
    async function readAppSources(outside){
      const sources=new Map()
      let remaining=MAX_SOURCE,count=0
      function candidate(path,n){
        if(!path.endsWith('.swift')||packageFile(path)||excluded(path)||!outside(path)||
          path.length>2048||/(^\/|\\|\0|(?:^|\/)\.\.(?:\/|$))/.test(path)||roots.some(root=>path.startsWith(root)))return false
        if(n>remaining||++count>MAX_FILES)throw Error(selectionLimits)
        remaining-=n
        return true
      }
      for(const entry of files)if(candidate(entry.path,entry.size))sources.set(entry.path,decoder.decode(await entry.read()))
      for(const read of zips){
        const entries=await read(candidate)
        for(const [path,source] of entries)sources.set(path,decoder.decode(source))
      }
      return sources
    }
    const chosen=await targetFilter(primary(projects),choose,()=>packageTargets(primary(packages),readAppSources),primary(configs))
    let app=packageSelection(chosen,packages,lockfiles,checkouts)
    if(resolvePackages){
      let remaining=packageLimit
      while(true){
        const missing=await missingCheckouts(app,lockfiles)
        if(!missing.length)break
        const bytes=Math.min(zipBudget-checkoutBytes,sourceBudget-zipBytes)
        const sources=await resolvePackages(missing,{bytes,remaining})
        if(!sources)break
        if(missing.length>remaining || sources.length!==missing.length)
          throw Error('Expected one checkout for each selected package, up to '+packageLimit+' packages.')
        remaining-=sources.length
        for(const [i,archive] of sources.entries())await zip(archive,missing[i])
        for(const root of explicit)checkouts.add(root)
        app=packageSelection(chosen,packages,lockfiles,checkouts)
      }
    }
    for(const root of checkouts){
      if(root.includes('/'))continue
      const archives=archiveRoots.filter(items=>items.has(root))
      if(archives.length>1||archives[0]?.size>1)
        throw Error('Keep package '+root+' in a separate source ZIP with one root.')
    }
    for(const root of explicit)if(!app.attached?.has(root))
      throw Error('Package '+root+' is not referenced at that revision by the selected target and Package.resolved.')
    const extension=await activityExtension(chosen,readAppSources)
    const inWidget=path=>extension?.includes(path)&&path.endsWith('.swift')
    const vendored=podSelection(chosen,pods)
    const {minimumIOS,name:target}=app
    const owner=path=>inPods(path)?vendored:app
    function put(path,file){
      const selected=owner(path)
      const library=selected?.moduleFor?.(path)
      const widget=inWidget(path)
      const standalone=widget&&!selected.includes(path)
      if(widget)file={...file,activity:standalone?'widget':'shared'}
      const modules=standalone?[undefined]:library?[library]:selected?.modulesFor?.(path)??[undefined]
      for(const module of modules){
        const entry=module?{...file,module}:file
        if(colorFile(entry.name))colors.push([path,entry])
        result.push(entry)
      }
    }
    function accept(path,n){
      if(path.length > 2048 || excluded(path,!!vendored) || packageFile(path) || /(^\/|\\|\0|\.xcodeproj\/|(?:^|\/)\.\.(?:\/|$))/.test(path))return false
      const selected=owner(path)
      const license=selected?.licenseFor?.(path)
      if(!license&&!selected?.includes(path)&&!inWidget(path)) return false
      const copied=selected?.bundlePath?.(path)
      if(!license&&copied&&!bundleFile(path))return false
      // Never ingest a repository's README, development notes or other
      // Markdown by extension alone. Require an explicit resource reference.
      if(!license&&/\.(md|markdown)$/.test(path)&&!copied&&!selected?.resourceReference?.(path))return false
      if(license && n>131072)throw Error('Dependency license exceeds 128 KiB.')
      if(metadata(path)){
        manifestBytes+=n
        if(n > 65536 || ++manifests > MAX_FILES || manifestBytes>8*1024*1024)
          throw Error('Too many or oversized asset set manifests.')
        return true
      }
      if(modelContents(path)){
        if(!selectedModel(path,current))return false
        if(n>524288)throw Error('Core Data model exceeds 512 KiB.')
      }else if (!license && !languagePath(path) && !stringCatalog(path) && !resource(path,target) && !symbolPath(path) && !pdfAsset(path) && !/\.(?:swift|metal|png|jpe?g)$/i.test(path)) return false
      if (imageFile(path)||symbolPath(path)||binaryFile(path)) {
        images+=n
        if(images>MAX_IMAGES)throw Error('Images and media exceed '+(MAX_IMAGES>>20)+' MiB. Check '+path+'.')
      }else charge(path,n,selected?.moduleFor?.(path))
      if(++count>MAX_FILES)throw Error('Select up to '+MAX_FILES+' project files.')
      return true
    }
    const result=[], namespaces=new Set(), colors=[]
    function namespaceInfo(path) {
      if(!namespaces.size || !path.includes('.xcassets/')) return {}
      const components=path.split('/')
      const parts=[]
      let folder=''
      for(const component of components.slice(0,-2)){
        folder+=component+'/'
        if(namespaces.has(folder)) parts.push(component)
      }
      return parts.length?{namespace:parts.join('/')}:{}
    }
    function add(path,data){
      const license=owner(path)?.licenseFor?.(path)
      if(license){
        result.push({...license,source:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data)})
        return
      }
      const language=languagePath(path)
      if(modelContents(path))result.push({name:selectedModel(path,current),source:decoder.decode(data)})
      else if(language) put(path,stringsFile(language,data,path))
      else if(path.endsWith('.imageset/Contents.json')) sets.set(path.slice(0,-'Contents.json'.length),catalog(decoder.decode(data)))
      else if(path.endsWith('.symbolset/Contents.json')){
        const {symbols}=JSON.parse(decoder.decode(data))
        const item=symbols?.find(s=>s?.filename&&['universal','iphone',undefined].includes(s.idiom))
        if(item)sets.set(path.slice(0,-'Contents.json'.length),new Map([[item.filename,'']]))
      }
      else if(path.endsWith('.colorset/Contents.json')){
        const source=decoder.decode(data)
        const name=path.split('/').at(-2)
        if(colorVariants(source,name)) {
          put(path,{name,source})
        }
      }else if(metadata(path)){
        if(JSON.parse(decoder.decode(data))?.properties?.['provides-namespace']===true)
          namespaces.add(path.slice(0,-'Contents.json'.length))
      }
      else inputs.push({path,data})
    }
    for(const read of zips){
      const entries=await read(accept)
      for(const [path,data] of entries) add(path,data)
    }
    for(const {path,size,read} of files) if(accept(path,size)) add(path,await read())
    for(const [path,color] of colors)Object.assign(color,namespaceInfo(path))
    for (const { path, data } of inputs) {
      const name = path.split('/').at(-1)
      const entries = sets.get(path.slice(0, -name.length))
      // A car-only or TV-only image set intentionally selects no iOS
      // variants. Only an absent manifest falls back to filename suffixes.
      if (entries && !entries.has(name)) continue
      if(symbolPath(path)){
        if(entries?.has(name))put(path,{name:path.split('/').at(-2),source:decoder.decode(data),...namespaceInfo(path)})
        continue
      }
      const target = assetName(path, entries?.get(name)).replace(/\.[^.]+$/, (ext) =>
        ext.toLowerCase(),
      )
      if(target.endsWith('.plist')&&!plistResource(target,decoder.decode(data)))continue
      put(path,{
        name: owner(path)?.bundlePath?.(path)??/[^/]+\.scnassets\/.+\.usdz$/i.exec(path)?.[0]??target,
        ...namespaceInfo(path),
        ...(minimumIOS && target.endsWith('.swift') ? {minimumIOS} : {}),
        source: imageFile(target)||binaryFile(target) ? encodeImage(data) : bundleFile(target) || stringCatalog(target) ?
          new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data) : decoder.decode(data),
      })
    }
    for(const file of app.generated??[])result.push(minimumIOS?{...file,minimumIOS}:file)
    result.push(...await lockedLibraries(app,lockfiles,result))
    if(app.mainActor||app.swift6)for(const entry of result){
      if(entry.module||entry.activity==='widget'||!entry.name.endsWith('.swift'))continue
      if(app.mainActor)entry.mainActor=true
      if(app.swift6)entry.swift6=true
    }
    vendored?.verify(result)
    if(!minimumIOS&&!primary(projects).size&&!primary(packages).size)sourceDeployment(result)
    validate(result)
    const rank = (f) =>
      f.module?4:f.activity==='widget'?3:f.name.endsWith('.swift')
        ? f.source.includes('@main')
          ? 0
          : f.name === 'ContentView.swift'
            ? 1
            : 2
        : 3
    result.sort((a, b) => rank(a) - rank(b))
    if(app.info)result[0].info=app.info
    return result
  }

  return {file,zip,finish}
}
