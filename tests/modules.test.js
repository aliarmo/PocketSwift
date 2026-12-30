import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate'
import { importProject,xcodeArchive } from '../web/files.js'
import { moduleDirectories,libraryPlan } from '../web/modules.js'
import { fileLabel,validate } from '../web/project.js'
import { playground,dropProject } from './playground.js'

const entries={
  'Demo/Package.swift':`// swift-tools-version: 5.9
import PackageDescription
let package=Package(name:"Shop",
 products:[.library(name:"Feature",targets:["Catalog"])],
 targets:[
   .target(name:"Catalog",dependencies:[.target(name:"Utilities")],exclude:["Excluded"]),
   .target(name:"Utilities", path:"Support"),
   .target(name:"Unused"),
   .testTarget(name:"ExampleTests",dependencies:["Catalog"]),
   .executableTarget(name:"Shop",dependencies:["Catalog"])
 ])
fatalError("Never execute or reexport an imported manifest")`,
  'Demo/Sources/Shop/Same.swift':`import SwiftUI
import Catalog
@main struct ShopApp:App {
  var body:some Scene { WindowGroup { Counter() } }
}
struct Counter:View {
  @State private var count = 2
  var body:some View {
    Button(CatalogLabel.wrapped(count)) { count += 3 }
  }
}`,
  'Demo/Sources/Catalog/Same.swift':`import Utilities
public enum CatalogLabel{
  public static func wrapped(_ n:Int)->String { "Selected " + Wrapped.value(n) }
}`,
  'Demo/Support/Same.swift':`public enum Wrapped {
  public static func value(_ n:Int)->String { "[" + String(n) + "]" }
}`,
  'Demo/Support/Notes.md':'Excluded',
  'Demo/Sources/Catalog/Excluded/Bad.swift':'#error("excluded")',
  'Demo/Sources/Unused/Other.swift':'#error("unused")',
  'Demo/Tests/ExampleTests/Foo.swift':'#error("test")',
}
const zip=input=>Buffer.from(zipSync(Object.fromEntries(Object.entries(input).map(([path,s])=>[path,typeof s==='string'?strToU8(s):s]))))
const bytes=zip(entries)
const open=buffer=>importProject([new File([buffer],'Demo.zip')])
const template=await readFile('web/project.pbxproj','utf8')

test('Swift Playgrounds products choose the app and restrict literal source paths',async()=>{
  const app=(name,version)=>'Package(name:"'+name+'",platforms:[.iOS('+version+')],'+
    'products:[.iOSApplication(name:"'+name+'",targets:["AppModule"])],targets:['+
    '.executableTarget(name:"Tool"),'+
    '.executableTarget(name:"AppModule",path:".",sources:["App", "Entry.swift"])])'
  const selection=[new File([zip({
    'Examples/Clock.swiftpm/Package.swift':app('Clock','.v18_1'),
    'Examples/Clock.swiftpm/App/View.swift':'import SwiftUI',
    'Examples/Clock.swiftpm/Entry.swift':'struct Clock {}',
    'Examples/Clock.swiftpm/Sources/Tool/main.swift':'#error("ignore the helper")',
    'Examples/Clock.swiftpm/App/tests/View.swift':'#error("ignore tests")',
    'Examples/Clock.swiftpm/App/Debug.icon/Assets/Logo.png':'invalid',
    'Examples/Clock.swiftpm/App/Release.icon/Assets/Logo.png':'invalid',
    'Examples/Maps.swiftpm/Package.swift':app('Maps','"26.0"'),
    'Examples/Maps.swiftpm/Entry.swift':'struct Maps {}',
  })],'Examples.zip')]
  await assert.rejects(importProject(selection),/Clock, Maps/)
  const clock=await importProject(selection,choices=>{
    assert.deepEqual(choices.map(x=>[x.name,x.project,x.minimumIOS]),[
      ['Clock','Clock.swiftpm','18.1'],['Maps','Maps.swiftpm','26.0'],
    ])
    return 0
  })
  assert.deepEqual(clock.map(fileLabel).sort(),['Entry.swift','View.swift'])
  const maps=await importProject(selection,'Maps')
  assert.equal(maps[0].source,'struct Maps {}')
  assert.equal(maps[0].minimumIOS,'26.0')
})

test('Literal package declarations link only selected libraries and round-trip via regenerated Xcode references',async()=>{
  const files=await open(bytes)
  assert.deepEqual(files.map(fileLabel).sort(),['Catalog/Same.swift','Same.swift','Utilities/Same.swift'])
  assert.deepEqual([...moduleDirectories(files)],[['Utilities','00.Utilities'],['Catalog','01.Catalog']])
  const archive=xcodeArchive(files,template)
  const data=unzipSync(archive)
  const manifest=strFromU8(data['Pocket/PocketLibraries/Package.swift'])
  assert.doesNotMatch(manifest,/fatalError|Unused|Excluded|executableTarget/)
  assert.match(manifest,/\.target\(name: "Catalog", dependencies: \["Utilities"\]\)/)
  const project=strFromU8(data['Pocket/Pocket.xcodeproj/project.pbxproj'])
  assert.match(project,/XCLocalSwiftPackageReference/)
  assert.equal(project.match(/Same\.swift/g).length,1)
  assert.doesNotMatch(project,/Assets\.xcassets/)
  const sorted=items=>items.sort((a,b)=>fileLabel(a).localeCompare(fileLabel(b)))
  assert.deepEqual(sorted(await open(archive)),sorted(files))
})

test('References select products by name, including products named differently from their modules',async()=>{
  const files=await open(zip({...entries,'Demo/Shop.xcodeproj/project.pbxproj':`{rootObject=P;objects={
 P={isa=PBXProject;mainGroup=G;targets=(T);packageReferences=(PK);};
 G={isa=PBXGroup;children=(A);};
 A={isa=PBXFileSystemSynchronizedRootGroup;path=Sources/Shop;};
 T={isa=PBXNativeTarget;name=Shop;productType=com.apple.product-type.application;fileSystemSynchronizedGroups=(A);packageProductDependencies=(L);};
 PK={isa=XCLocalSwiftPackageReference;relativePath=".";};
 L={isa=XCSwiftPackageProductDependency;productName=Feature;};
 };}`}))
  assert.deepEqual(files.map(fileLabel).sort(),['Catalog/Same.swift','Same.swift','Utilities/Same.swift'])
})

test('Library paths, duplicated inputs and cycles are rejected before invoking swiftc',()=>{
  const file=(module,source='')=>({module,source,name:'Same.swift'})
  for(const name of ['..','Foundation','SwiftUI','C.2','../tmp','-o','@a','foo\nx','Pocket','1App','A'.repeat(65)]) {
    assert.throws(()=>validate([file(name)]),/module/)
  }
  assert.throws(()=>validate([file('DataModels'),file('DataModels')]),/Duplicate/)
  assert.throws(()=>validate([file('AppKitX'),file('appKitX')]),/Conflicting/)
  assert.throws(()=>libraryPlan([file('First','import Second'),file('Second','import First')]),/Circular/)
  assert.throws(()=>validate(Array.from({length:25},(_,n)=>file('Kit'+n))),/24/)
})

const resourceFixture={
  'Demo/Shop.xcodeproj/project.pbxproj':`{rootObject=P;objects={
 P={isa=PBXProject;mainGroup=G;targets=(T);};
 G={isa=PBXGroup;children=(A,WR);};
 A={isa=PBXFileSystemSynchronizedRootGroup;path=Shop;};
 WR={isa=PBXFileReference;path=Display;lastKnownFileType=wrapper;};
 T={isa=PBXNativeTarget;name=Shop;productType=com.apple.product-type.application;fileSystemSynchronizedGroups=(A);packageProductDependencies=(L);};
 L={isa=XCSwiftPackageProductDependency;productName=CatalogUI;};
 };}`,
  'Demo/Shop/Read.swift':`import SwiftUI
import CatalogUI
@main struct Shop:App {
  var body:some Scene{WindowGroup{Text(Catalog.all).flagged()}}
}`,
  'Demo/Display/Package.swift':`import PackageDescription
let package=Package(name:"Display",
 products:[.library(name:"CatalogUI",targets:["CatalogUI"])],
 dependencies:[.package(path:"../Store")],
 targets:[.target(name:"CatalogUI",dependencies:[.product(name:"Model",package:"Store")],
  path:"Sources",resources:[.copy("Color/data.json")])])`,
  'Demo/Store/Package.swift':`import PackageDescription
let package=Package(name:"Store",
 products:[.library(name:"Model",targets:["Inventory"])],
 targets:[.target(name:"Inventory",resources:[.process("Resources")])])`,
  'Demo/Store/Sources/Inventory/Read.swift':`import Foundation
public enum InventoryName {
  public static var text:String{
    try! String(contentsOf:Bundle.module.url(forResource:"data",withExtension:"json")!,encoding:.utf8)
  }
}`,
  'Demo/Display/Sources/Read.swift':`import SwiftUI
import Inventory
public extension View {func flagged()->some View {self.foregroundStyle(.blue)}}
public enum Catalog {
  public static var all:String {
    let local=try! String(contentsOf:Bundle.module.url(forResource:"data",withExtension:"json")!,encoding:.utf8)
    let main=try! String(contentsOf:Bundle.main.url(forResource:"data",withExtension:"json")!,encoding:.utf8)
    return main+" "+local+" "+InventoryName.text
  }
}`,
  'Demo/Shop/data.json':'100',
  'Demo/Display/Sources/Color/data.json':'200',
  'Demo/Display/Sources/notdeclared.json':'999',
  'Demo/Store/Sources/Inventory/Resources/data.json':'300',
  'Demo/Unused/Package.swift':'Package(targets:[.target(',
}

test('Xcode wrappers, local product dependencies and per-module bundles survive a round trip',async()=>{
  const files=await open(zip(resourceFixture))
  assert.deepEqual(files.map(fileLabel).sort(),['CatalogUI/Read.swift','CatalogUI/data.json',
    'Inventory/Read.swift','Inventory/data.json','Read.swift','data.json'])
  const archive=xcodeArchive(files,template)
  const manifest=strFromU8(unzipSync(archive)['Pocket/PocketLibraries/Package.swift'])
  assert.equal(manifest.match(/\.copy\("data\.json"\)/g).length,2)
  const signature=files=>files.map(f=>[fileLabel(f),f.source]).sort()
  assert.deepEqual(signature(await open(archive)),signature(files))
})

test('Three same-named resources resolve independently from a SwiftUI package, its dependency and the app',{timeout:90000},async t=>{
  const {page,origin,ready,see}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Resources.zip',mimeType:'application/zip',buffer:zip(resourceFixture)})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await see('100 200 300')
})

test('Bundle arguments keep their originating module and share identity with app and package code',{timeout:90000},async t=>{
  const {page,origin,ready,see}=await playground(t)
  const files={...resourceFixture}
  files['Demo/Shop/Read.swift']=files['Demo/Shop/Read.swift'].replace('Catalog.all','Catalog.values(in:Bundle.main)')
  files['Demo/Display/Sources/Read.swift']+=`
public extension Catalog {
  static func values(in app:Bundle)->String{
    let directory=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)
    guard directory.count==1 else{return "No cache"}
    return [InventoryName.read(app),InventoryName.read(.module),InventoryName.text].joined(separator:"/")
  }
}`
  files['Demo/Store/Sources/Inventory/Read.swift']+=`
public extension InventoryName {
  static func read(_ supplied:Bundle)->String {
    try! String(contentsOf:supplied.url(forResource:"data",withExtension:"json")!,encoding:.utf8)
  }
}`
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Arguments.zip',mimeType:'application/zip',buffer:zip(files)})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await see('100/200/300')
})

test('A Swift package with three files named Same.swift runs both libraries in the browser',{timeout:90000},async t=>{
  const {page,origin,ready,click,see}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Demo.zip',mimeType:'application/zip',buffer:bytes})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await click('Selected [2]')
  await see('Selected [5]')
  await click('Selected [5]')
  await see('Selected [8]')
})

test('Only the selected Xcode target and its exact SwiftPM lockfile can load a reviewed dependency',async()=>{
  const {libraries}=await import('../web/locked.js')
  const {module,repo,revision,files}=libraries.find(l=>l.module==='CloudStorage')
  const path='Demo/Shop.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved'
  const url='https://github.com/'+repo+'.git'
  const pin={identity:'cloudstorage',location:url,state:{revision,version:'0.5.0'}}
  const project=(lock,remote=url,product=module,location=path,requirement='')=>open(zip({
    'Demo/Shop.xcodeproj/project.pbxproj':`{rootObject=P;objects={
      P={isa=PBXProject;mainGroup=G;targets=(T);packageReferences=(R);};
      G={isa=PBXGroup;children=(A);};
      A={isa=PBXFileSystemSynchronizedRootGroup;path=Shop;};
      T={isa=PBXNativeTarget;name=Shop;productType=com.apple.product-type.application;fileSystemSynchronizedGroups=(A);packageProductDependencies=(L);};
      L={isa=XCSwiftPackageProductDependency;productName=`+product+`;package=R;};
      R={isa=XCRemoteSwiftPackageReference;repositoryURL="`+remote+`";requirement={`+requirement+`};};
    };}`,
    'Demo/Shop/Main.swift':'import SwiftUI\nimport CloudStorage\n@main struct Shop:App{var body: some Scene {WindowGroup{Text("Hi")}}}',
    ...(lock===undefined?{}:{[location]:typeof lock==='string'?lock:JSON.stringify(lock)}),
  }))
  for(const lock of [{version:3,pins:[pin]}, {version:1,object:{pins:[{repositoryURL:url,state:{revision}}]}}]){
    const loaded=await project(lock)
    const packageFiles=loaded.filter(f=>f.module===module)
    assert.deepEqual(Object.fromEntries(packageFiles.map(f=>[f.name,f.source])),files)
    const reopened=await open(xcodeArchive(loaded,template))
    assert.deepEqual(Object.fromEntries(reopened.filter(f=>f.module===module).map(f=>[f.name,f.source])),files)
  }
  const lock={pins:[pin]}
  for(const args of [
    [{pins:[{...pin,state:{revision:'a'.repeat(40)}}]}],
    [{pins:[{...pin,location:url+'/different'}]}],
    [{pins:[pin,pin]}],
    [lock,'https://github.com/another/CloudStorage'],
    [lock,url,'AnotherProduct'],
    [lock,url,module,path.replace('Shop','Other')],
    [{}],
  ]) {
    const loaded=await project(...args)
    assert(!loaded.some(f=>f.module),'A mismatched pin must never supply a library')
  }
  const reviewed=libraries.find(l=>l.module==='EnvironmentOverrides')
  const origin='https://github.com/'+reviewed.repo
  const exact='kind=exactVersion;version=0.0.4;'
  const lower='kind=upToNextMajorVersion;minimumVersion=0.0.4;'
  const check=async(requirement,record,remote=origin,name=reviewed.module,location=path)=>
    (await project(record,remote,name,location,requirement)).filter(f=>f.module===reviewed.module)
  for(const requirement of [exact,lower,'kind=upToNextMinorVersion;minimumVersion=0.0.4;',
    'kind=revision;revision='+reviewed.revision+';']){
    const loaded=await check(requirement)
    assert.deepEqual(Object.fromEntries(loaded.map(f=>[f.name,f.source])),reviewed.files)
  }
  for(const args of [
    [''],[lower.replace('0.0.4','0.0.3')],[exact.replace('0.0.4','0.0.5')],
    ['kind=branch;branch=main;'],['kind=revision;revision='+reviewed.revision.slice(0,7)+';'],
    [lower,undefined,origin+'Other'],[lower,undefined,origin,'AnotherProduct'],
    [lower,{}],[lower,'{'],[lower,lock],[lower,lock,origin,reviewed.module,path.replace('Shop','Other')],
    [lower,{pins:[{location:origin,state:{revision}}]}],
  ])assert.deepEqual(await check(...args),[])
})

test('TV icon stacks and car-only images do not shadow iOS assets',async()=>{
  const folder='Shared/Images.xcassets/'
  const icon=folder+'Brand Assets.brandassets/App Icon.imagestack/'
  const app=await open(zip({
    'Shared/App.swift':'import SwiftUI\n@main struct AppRoot:App{var body:some Scene{WindowGroup{Image("Content")}}}',
    [folder+'Content.imageset/App.png']:Buffer.from(pixels[0],'base64'),
    [folder+'Content.imageset/Contents.json']:JSON.stringify({images:[{idiom:'iphone',filename:'App.png'}]}),
    [folder+'Other/Content.imageset/Car@2x~car.png']:Buffer.from(pixels[1],'base64'),
    [folder+'Other/Content.imageset/Car@3x~car.png']:Buffer.from(pixels[2],'base64'),
    [folder+'Other/Content.imageset/Contents.json']:JSON.stringify({images:[
      {idiom:'car',filename:'Car@2x~car.png',scale:'2x'},{idiom:'car',filename:'Car@3x~car.png',scale:'3x'},
    ]}),
    [icon+'Back.imagestacklayer/Content.imageset/back.png']:Buffer.from(pixels[1],'base64'),
    [icon+'Front.imagestacklayer/Content.imageset/front.png']:Buffer.from(pixels[2],'base64'),
    [folder+'TV.imagestack/Side.imagestacklayer/Content.imageset/icon.png']:Buffer.from(pixels[3],'base64'),
  }))
  assert.deepEqual(app.map(f=>f.name).sort(),['App.swift','Content.png'])
  assert(app.find(f=>f.name==='Content.png').source.endsWith(pixels[0]))
})

const pixels=[
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNg+M8AAAICAQB7CYF4AAAAAElFTkSuQmCC',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4/58BAAT/Af9dfQKHAAAAAElFTkSuQmCC',
]
const namespace=JSON.stringify({properties:{'provides-namespace':true}})
function art(folder,index){
  const components={alpha:'1',red:index===0?'1':'0',green:index===1?'1':'0',blue:index===2?'1':'0'}
  const base=folder+'/Art.xcassets/Badge/'
  return {
    [base+'Flag.imageset/icon.png']:Buffer.from(pixels[index],'base64'),
    [base+'Flag.imageset/Contents.json']:JSON.stringify({images:[{idiom:'universal',filename:'icon.png'}]}),
    [base+'Tint.colorset/Contents.json']:JSON.stringify({colors:[{idiom:'universal',color:{'color-space':'srgb',components}}]}),
    // Metadata may come last in an archive.
    [base+'Contents.json']:namespace,
  }
}
const catalogFixture={
  ...resourceFixture,
  ...art('Demo/Shop',0),
  ...art('Demo/Display/Sources',1),
  ...art('Demo/Store/Sources/Inventory',2),
  'Demo/Display/Sources/Art.xcassets/Small/Flag.imageset/icon.png':Buffer.from(pixels[3],'base64'),
  'Demo/Display/Sources/Art.xcassets/Small/Contents.json':namespace,
  'Demo/Shop/en.lproj/Localizable.strings':'"Caption" = "App";',
  'Demo/Shop/fr.lproj/Localizable.strings':'"Caption" = "Appli";',
  'Demo/Display/Sources/Localizable.xcstrings':JSON.stringify({
    sourceLanguage:'en',version:'1.0',strings:{Caption:{localizations:{
      en:{stringUnit:{state:'translated',value:'Library'}},
      fr:{stringUnit:{state:'translated',value:'Bibliothèque'}},
    }}},
  }),
  'Demo/Store/Sources/Inventory/en.lproj/Localizable.strings':'"Caption" = "Inventory";',
  'Demo/Store/Sources/Inventory/fr.lproj/Localizable.strings':'"Caption" = "Stock";',
  'Demo/Store/Sources/Inventory/Read.swift':`import SwiftUI
public struct StoreRow: View {
  public init() {}
  public var body: some View {
    HStack {
      Image("Badge/Flag",bundle:.module)
      Text(String(localized:"Caption",bundle:.module)).foregroundStyle(Color("Badge/Tint",bundle:.module))
    }
  }
}`,
  'Demo/Display/Sources/Read.swift':`import SwiftUI
import Inventory
public struct LibraryRow: View {
  public init() {}
  public var body: some View {
    VStack {
      HStack {
        Image("Badge/Flag", bundle:.module)
        Text("Caption",bundle:.module).foregroundStyle(Color("Badge/Tint",bundle:.module))
        Image("Small/Flag",bundle:.module)
      }
      StoreRow()
    }
  }
}`,
  'Demo/Shop/Read.swift':`import SwiftUI
import CatalogUI
@main struct Shop: App {
  var body: some Scene {
    WindowGroup {
      VStack {
        HStack {
          Image("Badge/Flag")
          Text("Caption").foregroundStyle(Color("Badge/Tint"))
        }
        LibraryRow()
      }
    }
  }
}`,
}

test('Asset catalog groups and language tables round-trip per SwiftPM bundle',async()=>{
  const files=await open(zip(catalogFixture))
  assert.equal(files.filter(f=>f.namespace==='Badge').length,6)
  assert.equal(files.filter(f=>f.namespace==='Small').length,1)
  for(const invalid of ['','..','../escape','Badge//Hidden','a\\b','Assets.xcassets','Badge/.','/tmp','x/ '.repeat(15)]){
    assert.throws(()=>validate([{name:'Badge.png',source:pixels[0],namespace:invalid}]),/namespace/)
  }
  assert.throws(()=>validate([{name:'Read.swift',source:'',namespace:'Badge'}]),/namespace/)
  const exported=xcodeArchive(files,template)
  const data=unzipSync(exported)
  const manifest=strFromU8(data['Pocket/PocketLibraries/Package.swift'])
  assert.equal(manifest.match(/\.process\("Assets.xcassets"\)/g).length,2)
  assert.match(manifest,/defaultLocalization: "en"/)
  assert.match(manifest,/\.process\("Localizable.xcstrings"\)/)
  assert.match(manifest,/\.process\("fr.lproj"\)/)
  const signature=items=>items.map(f=>[fileLabel(f),f.source]).sort()
  assert.deepEqual(signature(await open(exported)),signature(files))
})

test('Runtime resolves same-named images, colors and live translations in three bundles',{timeout:120000},async t=>{
  const {page,origin,ready,ui,see}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Catalogs.zip',mimeType:'application/zip',buffer:zip(catalogFixture)})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  const style=async label=>{
    await see(label)
    return ui.getByText(label,{exact:true}).evaluate(el=>getComputedStyle(el).color)
  }
  assert.equal(await style('App'),'rgb(255, 0, 0)')
  assert.equal(await style('Library'),'rgb(0, 255, 0)')
  assert.equal(await style('Inventory'),'rgb(0, 0, 255)')
  const images=await ui.locator('img').evaluateAll(images=>images.map(img=>img.src.split(',')[1]))
  assert.deepEqual(images,[pixels[0],pixels[1],pixels[3],pixels[2]])
  await page.click('#display')
  await page.selectOption('#appLanguage','fr')
  await page.click('#closeDisplay')
  await see('Appli')
  await see('Bibliothèque')
  await see('Stock')
})

// A generated Xcode project need not be checked in. Its source tree still
// contains enough information to isolate the app and reach its local packages.
const inferred={
  'Repo/Package.swift':`import PackageDescription
let package=Package(name:"Collection",products:[
  .library(name:"StoreProduct",targets:["LocalStore"]),
  .library(name:"Display",targets:["Display"]),
  .library(name:"Skipped",targets:["Unused"])],
  targets:[.target(name:"LocalStore"),.target(name:"Display",dependencies:["LocalStore"]),.target(name:"Unused")])
fatalError("Do not evaluate Package.swift")`,
  'Repo/AppProject/Phone/Library.swift':`import SwiftUI
import SwiftData
import LocalStore
@main struct Library: App {
  var body: some Scene { WindowGroup { Entry() }.modelContainer(for: Card.self) }
}`,
  'Repo/AppProject/Phone/Entry.swift':`import Display
typealias Entry=CollectionScreen`,
  'Repo/AppProject/Widget/Widget.swift':'import WidgetKit\n@main struct WidgetEntry: Widget { }',
  'Repo/AppProject/project.rb':'abort("Never run project generators")',
  'Repo/Sources/LocalStore/Card.swift':`import Foundation
import SwiftData
@Model public final class Card {
  public var title:String
  public init(_ title:String){ self.title=title }
}`,
  'Repo/Sources/LocalStore/Writer.swift':`import SwiftData
@ModelActor public actor Writer {
  public func add() throws {
    modelContext.insert(Card("Library card"))
    try modelContext.save()
  }
  public static func formattedDay()->String{
    var f=DateFormatter()
    f.calendar=Calendar(identifier:.gregorian)
    f.timeZone=TimeZone(secondsFromGMT:-28800)
    f.locale=Locale(identifier:"en_US_POSIX")
    f.dateFormat="yyyy-MM-dd"
    return f.string(from:Date(timeIntervalSince1970:0))
  }
}`,
  'Repo/Sources/Display/Screen.swift':String.raw`import SwiftUI
import SwiftData
import LocalStore
public struct CollectionScreen:View {
  @Query(filter:#Predicate<Card>{!$0.title.isEmpty}) var rows:[Card]
  @Environment(\.modelContext) var context
  public init(){}
  private func row(_ card:Card)->some View{Text(card.title)}
  public var body:some View {
    VStack {
      Text("Cards \(rows.count)")
      Text(Writer.formattedDay())
      ForEach(rows,id:\.persistentModelID,content:row)
      Button("Insert"){
        let writer=Writer(modelContainer:context.container)
        Task{try? await writer.add()}
      }
    }
  }
}`,
  'Repo/Sources/Unused/Dead.swift':'invalid unused library source',
  'Repo/Examples/Ignore.swift':'// @main struct Other: App {}\nlet quote="import Unused"',
}
const packageApp=Buffer.from(zipSync(Object.fromEntries(Object.entries(inferred).map(([key,value])=>[key,strToU8(value)]))))
test('Infer app targets and imported products beside library-only manifests without a generator',async()=>{
  const a=await open(packageApp)
  const b=await importProject(Object.entries(inferred).map(([webkitRelativePath,source])=>
    Object.assign(new File([source],webkitRelativePath.split('/').at(-1)),{webkitRelativePath})))
  const names=files=>files.map(fileLabel).sort()
  assert.deepEqual(names(a),['Display/Screen.swift','Entry.swift','Library.swift','LocalStore/Card.swift','LocalStore/Writer.swift'])
  assert.deepEqual(names(a),names(b))
  assert.deepEqual(libraryPlan(a).map(x=>x.name),['LocalStore','Display'])
  const exported=await open(xcodeArchive(a,template))
  assert.deepEqual(names(exported),names(a))
  for(const file of a)assert.equal(exported.find(f=>fileLabel(f)===fileLabel(file)).source,file.source)
})
test('Package model actor writes reach a query in a sibling module and survive restart',{timeout:120000},async t=>{
  const {page,origin,ready,click,see}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Repo.zip',mimeType:'application/zip',buffer:packageApp})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await see('Cards 0')
  await see('1969-12-31')
  await click('Insert')
  await see('Cards 1')
  await see('Library card')
  await page.click('#restart')
  await ready()
  await see('Cards 1')
  await see('Library card')
})
