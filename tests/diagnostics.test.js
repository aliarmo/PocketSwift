import test from 'node:test'
import assert from 'node:assert/strict'
import {zipSync,strToU8} from 'fflate'
import {playground,dropProject} from './playground.js'
import {swiftCode,appTarget,previewOptions} from '../web/swift.js'
import {platformSource} from '../web/platform.js'
import {blockingImports,inspectProject} from '../web/compatibility.js'
import {chooseComponent,independentPreviews} from '../web/isolated.js'
import {compile} from '../compiler.js'

const source = (name,source,module)=>({name:name+'.swift',source,...(module?{module}:{})})
test('Release is chosen consistently only when it removes every missing import',()=>{
  const mode=source('Diagnostic',`import SwiftUI
#if DEBUG && os(iOS)
import QuickLook
#elseif !DEBUG
import Compression
#endif`)
  const release=inspectProject([mode])
  assert.equal(release.release,true)
  assert.deepEqual(release.missing,[])
  assert.match(release.partial[0],/Release.*QuickLook/)
  assert(release.supported.includes('Compression'))
  const unresolved=inspectProject([mode,source('StillMissing','import AppKit')])
  assert.deepEqual(unresolved.missing.map(m=>m.name),['QuickLook','AppKit'])
  assert(!unresolved.release)
  const debug=inspectProject([mode,source('Local','struct Entry {}','QuickLook')])
  assert.equal(debug.missing.length,0)
  assert(!debug.release&&!debug.supported.includes('Compression'))
})

test('The preview picker skips inactive platforms without renumbering source locations',()=>{
  const file=source('Phone',[
    'import SwiftUI',
    '#if os(macOS)',
    '@main struct Desktop: App { var body: some Scene { WindowGroup { Text("Mac") } } }',
    '#Preview("Desktop") { MacOnly() }',
    '#elseif canImport(Feature)',
    '    #Preview("Local library") { Text("With library") }',
    '#else',
    '    #Preview("Phone") { Text("No library") }',
    '#endif',
  ].join('\n'))
  const withLibrary=[file,source('Feature','public enum Library {}','Feature')]
  assert.deepEqual(previewOptions(withLibrary),[{key:'Phone.swift:2',title:'#Preview · Local library'}])
  assert.deepEqual(previewOptions([file]),[{key:'Phone.swift:3',title:'#Preview · Phone'}])
  assert.match(appTarget([file],'',{forPreview:true})[0].source,/WindowGroup[\s\S]*Text\("No library"\)/)
  assert.throws(()=>appTarget([file],'Phone.swift:1',{forPreview:true}),/existing #Preview/)
  assert.deepEqual(independentPreviews([file]).map(p=>p.key),['Phone.swift:3'])
})
const conditional = `// import Firebase
import SwiftUI
let message = "import StoreKit"
#if os(iOS) && (canImport(UIKit) || targetEnvironment(macCatalyst))
#if !canImport(Buttons)
import Combine
#elseif canImport(Buttons)
import Buttons
#else
import ARKit
#endif
#else
import AppKit
#endif
/* #if os(iOS)
import CloudKit
#endif */
#if swift(>=5.9)
import Security
#endif
@preconcurrency import MapKit
import struct MissingThing.Unit
public import FirebaseCore
`.replaceAll('\n','\r\n')

test('import checks agree with conditional browser sources and preserve Swift offsets',async()=>{
  const main=source('Screen',conditional)
  const files=[main,source('Button','public struct CoolButton {}','Buttons')]
  const code=platformSource(conditional,swiftCode(conditional),new Set(['Buttons']))
  assert.equal(code.length,conditional.length)
  assert.equal(code.split('\r\n').length,conditional.split('\r\n').length)
  assert.match(code,/import Buttons/)
  assert.doesNotMatch(code,/import (AppKit|Combine|ARKit)/)
  assert.match(code,/#if swift\(>=5\.9\)\r\nimport Security/)
  const report=inspectProject(files)
  assert.deepEqual(report.modules,['Buttons'])
  assert.deepEqual(report.supported,['Buttons','MapKit','SwiftUI'])
  assert.deepEqual(report.missing.map(m=>m.name),['MissingThing','FirebaseCore'])
  assert.equal(report.partial.length,1)
  assert.match(report.partial[0],/local grid/)
  for(const {name,uses:[loc]} of report.missing) {
    assert.equal(conditional.slice(loc.index,loc.index+name.length),name)
    assert.equal(conditional.split('\n')[loc.line-1].includes(name),true)
  }
  assert.doesNotMatch(blockingImports(report),/MissingThing/)
  await assert.rejects(compile(files),/Screen\.swift:\d+: FirebaseCore/)
  main.source=conditional.replace('public import FirebaseCore','')
  assert.equal(blockingImports(inspectProject(files)),'')
  assert.ok(inspectProject([main]).supported.includes('Combine'))
  assert.deepEqual(inspectProject([source('Safe','let value = "import FirebaseCore"')]).missing,[])
})

const library=[
  source('Shared','import Theme\npublic struct LabelView {}','Buttons'),
  source('Palette','import SwiftUI\npublic enum Palette {}','Theme'),
  {name:'LICENSE-Theme.txt',source:'project notice',module:'Theme'},
  source('Absent','import FirebaseAuth','Backend')
]
const files=[
  source('Main','import SwiftUI\n@main struct StoreApp: App { var body: some Scene { WindowGroup{ Cell() } } }'),
  source('Cell',`import SwiftUI
struct Cell:View {var body:some View{Text(Title.value).blueInk()}}
#if os(macOS)
#Preview { Dashboard() }
#endif
#Preview("Local") { Cell() }
#Preview { Cell().background(Tracker.live) }
#Preview { Dashboard() }
#Preview { TrackerView() }`),
  source('Title',`import Buttons
enum Title{static let value=Copy.hello}
`),
  source('Localized',`enum Copy{static let hello="Dashboard()"}`),
  source('Decoration',`import SwiftUI
extension View {func blueInk()->some View { foregroundColor(.blue) }}`),
  source('Dashboard',`import FirebaseCore
struct Dashboard: View { var body:some View{EmptyView()} }`),
  source('Tracker',`import Backend
enum Tracker {static var live: Color{.red}}`),
  source('TrackerView',`struct TrackerView: View { var body:some View{Dashboard()} }`),
  source('Unrelated',`import Security
private struct Cell {}`),
  {name:'Localizable.xcstrings',source:'{"sourceLanguage":"en","strings":{},"version":"1.0"}'},
  {name:'unrelated.json',source:'{}'},
  ...library,
]
test('independent view inference accepts only top-level declarations with usable inputs',()=>{
  const candidates=[source('Screen',String.raw`import SwiftUI
struct Simple: View {var body: some View {Text("OK")}}
private struct Profile: SwiftUI.View, Equatable {
  @Environment(\.dismiss) var dismiss
  @State private var count = 2
  let title: String = "}"
  var body: some View {Text(title)}
}
struct Styled: Equatable, SwiftUI.View {
  let title: String
  init(title: String = "Start"){self.title = title}
  var body: some View { Text(title) }
}
private struct Legacy: PreviewProvider {
  static var previews: some View { NeedsInput(name:"Sample") }
}
struct NeedsInput: View { let name: String; var body: some View {Text(name)} }
struct DataModel: View { @EnvironmentObject var value: Model; var body: some View {Text("A")} }
struct NeedsInit: View { init(_ value:Int){}; var body: some View {Text("B")} }
struct Missing: View {
  @State var count = 2
  @Binding var selected: Int
  var body: some View {Text("C")}
}
struct Indirect: View {
  var count: Int {didSet {print(count)}}
  var body: some View {Text("D")}
}
struct Observing: View {
  @ObservedObject var model: Sample
  var body: some View {Text("E")}
}
struct Container { struct Inner: View {var body: some View { EmptyView() }} }
struct Generic<T>: View {var body: some View { EmptyView() }}
// struct Fake: View { var body: some View { EmptyView() } }
#if os(macOS)
struct Desktop: View {var body: some View { EmptyView() }}
#endif`),source('Blocked','import FirebaseCore\nstruct Offline: View { var body: some View { Text("Private") }}')]
  assert.deepEqual(previewOptions(candidates),[])
  assert.deepEqual(independentPreviews(candidates),[])
  const choices=independentPreviews(candidates,undefined,{infer:true})
  assert.deepEqual(choices.map(o=>o.key),['Screen.swift:provider:Legacy','Screen.swift:view:Profile',
    'Screen.swift:view:Simple','Screen.swift:view:Styled'])
  for(const choice of choices){
    const selected=chooseComponent(candidates,choice.key)
    assert.equal(selected.swift,1)
    const start=appTarget(selected.files,selected.key,{forPreview:true})
    assert(start[0].source.includes(choice.kind==='provider'?'Legacy.previews':choice.key.split(':').at(-1)+'()'))
  }
  assert.throws(()=>appTarget(candidates,'Screen.swift:view:NeedsInput',{forPreview:true}),/existing #Preview/)
  assert.throws(()=>appTarget(candidates,'Screen.swift:view:Simple();foo()',{forPreview:true}),/existing #Preview/)
})

test('private SwiftUI views and PreviewProvider run in an editable copy without a macro', {timeout:90000},async t=>{
  const {page,origin,ready,see,click}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  const source=`import SwiftUI
private struct Counter: View {
  @State private var number = 0
  var body: some View { Button("Count " + String(number)){number += 1} }
}
#if DEBUG
private struct Legacy: PreviewProvider {
  static var previews: some View { Text("Legacy example") }
}
#endif`
  const zip=zipSync({'Info.swift':strToU8(source),'App.swift':strToU8(
    'import SwiftUI\n@main struct TestApp: App {var body: some Scene {WindowGroup {Text("Full project")}}}')})
  await dropProject(page,{name:'app.zip',mimeType:'application/zip',buffer:Buffer.from(zip)})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  const original=await page.inputValue('#example')
  await page.click('#projectCheck')
  const options=page.getByLabel('Independent preview')
  assert.equal(await options.inputValue(),'Info.swift:provider:Legacy')
  await page.getByRole('button',{name:'Run preview'}).click()
  await ready()
  await see('Legacy example')
  assert.equal(await page.inputValue('#source'),source)
  await page.selectOption('#previewTarget','Info.swift:view:Counter')
  await page.click('#run')
  await ready()
  await click('Count 0')
  await see('Count 1')
  assert.equal(await page.inputValue('#source'),source)
  await page.selectOption('#example',original)
  await ready()
  await see('Full project')
})

test('independent views resolve labeled initializers and only relevant nominal extensions',()=>{
  const inputs=[
    source('Banner',String.raw`import SwiftUI
struct Banner: View {
  @Environment(\.colorScheme) var scheme
  var body: some View { Text(Model().title).background(Color(hex:123)).accessibilityLabel("Banner") }
}`),
    source('Theme','extension Color { init(hex value:Int){ self = .white } }'),
    source('Other','import FirebaseAuth\nextension Color { init(token:String) { self = .red } }'),
    source('Model','struct Model {}'),
    source('Details','extension Model { var title:String { "Hi" } }'),
    source('Remote','struct Remote {}'),
    source('Unused','import FirebaseCore\nextension Remote { var title:String { "A" }; func accessibilityLabel(){} }'),
    source('Unrelated','import FirebaseCore\nextension Route { var colorScheme:String { "A" } }')
  ]
  const choice=chooseComponent(inputs,'Banner.swift:view:Banner')
  assert.deepEqual(choice.files.map(f=>f.name),['Banner.swift','Theme.swift','Model.swift','Details.swift'])
})

test('independent previews follow transitive Swift modules, extensions and selected macro only',()=>{
  const original=structuredClone(files)
  const result=independentPreviews(files)
  assert.deepEqual(result.map(o=>o.key),['Cell.swift:2'])
  const choice=chooseComponent(files,'Cell.swift')
  assert.equal(choice.title,'Local')
  assert.deepEqual(choice.files.map(f=>f.name),['Cell.swift','Title.swift','Localized.swift',
    'Decoration.swift','Localizable.xcstrings','Shared.swift','Palette.swift','LICENSE-Theme.txt'])
  assert.equal(choice.swift,6)
  assert.throws(()=>chooseComponent(files,'Cell.swift:3'),/No independent/)
  const launch=appTarget(choice.files,choice.key,{forPreview:true})
  assert.match(launch[0].source,/@main/)
  assert.deepEqual(files,original)
})

test('a blocked app opens a working independent preview and preserves the original draft',async(t)=>{
  const {page,ui,origin,ready,see}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  const original=`import SwiftUI
// only the full app needs this module
import FirebaseCore
@main struct StoreApp:App {var body:some Scene { WindowGroup{ Card() }}}`
  const component=`import SwiftUI
struct SoftBorder:TextFieldStyle {
  func _body(configuration:TextField<Self._Label>)->some View {
    configuration.padding(EdgeInsets(top:4,leading:8,bottom:4,trailing:8)).background(Color(.tertiarySystemBackground))
  }
}
struct Card:View {
  @State var name=""
  var body:some View {
    VStack {
      TextField("Alias",text:$name).textFieldStyle(SoftBorder()).textContentType(.nickname)
      Text("Hi " + name).accessibilityHint("Updated live")
      Text(Title.text)
    }
  }
}
#Preview("First") { Text("First preview") }
#Preview("Second") { Card() }
`
  const zip=zipSync({
    'App.swift':strToU8(original),
    'Views/Card.swift':strToU8(component),
    'Models/Title.swift':strToU8('enum Title { static let text = "Local mode" }'),
    'Other.swift':strToU8('import FirebaseAuth')
  })
  const posts=[]
  page.on('request',r=>{if(r.url()===origin+'/compile'&&r.method()==='POST')posts.push(r.postDataJSON())})
  await dropProject(page,{name:'store.zip',mimeType:'application/zip',buffer:Buffer.from(zip)})
  const issue=page.locator('#projectIssue')
  await issue.waitFor()
  const full=await page.inputValue('#example')
  await page.click('#run')
  await page.locator('#error:not([hidden])').waitFor()
  assert.match(await page.textContent('#error'),/FirebaseCore/)
  await see('750 ml')
  assert.equal(posts.length,0)
  await issue.click()
  await page.locator('#projectDetails .source-links button').filter({hasText:'App.swift'}).click()
  assert.equal(await page.inputValue('#files'),'App.swift')
  assert.equal(await page.locator('#source').evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'FirebaseCore')
  await page.click('#projectCheck')
  await page.getByLabel('Independent preview').selectOption('Card.swift:2')
  await page.getByRole('button',{name:'Run preview'}).click()
  await ready()
  await see('Local mode')
  assert.equal(posts.length,1)
  assert.deepEqual(posts[0].files.map(f=>f.name),['Card.swift','Title.swift'])
  assert.equal(await page.inputValue('#source'),component)
  const field=ui.locator('input[data-content-type=nickname]')
  await field.fill('Ming')
  await see('Hi Ming')
  await ui.locator('[aria-description="Updated live"]').waitFor()
  await page.selectOption('#example',full)
  await issue.waitFor()
  await page.selectOption('#files','App.swift')
  assert.equal(await page.inputValue('#source'),original)
  await page.fill('#source',original.replace('import FirebaseCore',''))
  await page.selectOption('#files','Other.swift')
  await page.fill('#source','// local only')
  await issue.waitFor({state:'hidden'})
  await see('Hi Ming')
})
