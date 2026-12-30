import {swiftCode} from './lex.js'

// Only look at iOS extension targets explicitly linked by the chosen app.
// A Today widget, notification service or unrelated sibling's @main must
// never become an entry point of this preview.
export const activityEntry=/@main\s+(?:(?:public|internal|private|@MainActor)\s+)*struct\s+([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(?:WidgetKit\.)?(WidgetBundle|Widget)\b/u
export async function activityExtension(app,readSources) {
  const candidates=app?.linkedExtensions?.()??[]
  if(!candidates.length || candidates.length>16)return
  const sources=await readSources(path=>candidates.some(candidate=>candidate.includes(path)))
  const code=new Map(Array.from(sources,([path,text])=>[path,swiftCode(text)]))
  const matches=candidates.filter(candidate=>{
    const programs=Array.from(code).filter(([path])=>candidate.includes(path)).map(([,text])=>text)
    return programs.some(value=>activityEntry.test(value)) &&
      programs.some(value=>/\bActivityConfiguration\s*\(/.test(value)) &&
      !programs.some(value=>/\b(?:StaticConfiguration|IntentConfiguration|AppIntentConfiguration)\s*\(/.test(value))
  })
  if(matches.length===1)return matches[0]
}

// App extensions get a new, controlled identity, never the upstream
// entitlements, signing settings, Info.plist or executable phases.
export const activityInfo='<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>\n'+
  '<key>CFBundleDisplayName</key><string>Live Activities</string>\n'+
  '<key>CFBundlePackageType</key><string>XPC!</string>\n'+
  '<key>NSExtension</key><dict><key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string></dict>\n'+
  '</dict></plist>\n'
export function activityPlist(bundle,minimumIOS) {
  return activityInfo.replace('<dict>\n','<dict>\n'+
    '<key>CFBundleExecutable</key><string>PocketActivities</string>\n'+
    '<key>CFBundleName</key><string>PocketActivities</string>\n'+
    '<key>CFBundleIdentifier</key><string>'+bundle+'.activities</string>\n'+
    '<key>CFBundleVersion</key><string>1</string>\n'+
    '<key>CFBundleShortVersionString</key><string>1.0</string>\n'+
    '<key>MinimumOSVersion</key><string>'+minimumIOS+'</string>\n')
}

// Synthesize the minimal PBX graph, with independent PBXBuildFiles for the
// same source when it belongs to both targets. All identifiers and paths
// here are generated; none are read from the imported build settings.
export function embedActivities(template,objects,sources,assets,version,build){
  const id=n=>'D'+n.toString(16).toUpperCase().padStart(23,'0')
  const add=(n,fields)=>{
    objects.push('  '+id(n)+' = {isa = '+fields+'; };')
    return id(n)
  }
  const target=id(0)
  const product=add(1,'PBXFileReference; explicitFileType = "wrapper.app-extension"; includeInIndex = 0; path = PocketActivities.appex; sourceTree = BUILT_PRODUCTS_DIR')
  const settings='PRODUCT_NAME = PocketActivities; ALWAYS_SEARCH_USER_PATHS = NO; INFOPLIST_FILE = PocketActivities.plist; GENERATE_INFOPLIST_FILE = YES; '+
    'APPLICATION_EXTENSION_API_ONLY = YES; SKIP_INSTALL = YES; PRODUCT_BUNDLE_IDENTIFIER = org.example.pocket.activities; '+
    'MARKETING_VERSION = "'+version+'"; CURRENT_PROJECT_VERSION = "'+build+'"; TARGETED_DEVICE_FAMILY = "1,2";'
  const configs=['Debug','Release'].map((name,i)=>add(2+i,'XCBuildConfiguration; buildSettings = {'+settings+'}; name = '+name))
  const list=add(4,'XCConfigurationList; buildConfigurations = ('+configs.join(',')+'); defaultConfigurationIsVisible = 0; defaultConfigurationName = Release')
  const phase=(n,type,items)=>add(n,'PBX'+type+'BuildPhase; buildActionMask = 2147483647; files = ('+items.join(',')+'); runOnlyForDeploymentPostprocessing = 0')
  const compile=phase(5,'Sources',sources.map((ref,i)=>add(i+32,'PBXBuildFile; fileRef = '+ref)))
  const resources=phase(6,'Resources',assets?[add(7,'PBXBuildFile; fileRef = '+assets)]:[])
  add(0,'PBXNativeTarget; buildConfigurationList = '+list+'; buildPhases = ('+compile+','+resources+'); buildRules = (); dependencies = (); name = PocketActivities; productName = PocketActivities; productReference = '+product+'; productType = "com.apple.product-type.app-extension"')
  const proxy=add(8,'PBXContainerItemProxy; containerPortal = 100000000000000000000001; proxyType = 1; remoteGlobalIDString = '+target+'; remoteInfo = PocketActivities')
  const dep=add(9,'PBXTargetDependency; target = '+target+'; targetProxy = '+proxy)
  const copy=add(10,'PBXBuildFile; fileRef = '+product+'; settings = {ATTRIBUTES = (RemoveHeadersOnCopy, ); }')
  const embed=add(11,'PBXCopyFilesBuildPhase; buildActionMask = 2147483647; dstPath = ""; dstSubfolderSpec = 13; files = ('+copy+'); name = "Embed App Extensions"; runOnlyForDeploymentPostprocessing = 0')
  return template
    .replace('targets = (100000000000000000000004)','targets = (100000000000000000000004,'+target+')')
    .replace('children = (100000000000000000000006)','children = (100000000000000000000006,'+product+')')
    .replace('10000000000000000000000F); buildRules','10000000000000000000000F,'+embed+'); buildRules')
    .replace('dependencies = ();','dependencies = ('+dep+');')
    .replaceAll('PRODUCT_NAME = Pocket;','PRODUCT_NAME = Pocket; INFOPLIST_KEY_NSSupportsLiveActivities = YES;')
}
