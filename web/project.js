// One app target. Never execute imported manifests, shell phases or build settings.
import { colorVariants } from './colors.js'
import {containerType,mediaFile,mediaType,mediaBytes,modelFile,binaryFile} from './media.js'
import { swiftCode } from './lex.js'
import { numericsModule,numericsFile } from './numerics.js'
import {symbolFile,symbolURL,symbolPaths} from './symbol-asset.js'
import {embedActivities} from './live-activity.js'
import {validateInfo,infoSettings,appInfo} from './info.js'
import {dataModelFile,readDataModel,legacyIdentityFiles} from './data-model.js'
import {languageOf,languageFile,stringsTable,readStrings,readCatalog,stringCatalog} from './locales.js'
export const allowed = /^(?![. ])(?!.*\.\.)[\p{L}\p{N}_ .@+-]+\.(swift|metal|png|jpe?g|pdf|symbolset|colorset|json|csv|txt|md|markdown|plist|xcdatamodel|mp4|m4v|mov|webm|mp3|wav|m4a|aac|usdz)$/u
// Asset set names are catalog keys, not Swift identifiers. Keep source
// filenames constrained while preserving punctuation in designer labels.
const catalogName=/^(?![. ])(?!.*\.\.)[\p{L}\p{M}\p{N}_ .@+·,&()'!-]+\.(?:png|jpe?g|pdf|symbolset|colorset)$/u
export const bundleFile = name => /\.(json|csv|txt|md|markdown|plist)$/.test(name)||binaryFile(name)
function copiedResource(name){
  if(!bundleFile(name)||!name.includes('/'))return false
  const parts=name.split('/')
  // Resource directories never contain source, build products or metadata.
  // Restrict every component before using it as a native or Xcode path.
  return parts.length<=12 && allowed.test(parts.pop()) &&
    parts.every(part=>/^(?! )[\p{L}\p{M}\p{N}_ @+-]+(?<! )(?:\.scnassets)?$/u.test(part))
}
// Data resources only. Xcode settings, service configurations and signing
// metadata don't belong in the preview or its downloadable project.
export function plistResource(name,source){
  if(/^(?:info|pocketactivities)\.plist$|(?:^|[-_.])info[-_.]|(?:credential|secrets?|provision|entitlement|googleservice|apikey|password|privatekey|exportoptions)/i.test(name.split('/').at(-1)))return false
  if(source===undefined)return true
  return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!DOCTYPE\s+plist\s+PUBLIC\s+"-\/\/Apple\/\/DTD PLIST 1\.0\/\/EN"\s+"https?:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd"\s*>\s*)?<plist(?:\s+version="1\.0")?\s*>/i.test(source)&&
    /<\/plist>\s*$/i.test(source)&&!/<!(?:ENTITY|DOCTYPE\s+plist\s+SYSTEM)|<key>\s*(?:CFBundle\w*|NS\w*UsageDescription|[^<]*(?:secret|password|credential|api[_-]?key|access[_-]?token|private[_-]?key))\s*<\/key>/i.test(source)
}
export const colorFile = name => name.endsWith('.colorset')
export function minimumIOS(files){
  return files.reduce((version,f)=>f.minimumIOS && f.minimumIOS.localeCompare(version,'en',{numeric:true})>0 ? f.minimumIOS:version,'17.0')
}
export const assetPath=({namespace,name})=>namespace?namespace+'/'+name:name
export const assetIdentifier=stem=>stem.replace(/[\/ .@+_-]+([\p{L}\p{N}])/gu,(_,ch)=>ch.toUpperCase())
  .replace(/^\p{Lu}/u,ch=>ch.toLowerCase())

// Older apps frequently define their own Color properties for named colors.
// Xcode 15+ generates those same extensions by default. The resource types
// and catalogs themselves are still available with extensions disabled.
export function assetConflict(files,module){
  const colors=new Set()
  for(const file of files){
    if(file.module!==module||!colorFile(file.name))continue
    const id=assetIdentifier(assetPath(file).slice(0,-'.colorset'.length))
    colors.add(id.endsWith('Color')&&id.length>5?id.slice(0,-5):id)
  }
  if(!colors.size)return false
  return [...declaredColorProperties(files,module)].some(name=>colors.has(name))
}
export function declaredColorProperties(files,module,publicOnly=false){
  const names=new Set()
  for(const file of files){
    if(file.module!==module||!file.name.endsWith('.swift')||!file.source?.includes('extension'))continue
    const code=swiftCode(file.source)
    const extensions=/\b(public\s+)?extension\s+(?:SwiftUI\s*\.\s*)?(?:Color\b|ShapeStyle\s+where\s+Self\s*==\s*(?:SwiftUI\s*\.\s*)?Color\b)[^{]*\{/g
    let match
    while((match=extensions.exec(code))){
      let depth=1,index=extensions.lastIndex
      for(;index<code.length&&depth;index++){
        if(code[index]==='{')depth++
        if(code[index]==='}')depth--
      }
      for(const [,access,name] of code.slice(extensions.lastIndex,index).matchAll(/\b(?:(public|internal|private|fileprivate|package)\s+)?static\s+(?:var|let)\s+\x60?([\p{L}_][\p{L}\p{N}_]*)/gu)){
        if(publicOnly && (access ? access!=='public' : !match[1]))continue
        names.add(name)
      }
      extensions.lastIndex=index
    }
  }
  return names
}
export const catalogKey=file=>(file.module?file.module+'::':'')+assetPath(file)
export const fileLabel=file=>(file.module?file.module+'/':'')+assetPath(file)
export function isolatesApp(files){
  return files.some(f=>f.mainActor===true&&!f.module&&f.activity!=='widget'&&f.name.endsWith('.swift'))
}
export function swift6App(files){
  return files.some(f=>f.swift6===true&&!f.module&&f.activity!=='widget'&&f.name.endsWith('.swift'))
}
export function copySource({name,source,minimumIOS,module,namespace,info,activity,mainActor,swift6}){
  return {name,source,...(activity?{activity}:{}),...(minimumIOS?{minimumIOS}:{}),
    ...(mainActor?{mainActor:true}:{}),...(swift6?{swift6:true}:{}),...(module?{module}:{}),
    ...(namespace?{namespace}:{}),...(info?{info:{...info}}:{})}
}
const reserved=/^(?:Swift|SwiftUI|Foundation|FoundationEssentials|FoundationNetworking|Darwin|UIKit|CoreGraphics|SwiftData|CoreData|Charts|SwiftShims|Observation|WASILibc|Dispatch|Combine|OSLog|Pocket|SwiftOnoneSupport|Builtin|Cxx|CxxStdlib|Synchronization|Glibc|App|main)$/i
// The older iOS Charts library predates Apple's Swift Charts module. A
// locally supplied module can legitimately have exactly this spelling.
// SwiftPM packages commonly export an App library. Swift distinguishes
// this case-sensitive name from the lowercase WASI executable module.
export const validModule=name=>name===numericsModule||name==='Charts'||name==='App'||typeof name==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name)&&!reserved.test(name)&&!/^PocketFrameworks$/i.test(name)
export const imageFile = (name) => /\.(png|jpe?g|pdf)$/i.test(name)
export const artworkFile=name=>imageFile(name)||symbolFile(name)
export const localAsset=name=>artworkFile(name)||binaryFile(name)
// Compiling the browser preview needs asset identifiers, never their pixels.
// The validated originals remain in the editor for rendering and export.
export function browserInputs(files) {
  return files.map(file=>{
    if(!localAsset(file.name))return file
    const {source,...metadata}=file
    return {...metadata,artworkReference:true}
  })
}
function rasterType(source){
  if(source.startsWith('iVBORw0KGgo'))return 'png'
  if(source.startsWith('/9j/'))return 'jpeg'
}
export function imageURL({name,source}){
  if(symbolFile(name))return symbolURL(source,name)
  if(/\.pdf$/i.test(name))throw Error('Use the PDF artwork decoder for '+name)
  const type=rasterType(source)
  if(!type)throw Error('Expected PNG or JPEG image data: '+name)
  return 'data:image/' + type + ';base64,' + source
}
const MiB=1024*1024
export const MAX_FILES=1536, MAX_SOURCE=8*MiB, MAX_LIBRARY_SOURCE=8*MiB,
  MAX_RESOURCES=16*MiB, MAX_IMAGES=48*MiB
export const selectionLimits='Select up to '+MAX_FILES+' files, 8 MiB of app code, 8 MiB of library code, 16 MiB of text resources and 48 MiB of images and media.'
// Keep the HTTP cap independent of source budgets. Allow room for base64,
// filenames and common JSON escapes without allocating for every possible
// escaped control character in a maximally sized project.
export const MAX_UPLOAD=128*MiB

// Use the same accounting before inflating or reading inputs and when the
// server validates the final project. A string catalog is data, not Swift.
export function textBudget(){
  let app=0,library=0,resources=0
  return (name,bytes,module)=>{
    if(!/\.(swift|metal)$/i.test(name)){
      resources+=bytes
      if(resources>MAX_RESOURCES)throw Error('Text resources exceed 16 MiB. Check '+name+'.')
    }else if(bytes>2*MiB)throw Error('Source file exceeds 2 MiB: '+name)
    else if(module){
      library+=bytes
      if(library>MAX_LIBRARY_SOURCE)throw Error('Library source files exceed 8 MiB. Check '+name+'.')
    }else{
      app+=bytes
      if(app>MAX_SOURCE)throw Error('App source files exceed 8 MiB. Check '+name+'.')
    }
  }
}
export function validate(files,{artworkReferences=false}={}) {
  if (!Array.isArray(files) || !files.length || files.length > MAX_FILES)
    throw Error('Choose between 1 and '+MAX_FILES+' files')
  const names = new Set(),
    imagesets = new Map()
  const modules=new Map()
  let hasInfo=false
  let models=0
  const encoder = new TextEncoder()
  const charge=textBudget()
  let images=0
  for (const file of files) {
    if (
      !file ||
      typeof file.name !== 'string' ||
      !(allowed.test(file.name) || copiedResource(file.name) || catalogName.test(file.name.replace(/\.(png|jpe?g|pdf)$/i,ext=>ext.toLowerCase())) ||
        languageOf(file.name) || !file.name.includes('/')&&stringCatalog(file.name)) ||
      encoder.encode(file.name).length > 180 ||
      (file.artworkReference===undefined ? typeof file.source !== 'string' :
        !artworkReferences || file.artworkReference!==true || file.source!==undefined || !localAsset(file.name))
    )
      throw Error('Use simple Swift, Metal, catalog, image, audio, video, USDZ, JSON, CSV, XML plist or TXT filenames.')
    if(file.activity!==undefined && (
      !['widget','shared'].includes(file.activity)||file.module!==undefined||!file.name.endsWith('.swift')
    ))throw Error('Expected a Swift file shared with or owned by a Live Activity widget.')
    if(file.module!==undefined){
      if(file.module===numericsModule){
        const shim=numericsFile()
        if(file.name!==shim.name||file.source!==shim.source)throw Error('Use the generated Swift Numerics bridge without changes.')
      }
      if(!validModule(file.module)||!(file.name.endsWith('.swift')||bundleFile(file.name)||artworkFile(file.name)||
          colorFile(file.name)||stringCatalog(file.name)||languageOf(file.name)))throw Error('Expected a local Swift library module name.')
      const module=file.module.toLowerCase()
      if(modules.has(module)&&modules.get(module)!==file.module)throw Error('Conflicting Swift module names.')
      modules.set(module,file.module)
      if(modules.size>24)throw Error('Use up to 24 local Swift libraries.')
    }
    if(file.namespace!==undefined && (
      !(artworkFile(file.name)||colorFile(file.name)) || typeof file.namespace!=='string' ||
      encoder.encode(file.namespace).length>180 || file.namespace.split('/').length>12 ||
      !file.namespace.split('/').every(s=>/^(?! )[\p{L}\p{N}_ @+-]+(?<! )$/u.test(s))
    )) throw Error('Expected simple asset catalog namespace components.')
    const key = catalogKey(file).normalize().toLowerCase()
    if(file.info!==undefined){
      if(hasInfo||file.module||!file.name.endsWith('.swift'))throw Error('Use one bundle info dictionary in the app target.')
      validateInfo(file.info)
      hasInfo=true
    }
    if(file.mainActor!==undefined && (file.mainActor!==true||file.module||file.activity==='widget'||!file.name.endsWith('.swift')))
      throw Error('Invalid Swift actor isolation setting.')
    if(file.swift6!==undefined && (file.swift6!==true||file.module||file.activity==='widget'||!file.name.endsWith('.swift')))
      throw Error('Invalid Swift language setting.')
    if(file.minimumIOS !== undefined &&
      (typeof file.minimumIOS !== 'string' || !/^[1-9]\d(?:\.\d{1,2}){1,2}$/.test(file.minimumIOS)))
      throw Error('Expected a numeric iOS deployment version.')
    if (names.has(key)) throw Error('Duplicate filename: ' + file.name)
    names.add(key)
    if(binaryFile(file.name)){
      if(file.artworkReference)continue
      const text=file.source
      const expected=mediaType(file.name)
      if(text.length%4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(text))
        throw Error('Invalid media data in '+file.name)
      const type=containerType(mediaBytes(text.slice(0,32)),expected)
      if(modelFile(file.name)){
        if(!text.startsWith('UEsDB'))throw Error('Expected a USDZ model in '+file.name)
      }else if(!type || type.split('/')[0]!==expected.split('/')[0])
        throw Error('Expected a supported audio or video file in '+file.name)
      images+=text.length*.75-(text.endsWith('==')?2:text.endsWith('=')?1:0)
      continue
    }
    if (artworkFile(file.name)) {
      const stem = key.replace(/\.[^.]+$/, '')
      const base = stem.slice(stem.lastIndexOf('/')+1).replace(/@[23]x$/, '').replace(/@dark$/, '')
      if (!base || base.endsWith('.') || base.endsWith(' '))
        throw Error('Invalid image set name: ' + file.name)
      if (imagesets.has(stem)) throw Error('Duplicate image variant: ' + file.name)
      imagesets.set(stem, file.name)
      if(file.artworkReference)continue
      const text = file.source
      if(symbolFile(file.name)){
        symbolPaths(text,file.name)
        images+=encoder.encode(text).length
        continue
      }
      // Catalogs sometimes have JPEGs named .png. Keep the original bytes
      // for export and derive the raster MIME type solely from their magic.
      if (
        text.length % 4 ||
        (key.endsWith('.pdf') ? !text.startsWith('JVBERi0') : !rasterType(text)) ||
        !/^[a-zA-Z0-9+/]+={0,2}$/.test(text)
      )
        throw Error('Expected a valid PNG or JPEG image or a catalog PDF: ' + file.name)
      images += text.length * 0.75 - (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0)
    } else {
      const length = encoder.encode(file.source).length
      charge(file.name,length,file.module)
      if(file.name.endsWith('.plist')&&!plistResource(file.name,file.source))
        throw Error('Only UTF-8 XML data property lists are supported. Leave app configuration and secrets out of the preview.')
      if(dataModelFile(file.name)){
        if(++models>8)throw Error('Use up to eight Core Data models in one target.')
        readDataModel(file)
      }
      if(stringCatalog(file.name)) readCatalog(file.source)
      if(languageOf(file.name)) readStrings(file.source,file.name)
      if(colorFile(file.name) && (length > 65536 || !colorVariants(file.source,file.name)))
        throw Error('Expected a color set with RGB or grayscale components up to 64 KiB.')
    }
  }
  for(const name of modules.values()){
    if(!files.some(f=>f.module===name&&f.name.endsWith('.swift')))throw Error('Missing Swift sources for '+name+'.')
  }
  for(const file of files){
    const table=stringsTable(file.name)
    if(table&&names.has(catalogKey({...file,name:table+'.xcstrings'}).normalize().toLowerCase()))
      throw Error('Select either '+table+'.xcstrings or the corresponding .strings files in this target.')
  }
  if (images > MAX_IMAGES) throw Error('Images exceed '+(MAX_IMAGES>>20)+' MiB including media')
  return files
}

function linkLibraries(template,files,objects){
  const names=[...new Set(files.map(f=>f.module).filter(Boolean))].sort()
  if(!names.length)return template
  const id=n=>'B'+n.toString(16).toUpperCase().padStart(23,'0')
  const reference=id(0),frameworks=id(1),products=[],buildFiles=[]
  objects.push('  '+reference+' = {isa = XCLocalSwiftPackageReference; relativePath = PocketLibraries; };')
  for(const [index,name] of names.entries()){
    const product=id(2+index*2),file=id(3+index*2)
    objects.push('  '+product+' = {isa = XCSwiftPackageProductDependency; package = '+reference+'; productName = "'+name+'"; };',
      '  '+file+' = {isa = PBXBuildFile; productRef = '+product+'; };')
    products.push(product)
    buildFiles.push(file)
  }
  objects.push('  '+frameworks+' = {isa = PBXFrameworksBuildPhase; buildActionMask = 2147483647; files = ('+buildFiles.join(',')+'); runOnlyForDeploymentPostprocessing = 0; };')
  return template.replace('isa = PBXProject;', 'isa = PBXProject; packageReferences = ('+reference+');')
    .replace('isa = PBXNativeTarget;', 'isa = PBXNativeTarget; packageProductDependencies = ('+products.join(',')+');')
    .replace('buildPhases = (','buildPhases = ('+frameworks+',')
}

export function xcodeProject(template, files) {
  validate(files)
  const redundant=[...legacyIdentityFiles(files)]
  const exclusions=redundant.length?' EXCLUDED_SOURCE_FILE_NAMES = ('+redundant.map(name=>'"'+name+'"').join(',')+');':''
  const references = [],
    sources = [],
    objects = [],
    resources = []
  const variants=new Map(),regions=new Set()
  let translations
  for(const file of files){
    if(file.module)continue
    const name=languageFile(file.name)
    if(name){
      const lang=languageOf(file.name)
      if(!variants.has(name))variants.set(name,[])
      variants.get(name).push(lang)
      regions.add(lang)
    }else if(stringCatalog(file.name)){
      const catalog=readCatalog(file.source)
      if(!translations||file.name==='Localizable.xcstrings')translations=catalog
      for(const lang of catalog.tables.keys())regions.add(lang)
    }
  }
  const entries = files.filter((f) => !f.module && !artworkFile(f.name) && !colorFile(f.name) && !languageOf(f.name) && !copiedResource(f.name))
  for(const name of new Set(files.filter(f=>!f.module&&copiedResource(f.name)).map(f=>f.name.split('/')[0])))
    entries.push({name,folder:true})
  if (files.some(f=>!f.module && (artworkFile(f.name)||colorFile(f.name)))) entries.push({ name: 'Assets.xcassets' })
  for(const name of variants.keys())entries.push({name})
  let childIndex=0
  const extension=files.some(f=>f.activity==='widget')
  const widgetSources=[]
  let widgetAssets
  entries.forEach(({ name,activity,folder }, i) => {
    const id = (offset) => 'A' + (i * 2 + offset).toString(16).toUpperCase().padStart(23, '0')
    references.push(id(1))
    if(variants.has(name)){
      const type=name.endsWith('dict')?'text.plist.stringsdict':'text.plist.strings'
      const children=variants.get(name).map(lang=>{
        const child='C'+(++childIndex).toString(16).toUpperCase().padStart(23,'0')
        objects.push('  '+child+' = {isa = PBXFileReference; lastKnownFileType = '+type+'; name = "'+lang+'"; path = "'+lang+'.lproj/'+name+'"; sourceTree = "<group>"; };')
        return child
      })
      objects.push('  '+id(1)+' = {isa = PBXVariantGroup; children = ('+children.join(',')+'); name = "'+name+'"; sourceTree = "<group>"; };')
      objects.push('  '+id(2)+' = {isa = PBXBuildFile; fileRef = '+id(1)+'; };')
      resources.push(id(2))
      return
    }
    const image = name === 'Assets.xcassets'
    const type = folder?'folder':binaryFile(name)?'file':dataModelFile(name)?'wrapper.xcdatamodel':stringCatalog(name)?'text.json.xcstrings':name.endsWith('.plist')?'text.plist.xml':bundleFile(name) ? (name.endsWith('.json') ? 'text.json' : 'text') : image
      ? 'folder.assetcatalog'
      : name.endsWith('.metal')
        ? 'sourcecode.metal'
        : 'sourcecode.swift'
    if (folder || image || bundleFile(name)||stringCatalog(name)) resources.push(id(2))
    else if(activity!=='widget')sources.push(id(2))
    if(activity)widgetSources.push(id(1))
    if(image)widgetAssets=id(1)
    objects.push(
      '  ' +
        id(1) +
        ' = {isa = PBXFileReference; lastKnownFileType = ' +
        type +
        '; path = "' +
        name +
        '"; sourceTree = "<group>"; };',
    )
    if(activity!=='widget')objects.push('  ' + id(2) + ' = {isa = PBXBuildFile; fileRef = ' + id(1) + '; };')
  })
  if(extension){
    const info=appInfo(files)
    template=embedActivities(template,objects,widgetSources,widgetAssets,
      info?.CFBundleShortVersionString??'1.0',info?.CFBundleVersion??'1')
  }
  const project = linkLibraries(template,files,objects)
    .replaceAll('ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS = YES;',assetConflict(files)?'ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS = NO;':'$&')
    .replaceAll('PRODUCT_NAME = Pocket;', 'PRODUCT_NAME = Pocket;'+infoSettings(files)+exclusions+
      (isolatesApp(files)?' SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor;':'')+
      (swift6App(files)?' SWIFT_VERSION = 6.0;':''))
    .replace('developmentRegion = en;',translations?'developmentRegion = "'+translations.sourceLanguage+'";':'developmentRegion = en;')
    .replace('knownRegions = (en, Base);','knownRegions = ('+Array.from(new Set(['en','Base',...regions])).map(s=>'"'+s+'"').join(', ')+');')
    .replaceAll('IPHONEOS_DEPLOYMENT_TARGET = 17.0;', 'IPHONEOS_DEPLOYMENT_TARGET = '+minimumIOS(files)+';')
    .replace(/^  100000000000000000000005 = .*$/m, objects.join('\n'))
    .replace(/^  100000000000000000000008 = .*$/m, '')
    .replace('100000000000000000000005,', references.join(',') + ',')
    .replace('100000000000000000000008)', sources.join(',') + ')')
    .replace('files = (/* resources */);', 'files = (' + resources.join(',') + ');')
  if (
    !sources.every((id) => project.includes(id + ')') || project.includes(id + ',')) ||
    !resources.every((id) => project.includes(id + ')') || project.includes(id + ','))
  )
    throw Error('Incompatible Xcode template. Restart the server.')
  return project
}
