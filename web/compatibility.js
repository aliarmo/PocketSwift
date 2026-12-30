import { platformSource, bridgeModules, swiftModules, localRenderers } from './platform.js'
import { swiftCode, withoutPreviews } from './swift.js'
import { fileLabel } from './project.js'

const apple = new Set([
  'AppKit','ARKit','AVKit','CloudKit',
  'Contacts','CoreHaptics','CoreImage','CoreMotion','CoreServices','CoreText',
  'Darwin','EventKit','GameKit','ImageIO','Intents','LocalAuthentication',
  'MediaPlayer','MetalKit','MusicKit','NaturalLanguage','Network','NotificationCenter',
  'OSAKit','Photos','QuartzCore','QuickLook','RealityKit','SafariServices','Security','SensorKit',
  'SpriteKit','Speech','Vision','WatchConnectivity','WatchKit',
])
const libraries = new Set([
  'Alamofire','ComposableArchitecture','Dependencies','Factory','Firebase','FirebaseCore',
  'FirebaseFirestore','FirebaseFirestoreSwift','FirebaseAuth','FirebaseAnalytics',
  'FirebaseCrashlytics','FirebaseStorage','FirebaseMessaging','Kingfisher','Lottie','NukeUI','RealmSwift',
  'SDWebImageSwiftUI','SnapKit','SwiftUIIntrospect','SwiftyJSON','Supabase','CloudStorage','CornerStacks',
])
const notes = {
  Compression:'Compression supports raw DEFLATE buffer decoding for ZIP entries, up to 16 MiB per buffer.',
  BackgroundTasks:'Imports are accepted. The browser does not run system-scheduled background tasks.',
  CryptoKit:'Local SHA-256 and HMAC-SHA256 use the preview worker. Use synthetic input only. Other CryptoKit APIs are unavailable.',
  SwiftUICore:'Browser previews use the SwiftUI bridge. Some Apple SDKs reject direct imports of SwiftUICore.',
  Photos:'The preview can use photos you choose and captures you authorize in the browser. It cannot enumerate your device library.',
  PDFKit:'Extracts text from simple, unencrypted PDFs with classic cross-reference tables. Complex fonts, scans and incremental updates may need iOS.',
  LocalAuthentication:'Device authentication is unavailable. The preview cannot unlock content with biometrics or a passcode.',
  Vision:'Vision reads a single EAN-13, EAN-8 or UPC-E from a local bitmap in supported browsers. Text recognition returns an error. Images stay local.',
  Network:'Path monitors follow the simulated Wi-Fi connection in Display. No host interfaces or sockets are exposed.',
  VisionKit:'The document scanner reports unsupported. No camera session is started.',
  CloudKit:'iCloud is signed out. Apps can use local data. Remote records, invites and synchronization are unavailable.',
  Darwin:'POSIX operations are restricted to WASI and the current preview’s virtual files. File locks coordinate local handles only.',
  Glibc:'POSIX operations are restricted to WASI and the current preview’s virtual files. File locks coordinate local handles only.',
  WatchConnectivity:'No paired watch is available. WCSession reports unsupported and sends no messages.',
  CoreHaptics:'Hardware haptic patterns are unavailable. The browser does not vibrate.',
  GameplayKit:'GKGaussianDistribution provides local random samples. Other GameplayKit systems are unavailable.',
  _NumericsShims:'PocketSwift supplies a Swift math bridge for this pinned Swift Numerics version. Imported C code is never built.',
  TipKit:'Basic tips and popovers keep dismissals by tip type for the current preview session.',
  HealthKit:'The preview reports Health data as unavailable. It cannot authorize access, read samples or save workouts.',
  CoreTransferable:'Export a file or data representation with ShareLink. Sharing stays in the browser and requires confirmation.',
  SQLite3:'SQLite runs in WebAssembly. Files in the preview Documents and Library directories survive Restart. No system databases, WAL or loadable extensions.',
  CSQLite:'SQLite runs inside the worker. The default GRDB pool uses a rollback journal and serialized access. WAL, parallel reads and loadable extensions require iOS.',
  AppIntents:'Intent parameters, queries and perform() run only when the app calls them. No system Shortcuts, Siri registration or external actions.',
  CoreData:'Core Data uses a preview-local object store. SQLite files, migrations and CloudKit sync need iOS.',
  SwiftData:'SwiftData uses a local store in this preview. CloudKit sync and full schema migration need iOS.',
  MapKit:'MapKit draws coordinates and annotations over a local grid. It does not fetch Apple map tiles.',
  UserNotifications:'Notification requests stay inside this app. No device notifications are scheduled.',
  WidgetKit:'Linked Live Activity views can render in the preview. Other widget invalidations stay local. Home Screen timelines are unavailable.',
  ActivityKit:'Activities and updates run locally during this preview. No push tokens, device notifications, app groups or background execution.',
  WebKit:'Web views show article text. Scripts, sign-in and browser cookies are unavailable.',
  SafariServices:'Reader sheets use the same local responses as URLSession. No scripts or browser session.',
  Security:'Keychain operations return unavailable. Do not enter real credentials in a preview.',
  CoreFoundation:'Darwin notifications stay in this preview. Tokenization uses browser word and sentence boundaries. Phonetic transcriptions are unavailable.',
  AVFoundation:'Audio engines play PCM buffers through Web Audio. Speech needs a local voice. Hardware capture sessions have no attached device. Recording and device audio routing require iOS.',
  QuartzCore:'Monotonic media time is available. Layer trees and Core Animation need iOS.',
  CoreMotion:'Use Display options to send simulated orientation updates. The preview never reads device sensors.',
  AVKit:'VideoPlayer uses local video data and browser codecs. Streaming playlists, protected media and device routing are unavailable.',
  CoreMedia:'Preview playback supports finite CMTime values. Hardware clocks and sample buffers need iOS.',
  AudioToolbox:'System sound requests use the same silent visual cue as haptic feedback. No speaker or vibration is activated.',
  MediaPlayer:'Now Playing metadata stays inside the preview. No system audio, media library or remote controls.',
  StoreKit:'Reviews use a local prompt. Products, purchases, refunds and entitlements are unavailable.',
  PassKit:'Payment buttons invoke local actions only. Apple Pay is unavailable and no payment can be authorized.',
  AuthenticationServices:'Authorization requests return cancellation. No sign-in, passkeys or system credentials. Use dummy input only.',
  WeatherKit:'Weather requests return an unavailable service error. No location is sent and no live forecast is fetched.',
  CloudStorage:'CloudStorage uses local values without iCloud sync.',
}
const fileCache=new WeakMap()
const directive=/^[ \t]*#(if|elseif|else|endif)\b|(?:^|;)[ \t]*(?:(?:@testable|@_exported|@_implementationOnly|@preconcurrency|public|internal|private|fileprivate|package)[ \t]+)*import[ \t]+(?:(?:class|struct|protocol|enum|typealias|func|var|let)[ \t]+)?([a-zA-Z_]\w*)/gm
export function inspectFile(file,local,key=[...local].sort().join(','),debug=true){
  if(!debug)key='release:'+key
  const cached=fileCache.get(file)
  if(cached?.source===file.source && cached.key===key)return cached
  let raw=file.source
  if(raw.includes('#Preview')){
    try {raw=withoutPreviews(raw)}catch{/* Show the ordinary Swift error on Run. */}
  }
  let code=swiftCode(raw)
  code=platformSource(code,code,local,debug)
  let nesting=0,line=1,from=0
  const imports=[]
  for(const token of code.matchAll(directive)){
    if(token[1]){
      if(token[1]==='if')nesting++
      if(token[1]==='endif')nesting=Math.max(0,nesting-1)
      // If Swift alone can decide this condition, leave it to the build.
      continue
    }
    if(nesting)continue
    const name=token[2],index=token.index+token[0].lastIndexOf(name)
    for(;from<index;from++)if(code.charCodeAt(from)===10)line++
    imports.push({name,line,index})
  }
  const entry={key,source:file.source,imports,network:/\bURLSession(?:DataTask|Task|Configuration)?\b/.test(code),
    socket:imports.some(item=>item.name==='Network')&&code.match(/\bNW(?:Connection(?:Group)?|Browser|Listener|ProtocolTCP|ProtocolUDP|Parameters)\b/)?.[0],
    ownsModel:/@(?:SwiftUI\.)?ObservedObject\b[^{};\n]*\bvar\s+\w+[^={};\n]*=\s*\p{Lu}\w*\s*\(/u.test(code)}
  fileCache.set(file,entry)
  return entry
}

export function inspectProject(files){
  const report=inspectConfiguration(files,true)
  // Developer-only test harnesses sometimes import frameworks that the app
  // itself doesn't ship. Only select Release if it resolves every missing
  // import. Keep the original diagnostic for any unresolved project.
  if(report.missing.length&&files.some(f=>f.name.endsWith('.swift')&&/^\s*#(?:if|elseif)\b[^\n]*\bDEBUG\b/m.test(f.source))){
    const release=inspectConfiguration(files,false)
    if(!release.missing.length){
      release.release=true
      release.partial.unshift('Preview uses the Release configuration. Debug requires '+report.missing.map(m=>m.name).join(', ')+'.')
      return release
    }
  }
  return report
}
function inspectConfiguration(files,debug){
  const local=new Set(files.map(f=>f.module).filter(Boolean))
  const renderers=localRenderers(files)
  const key=[...local].sort().join(',')
  const missing=new Map(), partial=new Set(), supported=new Set()
  if(renderers.has('Charts'))partial.add('The vendored Charts library uses a browser adapter for pie charts. Native builds and Xcode exports keep the original library.')
  if(renderers.has('Lottie'))partial.add('The browser plays a subset of Lottie 2D shape layers. Native builds and Xcode exports keep the original library.')
  if(renderers.has('Kingfisher'))partial.add('KFImage in the browser uses local images, sample data or approved GET requests with a memory cache. Native builds and Xcode exports keep Kingfisher.')
  let swift=0,network=false
  for (const file of files) {
    if(!file.name.endsWith('.swift'))continue
    swift++
    if(renderers.has(file.module))continue
    const analysis=inspectFile(file,local,key,debug)
    if(analysis.ownsModel)partial.add('Inline @ObservedObject constructors keep their model while the view is mounted. Injected models still follow the parent.')
    if(analysis.network)network=true
    for(const match of analysis.imports) {
      const {name}=match
      if(notes[name]&&(!local.has(name)||name==='CloudStorage'||name==='_NumericsShims'))partial.add(notes[name])
      if(name==='Network'&&analysis.socket&&!local.has(name)){
        const type=analysis.socket
        if(!missing.has(type))missing.set(type,{name:type,system:true,known:true,uses:[],
          fix:'Network path monitoring is supported. Use an isolated preview for views that need raw sockets, listeners or local service discovery.'})
        missing.get(type).uses.push({...match,name:type,file:fileLabel(file)})
        continue
      }
      if(local.has(name)||bridgeModules.has(name)||swiftModules.has(name)) {
        supported.add(name)
        continue
      }
      if(!missing.has(name)){
        const system=apple.has(name)
        const known=system||libraries.has(name)
        let fix=system
          ? 'This Apple framework needs iOS. Choose an iOS build when available, or select a preview target that does not import it.'
          : 'Include its local Package.swift or drop the app and the GitHub source ZIP for the revision pinned in Package.resolved together. Only Swift source targets are compiled.'
        if(name==='CloudStorage'||name==='CornerStacks')
          fix='Include the selected Xcode project and its matching Package.resolved. Only exact bundled revisions are linked offline.'
        if(name.startsWith('Firebase')||name==='RealmSwift'||name==='ComposableArchitecture')
          fix='This package needs additional integration. Open a standalone UI target with local data, or build the full project in Xcode.'
        missing.set(name,{name,system,known,fix,uses:[]})
      }
      missing.get(name).uses.push({file:fileLabel(file),...match})
    }
  }
  if(network)partial.add('Network calls use local responses unless the host permits an origin and you approve a request.')
  return {swift,resources:files.length-swift,modules:[...local].sort(),partial:[...partial],supported:[...supported].sort(),missing:[...missing.values()]}
}

export function blockingImports(report) {
  const issues=report.missing.filter(m=>m.known)
  if(!issues.length)return ''
  const lines=issues.slice(0,8).map(({name,uses:[location]})=>
    location.file+':'+location.line+': '+name+' is unavailable for this browser target.')
  return lines.join('\n')+'\n'+issues[0].fix
}
