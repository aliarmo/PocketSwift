import { readFile, readdir, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { createHash } from 'node:crypto'
import { colorEffects } from './metal.js'
import { validate, colorFile, artworkFile, catalogKey, assetPath, assetIdentifier, declaredColorProperties } from './web/project.js'
import { colorVariants } from './web/colors.js'
import {activityEntry} from './web/live-activity.js'
import { swiftCode, withoutPreviews } from './web/swift.js'
import { platformSource, localImportPattern, localRenderers } from './web/platform.js'
import { inspectProject, blockingImports } from './web/compatibility.js'
import {infoDictionary} from './web/info.js'
import {adaptManaged,managedTypes,managedSchema} from './managed.js'
import {dataModelFile,legacyIdentityFiles,readDataModel} from './web/data-model.js'
import { adaptFoundation, adaptActions, adaptIntegerWidth, adaptModuleAccess, aliasImports, storeTransactions, adaptURLReads, dataRead } from './swift-compat.js'
import { textInputAdapters } from './text-input.js'
import {moduleDirectories} from './web/modules.js'
import { databaseSources, databaseSource } from './database-library.js'
import { CompiledModules } from './module-cache.js'

const cache = new Map()
const pending = new Map()
const compiledModules = new CompiledModules()
export const moduleCacheStats = () => compiledModules.stats
const waiting = []
const maxBytes = 64 * 1024 * 1024
let cachedBytes = 0
let free = availableParallelism() >= 8 ? 2 : 1

// Share even a cold build across tabs and exports. Keep active swiftc
// processes bounded. A cache hit never waits for another project's linker.
async function scheduledBuild(key, swift, resources, compact) {
  if (free) free--
  else await new Promise((resolve) => waiting.push(resolve))
  try {
    const data = await buildProgram(swift, resources, compact)
    if (data.length <= maxBytes) {
      while (cache.size >= 16 || cachedBytes + data.length > maxBytes) {
        const oldest = cache.keys().next().value
        cachedBytes -= cache.get(oldest).length
        cache.delete(oldest)
      }
      cache.set(key, data)
      cachedBytes += data.length
    }
    return data
  } finally {
    pending.delete(key)
    if (waiting.length) waiting.shift()()
    else free++
  }
}

// Emit symbols in the temporary launcher only. Names are validated to contain
// neither string delimiters nor Swift escapes. No catalog JSON becomes code.
export function catalogSymbols(files) {
  const properties = new Map(), values = []
  const images=new Map()
  const resources=new Map()
  const typed=new Set(files.filter(f=>f.name.endsWith('.swift') &&
    /\b(?:(?:UI)?(?:Image|Color)(?:Resource|\s*\(\s*(?:resource\s*:\s*)?\.))/.test(f.source)).map(f=>f.module))
  function resource(module,type,symbol,literal,namespace,filename){
    if(!typed.has(module)||!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(symbol))return
    const name=module??''
    if(!resources.has(name))resources.set(name,new Map())
    const types=resources.get(name)
    if(!types.has(type))types.set(type,new Map())
    const root=types.get(type)
    if(!root.has(symbol))root.set(symbol,literal)
    // Xcode's provides-namespace flag also creates a nested resource
    // enum per folder (e.g. ImageResource.Palette.Ocean.stone).
    if(!namespace)return
    const path=namespace.split('/').map(part=>assetIdentifier(part).replace(/^./u,c=>c.toUpperCase()))
    const member=assetIdentifier(filename)
    if(![...path,member].every(s=>/^[\p{L}_][\p{L}\p{N}_]*$/u.test(s)))return
    let group=root
    for(const part of path){
      if(!group.has(part))group.set(part,new Map())
      group=group.get(part)
      if(!(group instanceof Map))return
    }
    if(!group.has(member))group.set(member,literal)
  }
  const aliases=[]
  const builtin = new Set(['red','orange','yellow','green','mint','teal','cyan','blue','indigo','purple','pink','brown','white','black','gray','clear','primary','secondary','accentColor','tint','catalog'])
  const declared=new Set()
  for(const module of new Set(files.filter(f=>colorFile(f.name)).map(f=>f.module))){
    for(const id of declaredColorProperties(files,module))declared.add((module??'')+'/'+id)
  }
  function property(module,symbol,literal,namespace,filename){
    resource(module,'ColorResource',symbol,literal,namespace,filename)
    const name=module??''
    const key=name+'/'+symbol
    if(builtin.has(symbol)||declared.has(key))return
    declared.add(key)
    if(!properties.has(name))properties.set(name,[])
    properties.get(name).push('static var `'+symbol+'`: SwiftUI.Color { SwiftUI.Color('+literal+') }')
  }
  for(const file of files){
    const {name,source,module}=file
    if(artworkFile(name)){
      const key = catalogKey(file)
      const stem = key.replace(/(?:@dark)?(?:@[23]x)?\.[^.]+$/,'')
      images.set(key,stem)
      images.set(stem,stem)
      resource(module,'ImageResource',assetIdentifier(stem.split('::').at(-1)),JSON.stringify(stem),file.namespace,stem.split('/').at(-1))
    }
    if(!colorFile(name)) continue
    const stem = assetPath(file).slice(0,-'.colorset'.length)
    const literal = JSON.stringify(catalogKey(file).slice(0,-'.colorset'.length))
    const pair = colorVariants(source,name)
    if (!pair) continue
    values.push(literal+': ('+pair.join(',')+')')
    const symbol = assetIdentifier(stem)
    if(!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(symbol)) continue
    if(symbol.endsWith('Color')&&symbol.length>5)aliases.push([module,symbol.slice(0,-5),literal])
    property(module,symbol,literal,file.namespace,stem.split('/').at(-1))
  }
  // Xcode shortens a trailing "Color" when producing Color asset symbols.
  // Always prefer an actual asset with the shorter name.
  for(const fields of aliases)property(...fields)
  const extensions=Object.fromEntries([...properties].map(([module,items])=>
    [module,'\nextension SwiftUI.ShapeStyle where Self == SwiftUI.Color {\n'+items.join('\n')+'\n}\n']))
  for(const [name,types] of resources){
    for(const [type,symbols] of types){
      const members=(group,owner)=>[...group].map(([symbol,value])=>value instanceof Map ?
        'enum `'+symbol+'` {\n'+members(value,'SwiftUI.'+type).join('\n')+'\n}' :
        'static var `'+symbol+'`: '+owner+' { '+owner+'(name:'+value+') }')
      const items=members(symbols,'Self')
      extensions[name]=(extensions[name]??'')+'\nextension SwiftUI.'+type+' {\n'+items.join('\n')+'\n}\n'
    }
  }
  return {
    install: (values.length ? 'SwiftUI.Color.catalog = ['+values.join(',')+']; ' : '')+
      (images.size ? 'SwiftUI.UIImage.assets = ['+[...images].map(([key,stem])=>JSON.stringify(key)+':'+JSON.stringify(stem)).join(',')+']; ' : ''),
    extension: extensions['']??'',
    libraries: extensions,
  }
}

export async function compile(files, {fast = false, artworkReferences=false} = {}) {
  validate(files,{artworkReferences})
  const models=files.filter(f=>dataModelFile(f.name)).map(readDataModel)
  const omit=legacyIdentityFiles(files)
  const renderers=localRenderers(files)
  const swift = files.filter(f=>f.name.endsWith('.swift') && !renderers.has(f.module) && (f.module||!omit.has(f.name)))
  const report = inspectProject(files)
  const release = !!report.release
  const missing = blockingImports(report)
  if (missing) throw Error(missing)
  const colors = catalogSymbols(files)
  // An explicit build hint opts in only the target that requests it.
  // Arbitrary imported projects retain full Foundation behavior by default.
  const compact =
    process.env.POCKET_ICU !== 'full' &&
    swift.some((f) => /^\/\/ PocketSwift: calendar-data-only\s*$/m.test(f.source))
  const hash = createHash('sha256').update(compact ? 'calendar' : 'default')
  const runtime = (await readdir('runtime')).filter((f) => f.endsWith('.swift')).sort()
  runtime.push(...(await readdir('runtime/overlays')).filter(f=>f.endsWith('.swift')).sort().map(f=>'overlays/'+f))
  const [effects, script, modules] = await Promise.all([
    colorEffects(files),
    readFile('compile.sh'),
    Promise.all([...runtime.map(f=>join('runtime',f)), 'scripts/prepare-models.swift','scripts/prepare-models.sh','scripts/sqlite.sh',
      'scene/src/bin/swift-build.rs','web/system-sqlite.js','database-library.js'].map((f) => readFile(f))),
  ])
  for (const source of modules) hash.update(source)
  const bridge = hash.update(script).update(release?'release':'debug').copy().digest('hex')
  // The app is the only module built differently in the two modes. Reuse the
  // optimized bridge and dependencies, never a final program from another mode.
  const key = hash.update(fast ? 'fast' : 'optimized').update(JSON.stringify([...renderers])).update(effects).update(JSON.stringify(colors)).update(JSON.stringify(models)).update(JSON.stringify(swift)).digest('hex')
  const cached = cache.get(key)
  if (cached) {
    cache.delete(key)
    cache.set(key, cached)
    return cached
  }
  if (!pending.has(key)) pending.set(key, scheduledBuild(key, swift, {effects,colors,bridge,schemas:models,fast,renderers,release}, compact))
  return pending.get(key)
}

async function buildProgram(swift, {effects,colors,bridge,schemas,fast,renderers,release}, compact) {
  const entry =
    /@main\s+(?:(?:public|internal|private|final)\s+)*struct\s+([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(?:SwiftUI\.)?App\b/gu
  const delegate=/@(?:UIApplicationMain|main)\s+(?:(?:public|internal|private|final|@MainActor)\s+)*class\s+([\p{L}_][\p{L}\p{N}_]*)\s*:[^{}]*\bUIApplicationDelegate\b/gu
  const windowDelegate=/\bclass\s+([\p{L}_][\p{L}\p{N}_]*)\s*:[^{}]*\bUIWindowSceneDelegate\b/gu
  const modules=moduleDirectories(swift)
  const database=databaseSources(swift)
  const available=renderers.size?new Set([...modules.keys(),...renderers]):modules
  const projectImports=localImportPattern(renderers)
  const sourcesToBuild = swift.filter(f=>!database.length||f.module!=='GRDB').map(({ name, source,module,activity }) => {
    if (source.includes('#if')) source=platformSource(source,swiftCode(source),available,!release)
    source = withoutPreviews(source)
    const masked = swiftCode(source)
    const extension=activity==='widget'&&masked.match(activityEntry)
    if(extension)source=source.slice(0,extension.index)+'     '+source.slice(extension.index+5)
    const apps = module||activity==='widget' ? [] : [
      ...Array.from(masked.matchAll(entry),m=>({index:m.index,name:m[1],length:5})),
      ...Array.from(masked.matchAll(delegate),m=>({index:m.index,name:m[1],legacy:true,length:m[0].startsWith('@main')?5:'@UIApplicationMain'.length})),
    ]
    return { name, source, masked, apps,module,extension }
  })
  if (sourcesToBuild.flatMap((f) => f.apps).length !== 1)
    throw Error(
      'Expected one @main struct Name: App, a #Preview, ContentView or a single SwiftUI View.',
    )
  const extensions=sourcesToBuild.filter(f=>f.extension)
  if(extensions.length>1)throw Error('Choose an app with a single Live Activity extension.')
  const register=extensions.length?'_pocketRegisterActivities(); ':''
  const legacy=sourcesToBuild.some(f=>f.apps.some(a=>a.legacy))
  const collections=sourcesToBuild.some(f=>!f.module&&/\b(?:UICollectionView\w*|UIHostingConfiguration|NSDiffableDataSourceSnapshot)\b/.test(f.masked))
  const appDelegate=legacy||collections||sourcesToBuild.some(f=>!f.module&&/\b(?:UIApplicationDelegateAdaptor|UIApplicationDelegate|UIResponder|UIWindowScene|connectedScenes)\b/.test(f.masked))
  const scenes=appDelegate?sourcesToBuild.flatMap(f=>f.module?[]:Array.from(f.masked.matchAll(windowDelegate),m=>m[1])):[]
  if(legacy&&scenes.length>1)throw Error('Choose an app target with a single UIWindowSceneDelegate.')
  // UIKit instantiates the class returned by the delegate. WASI has no
  // Objective-C runtime, so bind the actual target classes ahead of time.
  const sceneRegistration=scenes.length?
    (legacy?'':'PocketSceneConnection.make = { type in '+
      scenes.map(name=>'if type == '+name+'.self { return '+name+'() }; ').join('')+'return nil }; ')+
    (sourcesToBuild.some(f=>!f.module&&/\bopenURLContexts\b/.test(f.masked))?'PocketSceneConnection.receivesURLs = true; ':''):''
  const safari=sourcesToBuild.some(f=>/\bimport\s+SafariServices\b/.test(f.masked))
  const webKit=safari||sourcesToBuild.some(f=>/\bimport\s+WebKit\b/.test(f.masked))
  const documentScenes=sourcesToBuild.some(f=>/\b(?:DocumentGroup|DocumentGroupLaunchScene|FileDocumentConfiguration|NewDocumentButton)\b/.test(f.masked))
  // A synchronous app can delegate work to a framework. The document host
  // schedules an autosave even when the editor itself never calls Task.
  const usesTasks = webKit || documentScenes || renderers.has('Kingfisher') || sourcesToBuild.some(({ masked }) =>
    /\b(?:Task|TaskGroup|MainActor|actor|async|await|AsyncImage|[dD]ataTaskPublisher|Transferable|CoreTransferable)\b|\.\s*(?:task|refreshable|dataTask)\b/.test(masked),
  )
  const executor = usesTasks ? 'installWorkerExecutors(); ' : ''
  const dir = await mkdtemp(join(tmpdir(), 'pocketswift-'))
  try {
    const sources = join(dir, 'Sources')
    await mkdir(sources)
    // Optional system types must have one identity across a package and
    // the app, even when both import the same framework. Compile their
    // declarations once, before any user library, in the same bounded LRU.
    const fileAccess=/\b(?:documents?Directory|applicationSupportDirectory|cachesDirectory|atomically|atomic|FileManager|forSecurityApplicationGroupIdentifier|NSSearchPathForDirectoriesInDomains)\b/
    const frameworkChecks = [
      ['Activities',/\bimport\s+ActivityKit\b/],
      ['POSIX',/\bimport\s+(?:Darwin|Glibc)\b/],
      ['CloudKit',/\bimport\s+CloudKit\b/],
      ['Security',/\bimport\s+Security\b/],
      ['Digest',/\bimport\s+CryptoKit\b/],
      ['Autorelease',/\bautoreleasepool\s*[({]/],
      ['Compression',/\bimport\s+Compression\b/],
      ['RunLoopObserver',/\bCFRunLoop(?:Observer\w*|AddObserver|RemoveObserver)\b/],
      ['Expression',/\bNSExpression\s*\(\s*format\s*:/],
      ['MediaPlayer',/\bimport\s+MediaPlayer\b/],
      ['CoreMotion',/\bimport\s+CoreMotion\b/],
      ['Video',/\bimport\s+(?:AVKit|CoreMedia)\b|\b(?:AVPlayer|AVPlayerItem|CMTime|CMTimeGetSeconds|VideoPlayer)\b/],
      ['Log', /\b(?:import\s+(?:OSLog|os)|OSAllocatedUnfairLock)\b/],
      ['Weather', /\bimport\s+WeatherKit\b/],
      ['Authorization', /\bimport\s+AuthenticationServices\b/],
      ['WatchSession', /\bimport\s+WatchConnectivity\b/],
      ['Haptics', /\bimport\s+CoreHaptics\b/],
      ['Vision', /\bimport\s+Vision(?:Kit)?\b/],
      ['PathMonitor',/\bimport\s+Network\b|\bNWPathMonitor\b/],
      ['LocalAuthentication', /\bimport\s+LocalAuthentication\b/],
      ['Distributions', /\bimport\s+GameplayKit\b/],
      ['StoreKit', /\bimport\s+StoreKit\b/],
      ['StoreKitLegacy', /\b(?:SKPayment(?:Transaction|Queue)?|SKProducts?Request|SKProduct)\b/],
      ['PassKit', /\bimport\s+PassKit\b/],
      ['Measurements', /\b(?:MeasurementFormatter|ListFormatter)\b|\.measurement\s*\(\s*width\s*:/],
      ['URLData',dataRead],
      ['PropertyLists',/\bNS(?:Array|Dictionary)\s*(?:\.init\s*)?\(\s*contentsOf(?:File)?\s*:/],
      ['LocalizedAlert',/\balert\s*\(\s*isPresented\s*:[^)]{0,600}\)?\s*,\s*error\s*:/],
    ]
    const services = frameworkChecks.filter(([,test])=>sourcesToBuild.some(f=>test.test(f.masked))).map(([name])=>name)
    if(services.includes('CloudKit')&&sourcesToBuild.some(f=>/\bCKSyncEngine(?:Delegate)?\b/.test(f.masked)))services.push('CloudSync')
    // AVFoundation types referenced by a package and the application must
    // share the same audio session, delegates and playback state.
    if(sourcesToBuild.some(f=>f.module&&/\bimport\s+AVFoundation\b/.test(f.masked))){
      services.push('Audio')
      if(sourcesToBuild.some(f=>f.module&&/\bAVAudio(?:Engine|Node|Time|File|Format|MixerNode|PlayerNode|PCMBuffer|Converter|FrameCount|FramePosition)\b/.test(f.masked)))
        services.push('AudioEngine')
    }
    const textInput=sourcesToBuild.some(f=>/\b(?:UITextView(?:Delegate)?|NSTextContainer|NSTextStorage|UITextInput|NSTextAttachment|UIInputView)\b/.test(f.masked))
    if(textInput)services.push('TextStorage','AttributedText','Paragraph','Undo','TextInput')
    const stringRanges=sourcesToBuild.some(f=>f.masked.includes('enumerateSubstrings')&&/\b(?:NSString|byWords|bySentences)\b/.test(f.masked))
    if(stringRanges)services.push('StringRanges')
    const textAdapters=(textInput||stringRanges)?textInputAdapters(sourcesToBuild):null
    if(textInput&&sourcesToBuild.some(f=>/\bNSKeyed(?:Unarchiver|Archiver)\b/.test(f.masked)))services.push('TextArchive')
    if(sourcesToBuild.some(f=>/\bPHPicker(?:Result|ViewController(?:Delegate)?|Configuration)\b/.test(f.masked)))
      services.push('ItemProvider','PhotoPicker')
    const richMarkdown=sourcesToBuild.some(f=>/\b(?:MarkdownParsingOptions|PresentationIntent)\b/.test(f.masked))
    if(richMarkdown)services.push('AttributedMarkdown')
    const capture=sourcesToBuild.some(f=>/\b(?:AVCapture(?:Session|Photo\w*|Video\w*|DeviceInput|Device\.default)|AVMakeRect|UITapGestureRecognizer)\b/.test(f.masked))
    const bitmap=sourcesToBuild.some(f=>/\b(?:CGContext|CGImageAlphaInfo|CGColorSpaceCreateDeviceRGB|UIGraphicsImageRenderer)\b|\.cropping\s*\(\s*to\s*:|\bUIImage\s*\(\s*contentsOfFile\s*:/.test(f.masked))
    if(bitmap||sourcesToBuild.some(f=>/\b(?:import\s+ImageIO|CGImageSource\w+)\b/.test(f.masked)))services.push('ImageIO')
    if(bitmap||textInput)services.push('Bitmap')
    if(capture)services.push('Capture')
    if(services.includes('ImageIO')||services.includes('Security')||
        sourcesToBuild.some(f=>/\b(?:import\s+CoreFoundation|CFStringTokenizer\w*|CFNotification\w*)\b/.test(f.masked)))services.push('CoreFoundation')
    if(sourcesToBuild.some(f=>/\bCFStringTokenizer\w*/.test(f.masked)))services.push('StringTokenizer')
    if(sourcesToBuild.some(f=>/\bCFNotification\w*/.test(f.masked)))services.push('CFNotifications')
    const customProperties=sourcesToBuild.some(f=>/\bDynamicProperty\b/.test(f.masked))
    // A model defined in a local package has to share its protocol,
    // context and identity with queries declared in the app.
    const packageOverlays=[
      [/\bimport\s+SwiftData\b|@(?:SwiftData\.)?Model\b/,['Undo','Models','Relations']],
      [/\bimport\s+AppIntents\b/,['Intents']],
      [/\bimport\s+Charts\b/,['Charts']],
      [/\bimport\s+UserNotifications\b/,['Reminders']],
      [/\bimport\s+WidgetKit\b/,['WidgetCenter']],
      [/\bimport\s+PDFKit\b/,['AttributedText','PDF']],
      [/\bimport\s+WebKit\b/,['Network','WebView']],
      [/\bimport\s+SafariServices\b/,['Network','WebView','Safari']],
      [/\b(?:URLSession(?:DataTask|Task|Configuration)?|URLRequest|HTTPURLResponse|URLProtocol|AsyncImage(?:Phase)?)\b/,['Network']],
      [/\bAsyncImage(?:Phase)?\b/,['ImageLoader','AsyncImage']],
      [/\bDateFormatter\b/,['DateFormatter']],
      [/\bNumberFormatter\b/,['NumericField']],
      [/\bString\s*(?:\.\s*init\s*)?\(\s*format\s*:/,['Printf']],
      [/\b(?:UIApplication|OpenURLAction|onOpenURL|openURL|Link|NSUserActivity|onContinueUserActivity)\b/,['Application']],
      [/\b(?:ShareLink|SharePreview|fileImporter|fileExporter|UIDocumentPickerViewController|UIActivityViewController|FileDocument|WritableDocument|startAccessingSecurityScopedResource)\b/,['Documents']],
    ]
    for(const [test,names] of packageOverlays)
      if(sourcesToBuild.some(f=>f.module&&test.test(f.masked)))services.push(...names)
    if(renderers.has('Kingfisher')&&sourcesToBuild.some(f=>f.module&&/\bimport\s+Kingfisher(?:SwiftUI)?\b/.test(f.masked)))
      services.push('Network','ImageLoader','Kingfisher')
    if(documentScenes)services.push('Documents','DocumentGroup')
    if(services.includes('Documents')||sourcesToBuild.some(f=>f.module&&fileAccess.test(f.masked)))services.unshift('FileSystem')
    // A package may reference the application's own window and scene.
    // Compile one shared set of delegate types, not a second singleton.
    const windows=/\b(?:UIWindow|UIWindowScene|UIGraphicsImageRenderer|UIImageWriteToSavedPhotosAlbum|windowLevel)\b|\bUIApplication\s*\.\s*shared\s*\.\s*(?:windows|connectedScenes|keyWindow)\b/
    const windowDrawing=sourcesToBuild.some(f=>windows.test(f.masked))||textInput||capture
    if(windowDrawing){
      if(!services.includes('Application'))services.push('Application')
      if(!services.includes('ImageIO'))services.push('ImageIO')
      if(!services.includes('CoreFoundation'))services.push('CoreFoundation')
      services.push('AppDelegate','Bitmap','WindowCapture')
    }
    const usesDateStyle=code=>/\bstyle\s*:\s*(?:Text\s*\.\s*DateStyle\s*)?\.(?:date|time|timer|offset|relative)\b|\bText\s*\.\s*DateStyle\b/.test(code)
    const packageFormatting=richMarkdown&&modules.size>0||sourcesToBuild.some(f=>f.module && (usesDateStyle(f.masked) ||
      /\bspecifier\s*:/.test(f.source)&&f.source.includes('\\(')))
    const usesBundle=/\bBundle\b|\b(?:bundle|in)\s*:\s*\.\s*(?:module|main)\b/
    const sharedBundle=sourcesToBuild.some(f=>f.module&&usesBundle.test(f.masked))
    const shared=modules.size>0 && (services.length>0 || packageFormatting || sharedBundle)
    const libraries=shared?new Map(['PocketFrameworks',...modules.keys()].map((name,i)=>
      [name,String(i).padStart(2,'0')+'.'+name])):modules
    for(const folder of libraries.values())await mkdir(join(dir,'Libraries',folder),{recursive:true})
    if (compact) await writeFile(join(dir, 'calendar-only'), '')
    if (fast) await writeFile(join(dir,'fast-preview'),'')
    if (release) await writeFile(join(dir,'release-configuration'),'')
    if (database.length||sourcesToBuild.some(f=>/\bimport\s+(?:(?:struct|class|func|var|let|typealias|enum)\s+)?(?:SQLite3|CSQLite)\b/.test(f.masked)))
      await writeFile(join(dir,'sqlite'),'')
    // Foundation on wasm32 also links its localization database. Avoid that
    // cost for Date, UUID, Data and Codable, but retry with the full overlay
    // when a project needs formatting, calendar or other Foundation APIs.
    const foundation = /^\s*import\s+Foundation\b/m
    const models=sourcesToBuild.some(f=>/\bimport\s+SwiftData\b|@(?:SwiftData\.)?Model\b/.test(f.masked))
    const managed=schemas.length||sourcesToBuild.some(f=>!f.module && /\bimport\s+CoreData\b/.test(f.masked))
    const charts=sourcesToBuild.some(f=>/\bimport\s+Charts\b/.test(f.masked))
    const asyncImages=sourcesToBuild.some(f=>/\bAsyncImage(?:Phase)?\b/.test(f.masked))
    const imageLoader=asyncImages||renderers.has('Kingfisher')
    const health=sourcesToBuild.some(f=>/\bimport\s+HealthKit\b/.test(f.masked))
    const transfers=sourcesToBuild.some(f=>/\b(?:Transferable|TransferRepresentation|CoreTransferable)\b/.test(f.masked))
    const documents=transfers||sourcesToBuild.some(f=>fileAccess.test(f.masked)||/\b(?:ShareLink|SharePreview|onDrag|onDrop|DropInfo|DropDelegate|NSItemProvider|UIDocumentPickerViewController|UIActivityViewController|UniformTypeIdentifiers|UTType|fileImporter)\b/.test(f.masked))
    const linkModules=new Set(sourcesToBuild.filter(f=>/\b(?:UIApplication|OpenURLAction|onOpenURL|openURL|Link|NSUserActivity|onContinueUserActivity)\b/.test(f.masked)).map(f=>f.module))
    if(appDelegate)linkModules.add(undefined)
    const intents=sourcesToBuild.some(f=>!f.module && /\bimport\s+AppIntents\b/.test(f.masked))
    const calendarView=sourcesToBuild.some(f=>!f.module && /\bUICalendar(?:View|Selection\w*)\b/.test(f.masked))
    const pdf=sourcesToBuild.some(f=>/\b(?:PDFKit|UIGraphicsPDFRenderer)\b/.test(f.masked))
    const positions=pdf&&sourcesToBuild.some(f=>/\b(?:PDFSelection|PDFDisplayBox|characterBounds|bounds\s*\(\s*for\s*:|selection\s*\(\s*for\s*:)/.test(f.masked))
    const localLinks=new Set(sourcesToBuild.filter(f=>/\b(?:struct|enum|class|typealias|protocol)\s+Link\b/.test(f.masked)).map(f=>f.module||''))
    // Locally declared names take precedence over imported SwiftUI names.
    function applicationIn(code,module){
      return localLinks.has(module||'')?code.replace('struct Link: View','struct PocketExternalLink: View'):code
    }
    async function overlay(name){
      const code=await readFile('runtime/overlays/'+name+'.swift','utf8')
      if(name==='Application'&&!shared)return applicationIn(code,'')
      // A target's declaration shadows the imported StoreKit.AppStore.
      if(name==='StoreKit'&&sourcesToBuild.some(f=>!f.module&&/\b(?:struct|enum|class|typealias)\s+AppStore\b/.test(f.masked)))
        return code.replace('enum AppStore {','enum PocketStoreService {')
      if(name==='Charts'){
        let extra=''
        if(sourcesToBuild.some(f=>/\b(?:accessibilityChartDescriptor|AXChartDescriptor\w*|accessibilityName)\b/.test(f.masked)))
          extra+='\n'+await readFile('runtime/overlays/ChartAccessibility.swift','utf8')
        if(sourcesToBuild.some(f=>/\b(?:Chart3D|Chart3DPose|SurfacePlot)\b/.test(f.masked)))
          extra+='\n'+await readFile('runtime/overlays/Surface.swift','utf8')
        return code+extra
      }
      return name==='PDF' && positions ? code.replace('pdfGeometry:Int32=0','pdfGeometry:Int32=1') : code
    }
    const attributes=pdf||sourcesToBuild.some(f=>/\b(?:NSString|NSAttributedString)\b/.test(f.masked))
    const reminders=sourcesToBuild.some(f=>/\b(?:import\s+UserNotifications|UNUserNotificationCenter|UNNotificationRequest)\b/.test(f.masked))
    const widgets=sourcesToBuild.some(f=>/\bimport\s+WidgetKit\b|\bforSecurityApplicationGroupIdentifier\b/.test(f.masked))
    const powerModules=new Set(sourcesToBuild.filter(f=>/\b(?:isLowPowerModeEnabled|NSProcessInfoPowerStateDidChange|NotificationCenter)\b/.test(f.masked)).map(f=>f.module))
    if(appDelegate||managed)powerModules.add(undefined)
    if(renderers.has('Reachability'))powerModules.add(undefined)
    const storeOwners=new Map()
    for(const {masked,module,name} of sourcesToBuild)if(!storeOwners.has(module)&&/\bNSUbiquitousKeyValueStore\b/.test(masked))storeOwners.set(module,name)
    const needsFull = packageFormatting || sourcesToBuild.some(f=>usesDateStyle(f.masked)) || imageLoader || services.some(name=>name!=='Log'&&name!=='URLData') || storeOwners.size > 0 || powerModules.size > 0 || intents || calendarView || models || charts || health || documents || collections || attributes || widgets || reminders || legacy || webKit || sourcesToBuild.some(({ masked, source }) =>
      /\b(?:NSPredicate|NSRange|NSRegularExpression|RelativeDateTimeFormatter|InlinePresentationIntent)\b/.test(masked) ||
      /\b(?:DateFormatter|NumberFormatter|NSLocalizedString|ISO8601DateFormatter|TimeZone|Calendar|Locale|IndexSet|AttributedString|KeyPathComparator|FloatingPointFormatStyle|IntegerFormatStyle|Measurement|Dimension|JSONSerialization|URLSession(?:DataTask|Task|Configuration)?|URLRequest)\b|\bformat\s*:|\.\s*(?:trimmingCharacters|capitalized|formatted|onDelete|onMove)\b/.test(
        masked,
      ) || /\b(?:specifier|format)\s*:/.test(source) && source.includes('\\('),
    )
    const usesFoundation = needsFull || swift.some((f) => foundation.test(f.source))
    async function build(full,allowInferredWidths=true) {
      const module = full ? 'Foundation' : 'FoundationEssentials'
      // IndexSet and printf-style interpolation require the internationalization
      // overlay. Keep its ICU data out of apps using FoundationEssentials alone.
      const overlays = []
      if (full && !packageFormatting) overlays.push('Foundation')
      if (full && sourcesToBuild.some(f=>/\bNumberFormatter\b/.test(f.masked))) overlays.push('NumericField')
      if (full && sourcesToBuild.some(f=>/\bString\s*(?:\.\s*init\s*)?\(\s*format\s*:/.test(f.masked))) overlays.push('Printf')
      if (full && sourcesToBuild.some(f=>/\bDateFormatter\b|\bstyle\s*:\s*\.(?:date|time)\b/.test(f.masked)))
        overlays.push('DateFormatter')
      if (models || managed || sourcesToBuild.some(f=>/\b(?:UndoManager|undoManager)\b/.test(f.masked))) overlays.push('Undo')
      if (models) overlays.push('Models','Relations')
      if (managed) overlays.push('CoreData','ManagedStore','ManagedFetch')
      if (managed && sourcesToBuild.some(f=>!f.module && /\bNSFetchedResultsController\w*\b/.test(f.masked))) overlays.push('FetchedResults')
      const dragging=sourcesToBuild.some(f=>!f.module&&/\b(?:onDrag|onDrop|DropInfo|DropDelegate|NSItemProvider)\b/.test(f.masked))
      if(collections||dragging)overlays.push('ItemProvider')
      if(dragging)overlays.push('DragDrop')
      if (collections) overlays.push('CollectionView')
      if (charts) overlays.push(renderers.has('Charts')?'LegacyCharts':'Charts')
      if (renderers.has('Lottie')) overlays.push('Lottie')
      if (renderers.has('Reachability')) overlays.push('Reachability')
      if (sourcesToBuild.some(f=>/\b(?:TableColumn|TableRow|Table)\s*(?:<|\()/.test(f.masked))) overlays.push('Tables')
      if (health) overlays.push('HealthKit')
      if (sourcesToBuild.some(f=>/\bimport\s+TipKit\b/.test(f.masked))) overlays.push('Tips')
      if (documents) {
        if(!services.includes('FileSystem'))overlays.push('FileSystem')
        overlays.push('Documents')
      }
      if (transfers) overlays.push('Transferable')
      if (intents) overlays.push('Intents')
      if (calendarView) overlays.push('CalendarView')
      if (appDelegate&&!windowDrawing) overlays.push('AppDelegate')
      if (webKit) overlays.push('WebView')
      if (safari) overlays.push('Safari')
      if (sourcesToBuild.some(f=>/\bimport\s+AVFoundation\b/.test(f.masked))) overlays.push('Audio')
      if (sourcesToBuild.some(f=>/\bAVAudio(?:Engine|Node|Time|File|Format|MixerNode|PlayerNode|PCMBuffer|Converter|FrameCount|FramePosition)\b/.test(f.masked))) overlays.push('AudioEngine')
      if (attributes) overlays.push('AttributedText')
      if (pdf) overlays.push('PDF')
      if (reminders) overlays.push('Reminders')
      if (widgets) overlays.push('WidgetCenter')
      // Corelibs Bundle.main traps on WASI even for simple metadata reads.
      // Across modules, Bundle must retain a single type identity even in
      // sources that only accept it as a parameter. Only the static .module
      // accessor belongs to a particular compilation unit.
      const bundleOwners=new Map()
      for(const {masked,module,name} of sourcesToBuild){
        if(!bundleOwners.has(module)&&usesBundle.test(masked))
          bundleOwners.set(module,name)
      }
      const bundle=bundleOwners.size?(await readFile('runtime/overlays/Bundle.swift','utf8'))
        .replace('__POCKET_BUNDLES__',()=>[...bundleOwners.keys()].filter(Boolean).sort()
          .map(key=>'"'+key+'":Bundle(root:"/Pocket.'+key+'.bundle",target:"'+key+'")').join(',')||':')
        .replace('__POCKET_MODELS__',()=>JSON.stringify(schemas.map(s=>s.name)))
        .replace('__POCKET_INFO__',infoDictionary(swift)):''
      if (webKit || imageLoader || sourcesToBuild.some(f=>/\b(?:URLSession(?:DataTask|Task|Configuration)?|URLRequest|URLProtocol)\b/.test(f.masked))) overlays.push('Network')
      if (imageLoader) overlays.push('ImageLoader')
      if (renderers.has('Kingfisher')) overlays.push('Kingfisher')
      if (asyncImages) overlays.push('AsyncImage')
      if(!shared)overlays.push(...services)
      const local=[...new Set(shared?overlays.filter(name=>!services.includes(name)):overlays)]
      let extra = (await Promise.all(local.map(overlay))).join('\n')+colors.extension
      if(appDelegate && services.includes('CloudKit'))
        extra+='\nextension UIScene.ConnectionOptions {var cloudKitShareMetadata:CKShare.Metadata?{nil}}\n'
      const types=managed?managedTypes(sourcesToBuild):[]
      if(managed){
        extra+=managedSchema(schemas,types)
        extra=extra.replace('__POCKET_ENTITIES__',types.map(name=>JSON.stringify(name)+':'+name+'.self').join(',')||':')
      }
      const power=powerModules.size||database.length?await readFile('runtime/overlays/Power.swift','utf8'):''
      const application=linkModules.size&&!services.includes('Application')?await readFile('runtime/overlays/Application.swift','utf8'):''
      const events=linkModules.size && power?await readFile('runtime/overlays/ApplicationEvents.swift','utf8'):''
      const store=storeOwners.size?await readFile('runtime/overlays/KeyValueStore.swift','utf8'):''
      const edits=new Map(sourcesToBuild.filter(f=>/\bshouldChangeCharactersIn\b/.test(f.masked))
        .map(f=>[f.module,f.name]))
      const fieldDelegate=edits.size?await overlay('TextFieldDelegate'):''
      // Each compiled SwiftUI library has its own type lookup scope. Declare
      // the geometry aliases once per such module, not in every source file.
      // A Foundation-only settings module still needs the exact same
      // persistent defaults instance as @AppStorage in the application.
      const importsUI=/\bimport\s+(?:SwiftUI|SwiftUICore|UIKit|Combine|CoreLocation|CoreGraphics|MapKit|UniformTypeIdentifiers|StoreKit|WeatherKit|AuthenticationServices|OSLog|os|SwiftData|AppIntents|Charts|UserNotifications|WidgetKit|PDFKit|Vision|VisionKit|LocalAuthentication)\b|\bUserDefaults\b/
      const owners=new Map()
      for(const f of sourcesToBuild)if(f.module && importsUI.test(f.masked) && !owners.has(f.module))owners.set(f.module,f.name)
      const uiLibraries=new Set(owners.keys())
      // In a mixed module a Foundation-only extension may still extend a
      // type declared in a sibling file. Its access must follow that type.
      const ownedTypes=new Map([...uiLibraries].map(name=>[name,new Set()]))
      for(const {module,masked} of sourcesToBuild){
        const owned=ownedTypes.get(module)
        if(owned)for(const match of masked.matchAll(/\b(?:struct|class|enum|actor|protocol|typealias)\s+([\p{L}_][\p{L}\p{N}_]*)/gu))
          owned.add(match[1])
      }
      const aliasAccess=aliasImports(sourcesToBuild,uiLibraries)
      // A data package may import UIKit only for a Foundation extension,
      // such as String.canOpenURL. Its models still have public members in
      // other files. Avoid making those disappear behind a file-local
      // @testable import just because the extension needs our UI bridge.
      const ownsDeclaration=/\b(?:struct|class|enum|actor|protocol|typealias)\s+[A-Za-z_]/
      const extendsOwned=(library,text)=>[...text.matchAll(/\bextension\s+([\p{L}_][\p{L}\p{N}_]*)/gu)]
        .some(m=>ownedTypes.get(library)?.has(m[1]))
      const uiDefinitions=new Set(sourcesToBuild.filter(({module,masked})=>
        uiLibraries.has(module)&&importsUI.test(masked)&&
        (ownsDeclaration.test(masked)||extendsOwned(module,masked))).map(f=>f.module))
      // Combine.Subscription isn't re-exported by SwiftUI. Avoid shadowing
      // an imported product model with that name (e.g. StoreKit apps).
      const subscriptions=new Set()
      if(!sourcesToBuild.some(f=>/\b(?:class|enum|protocol|struct|typealias|actor)\s+Subscription\b/.test(f.masked))){
        for(const {masked,module} of sourcesToBuild)if(/\bSubscription\b/.test(masked)&&/\bimport\s+Combine\b/.test(masked))
          subscriptions.add(module)
      }
      const generated=new Map([...libraries.keys()].map(name=>[name,[]]))
      if(database.length){
        const folder=join(dir,'Libraries',libraries.get('GRDB'))
        await writeFile(join(folder,'system-sqlite'),'')
        const rows=generated.get('GRDB')
        rows.push(['PocketNotifications.swift','@testable import SwiftUI\nimport Foundation\n'+power])
        for(const file of database)rows.push(['_ps_'+file.name,databaseSource(file)])
        await Promise.all(rows.map(([name,source])=>writeFile(join(folder,name),source)))
      }
      if(shared){
        const names=[...new Set(packageFormatting?['Foundation',...services]:services)]
        // Prefer logical-point geometry and the worker's isolated defaults
        // inside the bridge, without exporting new aliases into client code.
        const imports=services.some(name=>['Models','Intents','Charts','Reminders','WidgetCenter','PDF','Activities','AppDelegate','WebView','Bitmap'].includes(name))?
          ['typealias CGFloat','struct CGRect','struct CGSize','struct CGPoint','class UserDefaults','class Timer','class NSObject']
            .map(item=>'@testable import '+item.replace(' ',' SwiftUI.')+'\n').join(''):''
        const text='@testable import SwiftUI\nimport '+module+'\n'+
          imports+
          (await Promise.all(names.map(overlay))).join('\n')+(sharedBundle?'\n'+bundle:'')
        const filename='PocketFrameworks.swift'
        generated.get('PocketFrameworks').push([filename,text])
        await writeFile(join(dir,'Libraries',libraries.get('PocketFrameworks'),filename),text)
      }
      await Promise.all(
        sourcesToBuild.map(async ({ name, source, masked, apps, extension, module:library }) => {
          const app = apps[0]
          if (app) source = source.slice(0, app.index) + ' '.repeat(app.length) + source.slice(app.index + app.length)
          // Match imports only in code. An identical line in a multiline
          // string must be emitted verbatim, and diagnostics keep their lines.
          let cleaned = '',
            from = 0
          for (const m of masked.matchAll(projectImports)) {
            cleaned += source.slice(from, m.index)
            if(/\b(?:Darwin|Glibc)\b/.test(m[0]))cleaned+='import WASILibc'+(m[0].endsWith(';')?';':'')
            from = m.index + m[0].length
          }
          cleaned += source.slice(from)
          if(services.includes('StoreKit'))cleaned=storeTransactions(cleaned,masked)
          if(services.includes('URLData'))cleaned=adaptURLReads(cleaned)
          // A SwiftUI library can also have ordinary Foundation extension
          // files. Their public members on Int, Date etc. are visible to
          // every source file in the importing target. A testable import
          // grants access to internal members only in the file containing it.
          const usesBridge=importsUI.test(masked)||/\bString\s*\(\s*localized\s*:/.test(masked) ||
            uiLibraries.has(library)&&/\b(?:UserDefaults|CGFloat|CGRect|CGSize|CGPoint|NSObject|Timer|RunLoop)\b/.test(masked)
          const externalExtensions=!usesBridge && /\bextension\s+/.test(masked) &&
            !ownsDeclaration.test(masked) &&
            !/\bimport\s+(?!Foundation\b|Swift\b)/.test(masked) &&
            !extendsOwned(library,masked)
          const needsAccess=uiLibraries.has(library)&&!externalExtensions&&(usesBridge||uiDefinitions.has(library))
          if(textAdapters)cleaned=textAdapters(cleaned,library)
          cleaned=adaptModuleAccess(adaptIntegerWidth(adaptActions(cleaned),!library||usesBridge),needsAccess,uiLibraries)
          if(full) cleaned=adaptFoundation(cleaned)
          if(managed&&!library)cleaned=adaptManaged(cleaned,types)
          const owner=app || (library && owners.get(library)===name)
          const aliases = (owner&&subscriptions.has(library)?'typealias Subscription = SwiftUI.PocketCombineSubscription\n':'')+(
            owner && full
              ? ['CGFloat', 'CGPoint', 'CGSize', 'CGRect', 'NSObject', 'Timer', 'UserDefaults']
                  .map((name) => (name==='NSObject'?'public ':'')+'typealias ' + name + ' = SwiftUI.' + name + '\n')
                  .join('') + 'typealias RunLoop = SwiftUI.Timer.Scheduler\n'
              : '')
          const code =
            aliasAccess(library,masked)+
            (shared&&textInput?
              '@testable import class PocketFrameworks.NSAttributedString\n@testable import class PocketFrameworks.NSMutableAttributedString\n':'')+
            (services.includes('DateFormatter')?
              '@testable import class PocketFrameworks.DateFormatter\n':'')+
            (services.includes('NumericField')?
              '@testable import class PocketFrameworks.NumberFormatter\n':'')+
            (shared&&services.includes('Network')&&/\bURLProtocol\b/.test(masked)?
              '@testable import class PocketFrameworks.URLProtocol\n':'')+
            (sharedBundle?'@testable import class PocketFrameworks.Bundle\n':'')+
            (library && !usesBridge && /\bDispatchQueue\b/.test(masked)?
              '@testable import struct SwiftUI.DispatchQueue\n':'')+
            (library && !usesBridge && /\bThread\s*\./.test(source)?
              '@testable import enum SwiftUI.Thread\n':'')+
            (library && !usesBridge?'':'@testable import SwiftUI\n')+
            (shared?'@testable import PocketFrameworks\n':'')+'import ' +
            module +
            '\n' +
            (/@Observable\b/.test(masked) ? 'import Observation\n' : '') +
            (/\bXMLParser(?:Delegate)?\b/.test(masked) && !/\bimport\s+FoundationXML\b/.test(masked)
              ? 'import FoundationXML\n' : '') +
            aliases +
            '#sourceLocation(file: "' +
            name +
            '", line: 1)\n' +
            cleaned +
            (app
              ? '\n@_cdecl("boot") public func boot() { ' +
                (customProperties?'SwiftUI.customDynamicProperties=true; ':'')+
                executor +
                colors.install + register + sceneRegistration +
                'installEffects(' +
                effects +
                '); start(' +
                (app.legacy?'PocketDelegateApp('+app.name+'(),'+(scenes.length?scenes[0]+'()':'nil')+')':app.name+'()') +
                ') }\n' + extra
              : '')+(extension?'\nfunc _pocketRegisterActivities(){'+extension[1]+'().body'+
                  (extension[2]==='WidgetBundle'?'.body':'')+'.installActivityViews()}\n':'')+
            (owner && linkModules.has(library)?'\n'+applicationIn(application,library)+(powerModules.has(library)?'\n'+events:''):'')+
            (owner && powerModules.has(library)?'\n'+power:'')+
            (owner && library && Object.hasOwn(colors.libraries,library)?colors.libraries[library]:'')+
            (storeOwners.get(library)===name?'\n'+store:'')+
            (edits.get(library)===name?'\n'+fieldDelegate:'')+
            (bundleOwners.get(library)===name?'\n'+(sharedBundle?'':bundle)+
              '\nextension Bundle { static let module = Bundle.pocketResources("'+(library??'')+'") }\n':'')
          const folder=library?join(dir,'Libraries',libraries.get(library)):sources
          // The physical filename must differ from #sourceLocation's name.
          // Otherwise Swift reports a #fileID collision on every module file
          // and can bury the application's first useful diagnostic.
          const diskName=library?'_ps_'+name:name
          if(library) generated.get(library).push([diskName,code])
          await writeFile(join(folder, diskName), code)
        }),
      )
      // Model fixtures can be in another file. Only ask SwiftSyntax to
      // inspect Int fields in modules with an actual out-of-range literal.
      const wideCalls=new Set()
      for(const file of sourcesToBuild){
        for(const match of file.masked.matchAll(/:\s*(-?[0-9][0-9_]{9,})\s*(?=[,)])/g)){
          const number=Number(match[1].replaceAll('_',''))
          if(number>2147483647||number< -2147483648){wideCalls.add(file);break}
        }
      }
      const wideModules=new Set([...wideCalls].map(f=>f.module))
      const decodedIDs=new Set(allowInferredWidths?sourcesToBuild.filter(f=>
        /\b(?:Decodable|Codable)\b/.test(f.masked) && /\blet\s+id\s*:\s*U?Int\b/.test(f.masked)):[])
      const arithmetic=new Set(allowInferredWidths?sourcesToBuild.filter(f=>
        /\bclass\s+/.test(f.masked) && /->\s*Int\s*\{/.test(f.masked) &&
        /\b(?:for|while)\s+/.test(f.masked) && /\bvar\s+\w+\s*(?::\s*Int\s*)?=\s*\d/.test(f.masked)):[])
      const factories=new Set(sourcesToBuild.filter(f=>/(?:<|,)\s*[\p{L}_][\p{L}\p{N}_]*\s*:\s*UIViewController\b/u.test(f.masked)).map(f=>f.module))
      const syntaxFiles=sourcesToBuild.filter(f=>wideCalls.has(f) || decodedIDs.has(f) || arithmetic.has(f) ||
        (/\bUIApplicationDelegate\b/.test(f.masked)&&/\boverride\s+init\s*\(\s*\)/.test(f.masked)) ||
        (factories.has(f.module)&&/\bUIViewController\b/.test(f.masked)) ||
        (wideModules.has(f.module)&&/\bstruct\b/.test(f.masked)&&/:\s*U?Int\b/.test(f.masked)) ||
        /@(?:SwiftUI\.)?Entry\b|\bNSSelectorFromString\s*\(/.test(f.masked) ||
        (models && /@(?:SwiftData\.)?Model(?:Actor)?\b|#Predicate\b/.test(f.masked)) || !f.module && (
        /@(?:SwiftUI\.)?ObservedObject\b/.test(f.masked) ||
        /\bNavigationLink\s*(?:\([^{}]*\)\s*)?\{\s*[A-Z]\w*\s*\(\s*\)\s*\}/.test(f.masked) ||
        (/\bTabView\b/.test(f.masked) && /\btabViewStyle\b/.test(f.masked) && /\.tag\s*\(/.test(f.masked))
      ))
      let inferredWidth=false
      if(syntaxFiles.length){
        const paths=syntaxFiles.map(f=>f.module?join(dir,'Libraries',libraries.get(f.module),'_ps_'+f.name):join(sources,f.name))
        const flags=[...(wideCalls.size?['--wide-fields']:[]),...(decodedIDs.size?['--decoded-ids']:[]),
          ...(arithmetic.size?['--wide-arithmetic']:[])]
        const prepared=await promisify(execFile)('bash',['scripts/prepare-models.sh',...flags,...paths],{timeout:60000,maxBuffer:512000})
        inferredWidth=/Widened (?:decoded ID|arithmetic)/.test(prepared.stdout)
        // Fingerprint the same Swift text that the compiler receives.
        await Promise.all(syntaxFiles.map(async(f,i)=>{
          if(!f.module)return
          const record=generated.get(f.module).find(([name])=>name==='_ps_'+f.name)
          record[1]=await readFile(paths[i],'utf8')
        }))
      }
      // Large app features may live entirely in local libraries. Avoid the
      // optimizer there during a fast preview. Keep the bridge and small
      // libraries reusable between preview and export.
      const fastLibraries=new Set()
      if(fast)for(const [name,records] of generated){
        if(name==='PocketFrameworks'||records.reduce((n,[,text])=>n+Buffer.byteLength(text),0)<65536)continue
        fastLibraries.add(name)
        await writeFile(join(dir,'Libraries',libraries.get(name),'fast-preview'),'')
      }
      const save=await compiledModules.stage(dir,libraries,generated,bridge,fastLibraries)
      let retryWidth=false
      try {
        await promisify(execFile)('bash', ['compile.sh', dir], { timeout: 90000, maxBuffer: 512000 })
      } catch(error) {
        // A protocol or an extension in another file can require an
        // exact Int. Preserve the original type in that case.
        if(!inferredWidth || !/error:.*(?:U?Int64|does not conform|conflicting arguments|could not be inferred|ambiguous)/.test(error.stderr))throw error
        retryWidth=true
      } finally {
        // Cache successful library builds even when a subsequent edit in
        // the application has a syntax error. A cache miss is never fatal.
        if(save) await save().catch(()=>{})
      }
      if(retryWidth)await build(full,false)
    }
    try {
      await build(needsFull)
    } catch (error) {
      if (
        needsFull ||
        !usesFoundation ||
        !/cannot find|has no member|extra argument|incorrect argument label/.test(error.stderr)
      )
        throw error
      await build(true)
    }
    return await promisify(gzip)(await readFile(join(dir, 'app.wasm')), { level: 1 })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
