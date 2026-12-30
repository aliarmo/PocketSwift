import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,mkdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {strToU8,unzipSync,zipSync} from 'fflate'
import {importProject,xcodeArchive} from '../web/files.js'
import {projectLoader} from '../web/imports.js'
import {droppedFiles} from '../web/drop.js'
import {minimumIOS,validate} from '../web/project.js'
import {colorVariants} from '../web/colors.js'
import {languages,readStrings} from '../web/locales.js'
import {requestOrigins} from '../web/requests.js'
import {catalogSymbols} from '../compiler.js'
import {adaptFoundation} from '../swift-compat.js'
import {loadProject} from '../offline.js'

const catalog=JSON.stringify({colors:[
  {idiom:'universal',color:{platform:'ios',reference:'secondarySystemBackgroundColor'}},
  {idiom:'universal',appearances:[{appearance:'luminosity',value:'dark'}],
    color:{'color-space':'srgb',components:{red:'0x01',green:'0.5',blue:'0xFE',alpha:'0.4'}}}
]})
const legacy=`// !$*UTF8*$!
{ rootObject=root; objects={
root={isa=PBXProject; mainGroup=Main;targets=(watch,app,);};
Main={isa=PBXGroup;children=(Phone,W,Shared,);sourceTree="<group>";};
Phone /* Phone app */={isa=PBXGroup;path="Phone app";children=(File,Images,Strings);};
File={isa=PBXFileReference;path=Entry.swift;};
Images={isa=PBXFileReference;path=Theme.xcassets;};
Strings={isa=PBXVariantGroup;name=Localizable.strings;children=(EN,FR,);};
EN={isa=PBXFileReference;path=en.lproj/Localizable.strings;};
FR={isa=PBXFileReference;path=fr.lproj/Localizable.strings;};
Shared={isa=PBXFileReference;path=Shared/Models.swift;sourceTree=SOURCE_ROOT;};
W={isa=PBXFileReference;path=Watch/Entry.swift;};
A={isa=PBXBuildFile; fileRef=File;};
B={isa=PBXBuildFile; fileRef=Shared;};
C={isa=PBXBuildFile; fileRef=Images;};
D={isa=PBXBuildFile; fileRef=W;platformFilter=watchos;};
E={isa=PBXBuildFile; fileRef=Strings;};
app={isa=PBXNativeTarget;name="Real Phone";productType="com.apple.product-type.application";buildPhases=(Code,Media,Scripts);buildConfigurationList=CL;};
watch={isa=PBXNativeTarget;name="Watch";productType="com.apple.product-type.application";buildPhases=(Other);buildConfigurationList=WC;};
Code={isa=PBXSourcesBuildPhase;files=(A,B,D);};
Other={isa=PBXSourcesBuildPhase;files=(B,D);};
Media={isa=PBXResourcesBuildPhase;files=(C,E);};
Scripts={isa=PBXShellScriptBuildPhase; shellScript="exit 1"; files=(D);};
CL={isa=XCConfigurationList;buildConfigurations=(config);};
config={isa=XCBuildConfiguration;name=Debug;buildSettings={SDKROOT=iphoneos;IPHONEOS_DEPLOYMENT_TARGET=26.1;};};
WC={isa=XCConfigurationList;buildConfigurations=(wconfig);};
wconfig={isa=XCBuildConfiguration;name=Debug;buildSettings={SDKROOT=watchos;};};
};}`
const fixture={
  'Test.xcodeproj/project.pbxproj':legacy,
  'Phone app/Entry.swift':'@main struct Phone: App {}',
  'Phone app/Ignored.swift':'unused',
  'Phone app/Theme.xcassets/Ink/brand.blue.colorset/Contents.json':catalog,
  'Phone app/en.lproj/Localizable.strings':'"tea" = "Tea";',
  'Phone app/fr.lproj/Localizable.strings':'"tea" = "Thé";',
  'Watch/Entry.swift':'@main struct Watch: App {}',
  'Shared/Models.swift':'struct Model {}',
  'Preview.xcloc/fr.lproj/Localizable.strings':'invalid',
  'documentation/screen.jpg':'unrelated'
}
function archive(entries) {
  return new File([zipSync(Object.fromEntries(Object.entries(entries).map(([k,v])=>['Repo/'+k,strToU8(v)])))],'Repo.zip')
}
const sorted=files=>files.toSorted((a,b)=>a.name.localeCompare(b.name))

test('Source-only archives infer new SDK requirements from unguarded code, never comments, strings or availability checks',async()=>{
  const target=async code=>minimumIOS(await importProject([archive({'Root.swift':'import SwiftUI\n'+code})]))
  assert.equal(await target('let a = "Chart3D" // .swipeActionsContainer()'),'17.0')
  assert.equal(await target('if #available(iOS 27, *) { view.swipeActionsContainer() }'),'17.0')
  assert.equal(await target('let mesh:MeshGradient'),'18.0')
  assert.equal(await target('let pose:Chart3DPose'),'26.0')
  assert.equal(await target('var body:some View { List { Text("Text") }.swipeActionsContainer() }'),'27.0')
})

test('Xcode build configurations apply only numeric deployment targets and app actor isolation',async()=>{
  const config='Test.xcodeproj/project.pbxproj'
  const referenced=legacy.replace('Phone,W,Shared,','Phone,W,Shared,X,')
    .replace('CL={isa=','X={isa=PBXFileReference;path=Settings/App.xcconfig;}; CL={isa=')
    .replace('name=Debug;buildSettings={SDKROOT=iphoneos;', 'name=Debug;baseConfigurationReference=X;buildSettings={SDKROOT=iphoneos;')
  const data={...fixture,[config]:referenced.replace('IPHONEOS_DEPLOYMENT_TARGET=26.1;',''),
    'Settings/App.xcconfig':'#include "Base.xcconfig"\nSWIFT_DEFAULT_ACTOR_ISOLATION = MainActor // app only\nOTHER_SWIFT_FLAGS=-Xfrontend bad',
    'Settings/Base.xcconfig':'#include? "App.xcconfig"\nIPHONEOS_DEPLOYMENT_TARGET = 18.3\nSWIFT_DEFAULT_ACTOR_ISOLATION = nonisolated',
    'Unlinked.xcconfig':'IPHONEOS_DEPLOYMENT_TARGET = 28.0'}
  const files=await importProject([archive(data)])
  assert.equal(minimumIOS(files),'18.3')
  assert(files.filter(f=>f.name.endsWith('.swift')).every(f=>f.mainActor===true))
  assert(!JSON.stringify(files).includes('OTHER_SWIFT_FLAGS'))
  assert.throws(()=>validate([{name:'Bad.swift',source:'',mainActor:'-foo'}]),/actor isolation/)
  const output=unzipSync(xcodeArchive(files,await readFile('web/project.pbxproj','utf8')))
  const pbx=new TextDecoder().decode(output['Pocket/Pocket.xcodeproj/project.pbxproj'])
  assert.match(pbx,/SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor;/)
  assert(!pbx.includes('-Xfrontend bad'))
  assert.equal(minimumIOS(await importProject([archive({...data,[config]:referenced})])),'26.1')
  const bad=await importProject([archive({...data,'Settings/App.xcconfig':
    '#include "/Unlinked.xcconfig"\nIPHONEOS_DEPLOYMENT_TARGET = 25.0; BAD\nSWIFT_DEFAULT_ACTOR_ISOLATION = $(FLAGS)'})])
  assert.equal(minimumIOS(bad),'17.0')
  assert(bad.every(f=>!f.mainActor))
})

test('Xcode source membership filters ZIP and folder before reading unrelated content',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'swift-project-'))
  t.after(()=>rm(folder,{recursive:true,force:true}))
  for(const [name,source] of Object.entries(fixture)){
    const path=join(folder,name)
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path,source)
  }
  const files=await importProject([archive(fixture)])
  assert.deepEqual(files.map(f=>f.name),['Entry.swift','Models.swift','brand.blue.colorset','en.Localizable.strings','fr.Localizable.strings'])
  assert.match(files[0].source,/Phone/)
  assert.equal(minimumIOS(files),'26.1')
  assert.deepEqual(sorted(await loadProject(folder)),sorted(files))
  const loader=projectLoader()
  for(const [path,source] of Object.entries(fixture)){
    const forbidden=path.startsWith('Watch/')||path.endsWith('.jpg')||path.endsWith('Ignored.swift')
    await loader.file(path,forbidden?32*1024*1024:source.length,()=>{
      assert(!forbidden,'inflated an unrelated target')
      return strToU8(source)
    })
  }
  assert.deepEqual(sorted(await loader.finish()),sorted(files))
  const zip=xcodeArchive(files,await readFile('web/project.pbxproj','utf8'))
  const output=unzipSync(zip)
  const pbx=new TextDecoder().decode(output['Pocket/Pocket.xcodeproj/project.pbxproj'])
  assert(!pbx.includes('PBXShellScriptBuildPhase'))
  assert.match(pbx,/IPHONEOS_DEPLOYMENT_TARGET = 26.1;/)
  assert.match(pbx,/PBXVariantGroup/)
  assert(output['Pocket/Assets.xcassets/brand.blue.colorset/Contents.json'])
  assert(output['Pocket/fr.lproj/Localizable.strings'])
  assert.deepEqual(sorted(await importProject([new File([zip],'Export.zip')])),sorted(files))
})

test('synchronized folders, membership exceptions, selection and cancellation',async()=>{
  const project=`{rootObject=P;objects={
    P={isa=PBXProject;mainGroup=G;targets=(One,Two);}; G={isa=PBXGroup;children=(A,B);};
    A={isa=PBXFileSystemSynchronizedRootGroup;path=A;exceptions=(X);};
    X={isa=PBXFileSystemSynchronizedBuildFileExceptionSet;target=One;membershipExceptions=(Skip.swift,Mocks,);};
    B={isa=PBXFileSystemSynchronizedRootGroup;path=B;};
    One={isa=PBXNativeTarget;name=First;productType=com.apple.product-type.application;fileSystemSynchronizedGroups=(A);};
    Two={isa=PBXNativeTarget;name=Second;productType=com.apple.product-type.application;fileSystemSynchronizedGroups=(B);};
  };}`
  const zip=archive({'Pair.xcodeproj/project.pbxproj':project,'A/App.swift':'First','A/Skip.swift':'ignored',
    'A/Mocks/Demo.swift':'mock','B/App.swift':'Second','outside.swift':'none'})
  await assert.rejects(importProject([zip]),/First, Second/)
  await assert.rejects(importProject([zip],()=>-1),{name:'AbortError'})
  assert.deepEqual(await importProject([zip],'First'),[{name:'App.swift',source:'First'}])
  assert.deepEqual(await importProject([zip],choices=>choices.findIndex(t=>t.name==='Second')),[{name:'App.swift',source:'Second'}])
  await assert.rejects(importProject([zip],'Missing'),/First, Second/)
  assert.throws(()=>validate([{name:'App.swift',source:'',minimumIOS:'18.0; OTHER_SWIFT_FLAGS = bad'}]),/numeric/)
})

test('identically named app targets in sibling projects use only the distinguishing folders',async()=>{
  const project='{rootObject=P;objects={P={isa=PBXProject;mainGroup=G;targets=(T,);};G={isa=PBXGroup;children=(A,);};A={isa=PBXFileSystemSynchronizedRootGroup;path=App;};T={isa=PBXNativeTarget;name=Sample;productType=com.apple.product-type.application;fileSystemSynchronizedGroups=(A,);};};}'
  const zip=archive(Object.fromEntries(['First','Second'].flatMap(name=>[
    ['Root/'+name+'/Demo/Sample.xcodeproj/project.pbxproj',project],
    ['Root/'+name+'/Demo/App/App.swift',name]
  ])))
  await assert.rejects(importProject([zip],'Sample'),/First\/Demo\/Sample, Second\/Demo\/Sample/)
  assert.deepEqual(await importProject([zip],'Second/Demo/Sample'),[{name:'App.swift',source:'Second'}])
  assert.deepEqual(await importProject([zip],choices=>choices.findIndex(t=>t.name==='First/Demo/Sample')),[{name:'App.swift',source:'First'}])
})

test('Bundle XML data plists survive import and Xcode export without service or project settings',async()=>{
  const xml='<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Month</key><string>April</string></dict></plist>'
  const files=await importProject([archive({
    'App.swift':'import SwiftUI\n@main struct Root: App {var body:some Scene{WindowGroup{Text("OK")}}}',
    'Resources/Dates.plist':xml,
    'Resources/Info.plist':xml,
    'Resources/GoogleService-Info.plist':xml,
    'Resources/API.plist':xml.replace('Month','API_KEY'),
    'Resources/Vault.plist':xml.replace('Month','ClientSecret'),
    'Resources/Binary.plist':'bplist00',
    'Resources/Network.plist':xml.replace('<plist','<!DOCTYPE plist SYSTEM "file:///no"><plist'),
  })])
  assert.deepEqual(files.map(f=>f.name).sort(),['App.swift','Dates.plist'])
  const data=unzipSync(xcodeArchive(files,await readFile('web/project.pbxproj','utf8')))
  assert.equal(new TextDecoder().decode(data['Pocket/Dates.plist']),xml)
  assert.match(new TextDecoder().decode(data['Pocket/Pocket.xcodeproj/project.pbxproj']),/text\.plist\.xml/)
})

test('folder drop reads every batch and skips ignored subtrees',async()=>{
  const file=name=>({isFile:true,name,file:done=>done(new File(['Swift source'],name))})
  const batches=[[file('One.swift')],[{isDirectory:true,name:'Pods',createReader:()=>assert.fail('walked Pods')}],[file('Two.swift'),file('Notes.plist'),file('Beat.wav'),file('Clip.webm')],[]]
  const dir={name:'Root',isDirectory:true,createReader:()=>({readEntries:done=>done(batches.shift())})}
  const selection=await droppedFiles({items:[{kind:'file',webkitGetAsEntry:()=>dir}]})
  assert.deepEqual(selection.map(f=>f.webkitRelativePath),['Root/One.swift','Root/Two.swift','Root/Notes.plist','Root/Beat.wav','Root/Clip.webm'])
  assert.deepEqual((await importProject(selection)).map(f=>f.name),['One.swift','Two.swift'])
})

test('dynamic colors, point-separated symbols, localizations and empty asset placeholders',()=>{
  assert.deepEqual(colorVariants(catalog),[0xf2f2f7ff,0x0180fe66])
  assert.equal(colorVariants('{"colors":[{"idiom":"universal"}]}'),null)
  assert.throws(()=>colorVariants('{"colors":[{"color":{"components":{"white":"broken"}}}]}','bad'),/Invalid color set/)
  const file={name:'brand.blue.colorset',source:catalog}
  assert.match(catalogSymbols(validate([file])).extension,/brandBlue/)
  assert.throws(()=>validate([{...file,name:'x"y.colorset'}]))
  const table=languages([{name:'zh-Hans.Localizable.strings',source:'/* x */ "go" = "开始";'},
    {name:'en.Localizable.strings',source:'"go" = "Go";'}])
  assert.equal(table.table('zh-CN'),'zh-Hans\0go\0开始')
  assert.equal(table.table('fr'),'en\0go\0Go')
  assert.equal(readStrings('"x" = "\\U00e9\\n";').get('x'),'é\n')
  assert.throws(()=>readStrings('bad;','en'),/Invalid Localizable/)
})

test('only supported Foundation syntax is adapted and request origins are exact',()=>{
  const unrelated='// class A: Dimension { init(symbol: String) {} }\nlet hint = "as AnyObject"\n'
  assert.equal(adaptFoundation(unrelated),unrelated)
  const code='class Money: Dimension { init(code: String) {} }\nlet result = try JSONSerialization.jsonObject(with: bytes) as AnyObject\nlet name = result["name"]'
  const adapted=adaptFoundation(code)
  assert.equal(adapted.split('\n').length,code.split('\n').length)
  assert.match(adapted,/required init\(symbol:String, converter:/)
  assert.match(adapted,/as! Foundation\.NSDictionary/)
  assert.equal(adaptFoundation(code.replace('["name"]','[0]')).includes('NSDictionary'),false)
  assert.deepEqual(requestOrigins('https://sample.test, https://sample.test'),['https://sample.test'])
  for(const invalid of ['http://sample.test','https://*.test','https://a:secret@sample.test','https://sample.test/read','https://sample.test; script-src *'])
    assert.throws(()=>requestOrigins(invalid))
})

test('Xcode symbol sets retain their template on export and refuse active or external content',async()=>{
  const template=`<svg xmlns="http://www.w3.org/2000/svg">
    <style>/*  */ .text {fill:black;} /*  */</style>
    <g id="Notes"><text>Design grid</text></g>
    <g id="Symbols">
      <g id="Regular-S"><path d="M2 1H4V2Z"/></g>
      <g id="Regular-M" transform="matrix(1 0 0 1 40 80)">
        <path transform="scale(2)" d="M0 0L2 0L1 3Z"/>
      </g>
    </g></svg>`
  const root='Art.xcassets/Icons/'
  const dir=root+'Badge.symbolset/'
  const archive=zipSync({
    'Sample.swift':strToU8('import SwiftUI\n@main struct Sample: App {var body:some Scene{WindowGroup{Image("Icons/Badge")}}}'),
    [root+'Contents.json']:strToU8('{"properties":{"provides-namespace":true}}'),
    [dir+'Contents.json']:strToU8('{"symbols":[{"filename":"Raw.svg","idiom":"universal"}]}'),
    [dir+'Raw.svg']:strToU8(template),
    [dir+'Draft.svg']:strToU8('<svg/>'),
  })
  const load=bytes=>importProject([new File([bytes],'Demo.zip')])
  const files=await load(archive)
  const badge=files.find(f=>f.name==='Badge.symbolset')
  assert.equal(badge.namespace,'Icons')
  assert.equal(badge.source,template)
  const {symbolPaths}=await import('../web/symbol-asset.js')
  const notes=template.replace('</svg>','<text x="0" y="2">Width<tspan x="9px" y="4px"> guide</tspan></text></svg>')
  assert.deepEqual(symbolPaths(notes,badge.name),symbolPaths(template,badge.name))
  assert.deepEqual(symbolPaths(badge.source,badge.name),[{d:'M0 0L2 0L1 3Z',transform:'scale(2)',even:false}])
  const roundTrip=await load(xcodeArchive(files,await readFile('web/project.pbxproj','utf8')))
  assert.deepEqual(roundTrip.find(f=>f.name===badge.name),badge)
  for(const fragment of ['<script/>','<use href="https://invalid.test"/>','<style>g{fill:url(x)}</style>','<style>g{fill:u/* */rl(x)}</style>',
    '<tspan x="0"/>','<text><tspan onload="x"/></text>',
    '<image onload="x"/>','<path d="M1 2" onclick="x"/>','<!ENTITY a "x">','<foreignObject/>']){
    const source=template.replace('</svg>',fragment+'</svg>')
    assert.throws(()=>validate([{...badge,source}]),/symbol template/)
  }
})
