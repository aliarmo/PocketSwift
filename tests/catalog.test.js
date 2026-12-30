import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate'
import { importProject, xcodeArchive } from '../web/files.js'
import { languages, readCatalog } from '../web/locales.js'
import { minimumIOS } from '../web/project.js'
import { playground, dropProject } from './playground.js'

const application=String.raw`import SwiftUI
@main struct Daily: App {
  var body: some Scene { WindowGroup { Dashboard() } }
}
struct Dashboard: View {
  @State private var count = 1
  @State private var page = 12
  let name = "Tom"
  func card(_ index: Int) -> some View {
    VStack {
      Text("Page \(index)")
      Text(verbatim:"Localized " + String(localized:"Page \(index)"))
      Text("\(count) apples")
      Text("\(name) bought \(count)")
    }
  }
  var body: some View {
    VStack {
      Text(String(localized: "Shop"))
      TabView(selection: $page) {
        ForEach(10...14,id:\.self) { index in
          card(index).tag(index)
        }
      }.tabViewStyle(.page(indexDisplayMode: .always))
      Button("Add") { count += 1 }
    }
  }
}`
const unit=value=>({stringUnit:{state:'translated',value}})
const catalog=JSON.stringify({
  version:'1.0',sourceLanguage:'en',strings:{
    Shop:{localizations:{it:unit('Negozio'),'zh-Hans':unit('水果店')}},
    Add:{localizations:{it:{variations:{device:{iphone:unit('Aggiungi'),other:unit('Altro')}}}}},
    'Page %lld':{localizations:{it:unit('Pagina %lld')}},
    '%lld apples':{localizations:{
      it:{variations:{plural:{one:unit('%lld mela'),other:unit('%lld mele')}}},
      en:{variations:{plural:{one:unit('%lld apple'),other:unit('%lld apples')}}},
    }},
    '%@ bought %lld':{localizations:{it:unit('%2$lld per %1$@')}},
  }
})
const spec=`name: Daily
options:
  deploymentTarget:
    iOS: "18.2"
targets:
  Daily:
    type: application
    platform: iOS
    sources:
      - path: App
        excludes: [Debug, "**/*Tests.swift"]
      - path: Shared
        includes: ["*.xcstrings"]
    postBuildScripts:
      - name: ignored
        script: exit 1
  Companion:
    type: app-extension
    platform: iOS
    sources: [Companion]
  Desktop:
    type: application
    platform: macOS
    sources: [Mac]`
function zip(yaml=spec){
  return Buffer.from(zipSync(Object.fromEntries(Object.entries({
    'Daily/project.yml':yaml,
    'Daily/App/Daily.swift':application,
    'Daily/App/Debug/Daily.swift':'#error("debug")',
    'Daily/App/Nested/OtherTests.swift':'#error("tests")',
    'Daily/Companion/Daily.swift':'#error("widget")',
    'Daily/Mac/App.swift':'#error("desktop")',
    'Daily/Shared/Daily.swift':'#error("unselected")',
    'Daily/Shared/Localizable.xcstrings':catalog,
  }).map(([key,value])=>[key,strToU8(value)]))))
}
const open=data=>importProject([new File([data],'Daily.zip')])

test('An Xcode folder reference preserves nested resources across export, import and Bundle lookups',{timeout:90000},async t=>{
  const source=String.raw`import SwiftUI
@main struct Reader:App{
  var body:some Scene{WindowGroup{
    let names=Bundle.main.urls(forResourcesWithExtension:"md",subdirectory:"Examples") ?? []
    let nested=Bundle.main.url(forResource:"Notes",withExtension:"md",subdirectory:"Examples/More")
    let text=nested.flatMap{try? String(contentsOf:$0,encoding:.utf8)} ?? "Missing"
    VStack{
      Text(names.map{$0.lastPathComponent}.sorted().joined(separator:", "))
      Text(text)
      Text(Bundle.main.url(forResource:"Notes",withExtension:"md",subdirectory:"../Examples/More")==nil ? "Isolated" : "Invalid")
    }
  }}
}`
  const files=[{name:'App.swift',source},{name:'Examples/Notes.md',source:'One'},
    {name:'Examples/Welcome.md',source:'Two'},{name:'Examples/More/Notes.md',source:'Chapter 章'}]
  const template=await readFile('web/project.pbxproj','utf8')
  const exported=unzipSync(xcodeArchive(files,template))
  const pbx=strFromU8(exported['Pocket/Pocket.xcodeproj/project.pbxproj'])
  assert.equal((pbx.match(/lastKnownFileType = folder;/g)??[]).length,1)
  exported['Pocket/README.md']=strToU8('Ignore')
  exported['Pocket/Examples/Test.swift']=strToU8('#error("Not a source file")')
  const data=Buffer.from(zipSync(exported))
  const loaded=await open(data)
  assert.deepEqual(loaded.map(f=>f.name).sort(),files.map(f=>f.name).sort())
  for(const name of ['../Outside.md','Examples/../x.md','Examples/.hidden/file.txt','Examples/Code.swift','A//B.md','A/B/Info.plist']){
    assert.throws(()=>xcodeArchive([files[0],{name,source:'noop'}],template))
  }
  const {page,origin,see,ready}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Reader.zip',mimeType:'application/zip',buffer:data})
  await page.click('#run')
  await ready()
  await see('Notes.md, Welcome.md')
  await see('Chapter 章')
  await see('Isolated')
})
test('An XcodeGen app with shared destinations keeps only iOS, shared and explicitly included sources',async()=>{
  const input={
    'Daily/project.yml':`name: Daily
targets:
  Reader:
    type: application
    supportedDestinations: [macOS, iOS]
    deploymentTarget: {macOS: '14.0', iOS: '18.0'}
    sources:
      - path: Main
        inferDestinationFiltersByPath: true
      - path: Extra
        destinationFilters: [iOS]
        inferDestinationFiltersByPath: true
      - path: Desktop
        destinationFilters: [macOS]
  DesktopOnly:
    type: application
    supportedDestinations: [macOS]
    sources: Desktop`,
    'Daily/Main/App.swift':application,
    'Daily/Main/iOS/Shared.swift':'struct Phone {}',
    'Daily/Main/Title_iOS.swift':'struct Title {}',
    'Daily/Main/macOS/Mac.swift':'import AppKit',
    'Daily/Main/Title_macOS.swift':'import AppKit',
    'Daily/Extra/macOS/Included.swift':'struct Explicit {}',
    'Daily/Desktop/Hidden.swift':'import AppKit',
  }
  const files=await open(zipSync(Object.fromEntries(Object.entries(input).map(([path,value])=>[path,strToU8(value)]))))
  assert.deepEqual(files.filter(f=>f.name.endsWith('.swift')).map(f=>f.name).sort(),
    ['App.swift','Included.swift','Shared.swift','Title_iOS.swift'])
  assert.equal(minimumIOS(files),'18.0')
})
test('XcodeGen selects the declared iOS app, preserves its catalog and regenerates only trusted project data',async()=>{
  const files=await open(zip())
  assert.deepEqual(files.map(f=>f.name).sort(),['Daily.swift','Localizable.xcstrings'])
  assert.equal(minimumIOS(files),'18.2')
  assert.equal(files.find(f=>f.name.endsWith('swift')).source,application)
  const data=xcodeArchive(files,await readFile('web/project.pbxproj','utf8'))
  const exported=unzipSync(data)
  const path=Object.keys(exported).find(p=>p.endsWith('/Localizable.xcstrings'))
  assert.equal(strFromU8(exported[path]),catalog)
  const project=strFromU8(exported['Pocket/Pocket.xcodeproj/project.pbxproj'])
  assert.match(project,/text\.json\.xcstrings/)
  assert.doesNotMatch(project,/exit 1|postBuildScripts|Daily\/Debug/)
  const reopened=await open(data)
  assert.equal(reopened.find(f=>f.name.endsWith('xcstrings')).source,catalog)
  const {table}=languages(reopened)
  assert.match(table('zh-CN'),/水果店/)
  assert.match(table('it-IT'),/Aggiungi/)
  assert.doesNotMatch(table('it-IT'),/Altro/)
  assert.match(table('ja'),/^en\0/)
})
test('Literal XcodeGen and catalog paths reject aliases, invalid input and expansion outside the project',async()=>{
  await assert.rejects(open(zip(spec.replace('path: App','path: ../../../escape'))),/relative/)
  await assert.rejects(open(zip(spec.replace('targets:', 'folder: &alias App\ntargets:').replace('path: App','path: *alias'))),/alias/i)
  await assert.rejects(open(zip(spec.replace('path: App','path: $(SRCROOT)/App'))),/literal/)
  for(const data of [
    {sourceLanguage:'../en',strings:{}},
    {sourceLanguage:'it',strings:[]},
    {sourceLanguage:'it',strings:{name:{localizations:{'../../it':unit('unsafe')}}}},
    {sourceLanguage:'it',strings:{name:{localizations:{it:unit('value\0key')}}}},
    {sourceLanguage:'it',strings:{name:{localizations:{it:unit(42)}}}},
  ])assert.throws(()=>readCatalog(JSON.stringify(data)),/Invalid Localizable/)
})
test('Page tags, live translations, plural changes and reordered arguments retain state across language changes',{timeout:120000},async t=>{
  const {page,origin,ready,see,ui}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Daily.zip',mimeType:'application/zip',buffer:zip()})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run'||!document.querySelector('#error').hidden)
  assert.equal(await page.isVisible('#error'),false,await page.innerText('#error'))
  await page.click('#run')
  await ready()
  const language=async locale=>{
    await page.click('#display')
    await page.selectOption('#appLanguage',locale)
    await page.click('#closeDisplay')
  }
  await see('Page 12')
  await see('1 apple')
  await ui.getByRole('button',{name:'Page 5 of 5'}).click()
  await see('Page 14')
  await language('it')
  await see('Negozio')
  await see('Pagina 14')
  await see('Localized Pagina 14')
  await see('1 mela')
  await ui.getByRole('button',{name:'Aggiungi'}).click()
  await see('2 mele')
  await see('2 per Tom')
  await ui.getByRole('group',{name:'Pages',exact:true}).press('ArrowLeft')
  await see('Pagina 13')
  await language('en')
  await see('Page 13')
  await see('2 apples')
  await see('Tom bought 2')
})
