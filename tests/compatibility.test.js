import test from 'node:test'
import assert from 'node:assert/strict'
import { strToU8, zipSync } from 'fflate'
import { dropProject, playground } from './playground.js'
import { requestOrigins } from '../web/requests.js'

const zip = files => ({
  name:'Project.zip', mimeType:'application/zip',
  buffer:Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name,source])=>[name,strToU8(source)]))))
})

async function start(t, options){
  const env=await playground(t,options)
  const {page,origin,ready,see}=env
  await page.goto(origin)
  await see('750 ml')
  return {...env,run:async(files)=>{
    if(files)await dropProject(page,zip(files))
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
    await page.click('#run')
    await ready()
    page.setDefaultTimeout(8000)
  }}
}

test('A shared Combine pipeline queues, recovers, reenters and tears down its children',{timeout:90000},async t=>{
  const {run,click,see,ui}=await start(t)
  await run({'Streams.swift':String.raw`import SwiftUI
import Combine

enum Problem:Error { case broken }
final class Model:ObservableObject {
  @Published var history=""
  var bag=Set<AnyCancellable>()
  var second:AnyCancellable?
  let queries=PassthroughSubject<Int,Never>()
  let results=PassthroughSubject<Int,Never>()
  var complete=[Int:Future<Int,Problem>.Promise]()
  var current=0
  init(){
    let shared=queries
      .flatMap(maxPublishers:.max(1)){ [weak self] index in
        Future<Int,Problem>{ reply in
          self?.history+="begin\(index) "
          self?.complete[index]=reply
        }.map{ $0+2 }.filter{$0>0}.catch{_ in Just(-10)}
      }
      .share()
    shared.subscribe(results).store(in:&bag)
    results.sink(receiveCompletion:{ [weak self] _ in self?.history+="end" },
                 receiveValue:{ [weak self] n in self?.history+="a\(n) " }).store(in:&bag)
    second=shared.sink(receiveValue:{ [weak self] in self?.history+="b\($0) " })
  }
  func run(){
    queries.send(1);queries.send(2);queries.send(3)
    queries.send(completion:.finished)
    queries.send(9)
    complete[1]?(.success(4))
    complete[1]?(.success(9))
    second?.cancel()
    complete[2]?(.failure(.broken))
    complete[3]?(.success(5))
    complete.removeAll()
  }
  func check(){
    var state=""
    let sink=CurrentValueSubject<Int,Problem>(1)
    sink.mapError{ _ in Problem.broken }.replaceError(with:42)
      .assign(to:\.current,on:self).store(in:&bag)
    state+="\(current) "
    sink.send(completion:.failure(.broken))
    sink.send(99)
    state+="\(current) "
    let fallback=PassthroughSubject<Int,Never>()
    // Fail emits synchronously. The fallback remains live until cancelled.
    let token=Fail<Int,Problem>(error:.broken).catch{_ in fallback}.sink{state+="f\($0) "}
    fallback.send(12)
    token.cancel()
    fallback.send(27)
    let first=PassthroughSubject<Int,Never>()
    let queue=PassthroughSubject<String,Never>()
    let running=queue.flatMap{_ in first}.sink{state+="q\($0) "}
    queue.send("abc")
    first.send(1)
    running.cancel()
    first.send(2)
    var replies=[Int]()
    let batch=Just(5).flatMap{Just($0*2)}
    batch.sink(receiveCompletion:{_ in replies.append(42)},receiveValue:{replies.append($0)}).store(in:&bag)
    Empty<Int,Never>().sink(receiveCompletion:{_ in replies.append(1)},receiveValue:{_ in}).store(in:&bag)
    Empty<Int,Never>(completeImmediately:false).sink(receiveCompletion:{_ in replies.append(0)},receiveValue:{_ in}).store(in:&bag)
    history=state+replies.map{String($0)}.joined(separator:",")
  }
}
@main struct Streams:App {
  @StateObject var model=Model()
  var body:some Scene {WindowGroup{
    VStack {
      Button("Start"){model.run()}
      Button("Cancel and finish"){model.check()}
      Text(model.history)
    }
  }}
}`})
  await click('Start')
  await see('begin1 a6 b6 begin2 a-10 begin3 a7 end')
  await click('Cancel and finish')
  await see('1 42 f12 q1 10,42,1')
  assert.equal(await ui.getByText(/begin1/).count(),0)
})

test('A SwiftUI scene delegate shares the window, local URLs and foreground events with Combine',{timeout:90000},async t=>{
  const {page,run,click,see}=await start(t)
  await run({'Scene.swift':String.raw`import UIKit
import Combine
import SwiftUI

private var events=""
final class DemoDelegate:NSObject,UIApplicationDelegate {
  func application(_ app:UIApplication,didFinishLaunchingWithOptions options:[UIApplication.LaunchOptionsKey:Any]?)->Bool{
    events+="L"
    return true
  }
  func application(_ app:UIApplication,configurationForConnecting session:UISceneSession,options:UIScene.ConnectionOptions)->UISceneConfiguration{
    events+="C"
    let config=UISceneConfiguration(name:nil,sessionRole:session.role)
    config.delegateClass=PreviewScene.self
    return config
  }
}
final class PreviewScene:UIResponder,UIWindowSceneDelegate{
  func scene(_ scene:UIScene,willConnectTo session:UISceneSession,options:UIScene.ConnectionOptions){
    if scene.delegate === self { events+="W" }
  }
  func sceneWillEnterForeground(_ scene:UIScene){events+="F"}
  func sceneDidBecomeActive(_ scene:UIScene){events+="A"}
  func sceneWillResignActive(_ scene:UIScene){events+="R"}
  func sceneDidEnterBackground(_ scene:UIScene){events+="B"}
  func scene(_ scene:UIScene,openURLContexts contexts:Set<UIOpenURLContext>){
    if contexts.first?.url.host=="details"{events+="D"}
  }
}
@main struct Demo:App {
  @UIApplicationDelegateAdaptor(DemoDelegate.self) var delegate
  var body:some Scene {WindowGroup {Home()}}
}
struct Home:View {
  @State private var resumes=0
  var body:some View {
    VStack {
      Text("\(events) · \(resumes)")
      Button("Open details"){UIApplication.shared.open(URL(string:"demo://details")!)}
      Button("Capture"){
        let image=UIGraphicsImageRenderer(size:UIScreen.main.bounds.size).image{_ in
          for window in UIApplication.shared.windows where window.isKeyWindow{
            window.drawHierarchy(in:window.frame,afterScreenUpdates:false)
          }
        }
        UIImageWriteToSavedPhotosAlbum(image,nil,nil,nil)
      }
    }.onReceive(NotificationCenter.default.publisher(for:UIApplication.didBecomeActiveNotification)){_ in resumes+=1}
  }
}`})
  await see('LCWFA · 0')
  await click('Open details')
  await see('LCWFAD · 0')
  const hidden=flag=>page.evaluate(flag=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:flag})
    document.dispatchEvent(new Event('visibilitychange'))
  },flag)
  await hidden(true)
  await see('LCWFADRB · 0')
  await hidden(true)
  await hidden(false)
  await see('LCWFADRBFA · 1')
  const dialog=page.locator('dialog.window-capture')
  const downloads=[]
  page.on('download',d=>downloads.push(d))
  await click('Capture')
  await dialog.locator('canvas').waitFor()
  await dialog.getByText('Cancel').click()
  await dialog.waitFor({state:'detached'})
  assert.equal(downloads.length,0)
  await click('Capture')
  const dims=await dialog.locator('canvas').evaluate(c=>[c.width,c.height])
  const saving=page.waitForEvent('download')
  await dialog.getByText('Save PNG').click()
  const download=await saving
  assert.equal(download.suggestedFilename(),'Preview.png')
  const {readFile}=await import('node:fs/promises')
  const bytes=await readFile(await download.path())
  assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a')
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],dims)
  assert.equal(dims[0],780)
  assert.equal(downloads.length,1)
  await download.delete()
  await see('LCWFADRBFA · 1')
})

test('Catalog locales can coexist in siblings, a stored view and an explicit lproj bundle',{timeout:90000},async t=>{
  const {run,see,click,ui}=await start(t)
  const words=(en,de,ja)=>({localizations:Object.fromEntries(Object.entries({en,de,ja}).filter(([,value])=>value)
    .map(([lang,value])=>[lang,{stringUnit:{state:'translated',value}}]))})
  await run({'Localizable.xcstrings':JSON.stringify({sourceLanguage:'en',strings:{
    City:words('City','Stadt','都市'),
    'Items %lld':words('Items %lld','%lld Objekte','%lld 件'),
    'Missing translation':words('Default caption',null,'ラベル')
  }}),'Catalog.swift':String.raw`import SwiftUI
import Foundation
@main struct CatalogApp: App { var body:some Scene{ WindowGroup{PickerView()} } }
struct PickerView: View {
  @State var german = true
  let title=Text("City")
  var fixed:String{
    guard let path=Bundle.main.path(forResource:"ja",ofType:"lproj"),
          let bundle=Bundle(path:path) else{return "missing"}
    return bundle.localizedString(forKey:"City",value:nil,table:nil)
  }
  var body:some View {
    VStack {
      title.environment(\.locale,Locale(identifier:german ? "de-DE":"ja"))
      Text("Items \(7)").environment(\.locale,Locale(identifier:"de"))
      Text("Missing translation").environment(\.locale,Locale(identifier:"de"))
      Text(verbatim:"Japanese "+fixed)
      Text("City")
      Button("Change"){german.toggle()}
    }
  }
}`})
  await see('Stadt')
  await see('7 Objekte')
  await see('Default caption')
  await see('Japanese 都市')
  await see('City')
  await click('Change')
  await see('都市')
  assert.equal(await ui.getByText('Stadt',{exact:true}).count(),0)
  await see('City')
  await click('Change')
  await see('Stadt')
})

test('A SwiftData transaction commits atomically, rolls back throws and isolates schema versions',{timeout:90000},async t=>{
  const {run,see,click,page,ready}=await start(t)
  await run({'Entries.swift':String.raw`import SwiftUI
import SwiftData

@Model final class Entry {
  @Attribute(.unique) var number:Int
  var title:String
  init(number:Int,title:String){self.number=number;self.title=title}
}
enum SampleError:Error { case rejected }
func open(_ major:Int) throws -> ModelContainer{
  let schema=Schema([Entry.self],version:Schema.Version(major,0,0))
  let configuration=ModelConfiguration("entries",schema:schema,isStoredInMemoryOnly:false)
  return try ModelContainer(for:schema,configurations:[configuration])
}
@main struct StoreApp:App {
  let container=try! open(1)
  var body:some Scene {WindowGroup { Screen().modelContainer(container) }}
}
struct Screen:View {
  @Environment(\.modelContext) var context
  @Query(sort:\Entry.number) var entries:[Entry]
  @State var status="Ready"
  var body:some View {
    VStack {
      Text("Saved "+entries.map(\.title).joined(separator:","))
      Text(status)
      Button("Commit"){
        try! context.transaction {
          context.insert(Entry(number:2,title:"Two"))
          context.insert(Entry(number:1,title:"One"))
        }
        status="Changed \(context.hasChanges)"
      }
      Button("Reject"){
        do{
          try context.transaction {
            entries[0].title="Corrupted"
            context.delete(entries[1])
            context.insert(Entry(number:3,title:"Three"))
            throw SampleError.rejected
          }
        }catch{
          let fresh=try! context.fetch(FetchDescriptor<Entry>(sortBy:[SortDescriptor(\Entry.number)]))
          status="Rolled back "+fresh.map(\.title).joined(separator:",")
        }
      }
      Button("Other version"){
        let other=try! open(2)
        let count=try! other.mainContext.fetchCount(FetchDescriptor<Entry>())
        status="Other: \(count)"
      }
    }
  }
}`})
  await click('Commit')
  await see('Saved One,Two')
  await see('Changed false')
  await click('Reject')
  await see('Rolled back One,Two')
  await see('Saved One,Two')
  await click('Other version')
  await see('Other: 0')
  await page.click('#restart')
  await ready()
  await see('Saved One,Two')
})

test('Child tab labels keep state, and leading edge navigation respects direction and hidden back buttons',{timeout:90000},async t=>{
  const {page,ui,run,see,click}=await start(t)
  await run({'Main.swift':String.raw`import SwiftUI
@main struct TabsApp:App {
  var body:some Scene{WindowGroup{Root()}}
}
struct Root:View{
  @State private var selection=0
  var body:some View{
    TabView(selection:$selection){
      FirstTab().tag(0)
      SecondTab().tag(1)
    }
  }
}
struct FirstTab:View{
  @State private var total=0
  var body:some View{
    NavigationStack{
      VStack{
        Button("Add") {total+=1}
        Text("Total \(total)")
        NavigationLink("Open",destination:Text("Detail").navigationBarHidden(true))
        NavigationLink("Lock",destination:Locked())
      }.navigationTitle("Index")
    }.tabItem{Text("Collection")}
  }
}
struct SecondTab:View{
  var body:some View{
    NavigationStack{NavigationLink("Next",destination:Text("Second detail"))}
      .environment(\.layoutDirection,.rightToLeft)
      .tabItem{Label("Explore",systemImage:"magnifyingglass")}
  }
}
struct Locked:View {
  @Environment(\.dismiss) var dismiss
  var body:some View{
    Button("Close"){dismiss()}.navigationBarBackButtonHidden()
  }
}`})
  const tab=name=>ui.getByRole('tab',{name})
  const swipe=async (from,to,side=1)=>{
    const {x,y,width,height}=await ui.boundingBox()
    const point=n=>[x+(side===1?n:390-n)*width/390,y+.45*height]
    await page.mouse.move(...point(from))
    await page.mouse.down()
    await page.mouse.move(...point(to),{steps:11})
    await page.mouse.up()
    await page.waitForTimeout(280)
  }
  await tab('Collection').waitFor()
  await click('Add')
  await see('Total 1')
  await click('Open')
  await see('Detail')
  await swipe(49,219)
  await see('Detail')
  await swipe(6,54)
  await see('Detail')
  await swipe(6,189)
  await see('Total 1')
  await click('Lock')
  await swipe(6,189)
  await click('Close')
  await tab('Explore').click()
  await click('Next')
  await see('Second detail')
  await swipe(6,189)
  await see('Second detail')
  await swipe(6,189,-1)
  await ui.getByRole('button',{name:'Next'}).waitFor()
  await tab('Collection').click()
  await see('Total 1')
})

test('An inline model keeps its identity during child state updates and changes with parent inputs',{timeout:90000},async t=>{
  const {run,see,click}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
var builds=0
final class Fetch:ObservableObject, Identifiable {
  @Published var response=""
  let number:Int
  init(){builds+=1;number=builds}
}
final class Shared:ObservableObject {
  @Published var selection="Day"
}
let shared=Shared()
struct Pair<A:View,B:View>:View{
  let views:TupleView<(A,B)>
  init(@ViewBuilder make:()->TupleView<(A,B)>){views=make()}
  var body:some View{views.value.1;views.value.0}
}
struct Entry:View{
  let model:Fetch
  let input:String
  @State var taps=0
  var body:some View{
    Pair{
      Button("Tap"){taps+=1}
      Text("\(input) #\(model.number) taps \(taps)")
    }
  }
}
struct Settings {
  let index:Int
  let featured:Bool
  let rate:Double
  let name:String?
}
struct Wrapper:View {
  let settings:Settings
  var body:some View{
    Entry(model:Fetch(),input:settings.name ?? String(settings.index))
  }
}
struct External:View{
  var body:some View{
    let local=Shared()
    Text("External \(shared.selection) \(local.selection)")
  }
}
@main struct Models:App{
  var body:some Scene{WindowGroup{Screen()}}
}
struct Screen:View{
  @State var index=1
  @State var show=true
  var body:some View{
    VStack{
      if show {Wrapper(settings:Settings(index:index,featured:true,rate:2.5,name:nil))}
      External()
      Button("Next"){index+=1}
      Button("Change"){shared.selection="Night"}
      Button("Visibility"){show.toggle()}
    }
  }
}`})
  await see('1 #1 taps 0')
  await click('Tap')
  await see('1 #1 taps 1')
  await click('Change')
  await see('External Night Day')
  await see('1 #1 taps 1')
  await click('Next')
  await see('2 #2 taps 1')
  await click('Visibility')
  await click('Visibility')
  await see('2 #3 taps 0')
})

test('NumberFormatter parses locale-aware fields and qualified constructors repeatedly on WASI',{timeout:90000},async t=>{
  const {run,see,click}=await start(t)
  await run({'Numbers.swift':String.raw`import SwiftUI
import Foundation

@main struct Numbers:App {
  var body:some Scene { WindowGroup { Inputs() } }
}
struct Inputs:View {
  @State private var updates=0
  private func summary()->String {
    let us=Foundation.NumberFormatter()
    us.locale=Locale(identifier:"en_US")
    us.numberStyle = .decimal
    guard us.number(from:"1,250.5")?.doubleValue==1250.5,
          us.number(from:"-4,500,000,000")?.int64Value == -4500000000,
          us.number(from:"12abc")==nil,us.number(from:"12,5")==nil else{return "US failed"}
    us.numberStyle = .currency
    guard us.number(from:"$42")?.intValue==42 else{return "Currency failed"}
    let de=NumberFormatter()
    de.locale=Locale(identifier:"de_DE")
    de.numberStyle = .decimal
    guard de.number(from:"1.234,75")?.doubleValue==1234.75 else{return "DE failed"}
    de.numberStyle = .percent
    guard de.number(from:"12,5 %")?.doubleValue==0.125 else{return "Percent failed"}
    let large=NumberFormatter()
    guard large.number(from:"9007199254740993")?.int64Value == 9007199254740993 else{return "Precision failed"}
    return "Parsed \(updates)"
  }
  var body:some View { VStack { Text(summary()); Button("Repeat"){updates+=1} } }
}`})
  await see('Parsed 0')
  for(let i=1;i<=4;i++){
    await click('Repeat')
    await see('Parsed '+i)
  }
})

test('Cross-file numeric models preserve large IDs, signed literals and ordinary Int indices',{timeout:90000},async t=>{
  const {run,see}=await start(t)
  await run({
    'Models.swift':String.raw`import Foundation
struct Orbit:Codable {
  let distance:Int?
  let year:Int
}
struct Satellite:Identifiable,Codable {
  let id:Int
  let index:Int
}
struct Station:Decodable {
  let id:UInt?
}
struct Other {
  let id:Int
}
`,
    'App.swift':String.raw`import SwiftUI
import Foundation
@main struct Launch:App {
  func roundTrip()->String {
    let first=Orbit(distance:4_500_000_000,year:2000)
    let second=Orbit(distance:-5_100_000_000,year:2026)
    let plain:Int=Other(id:first.year).id
    let raw=Data(#"{"id":9007199254740993,"index":1}"#.utf8)
    let decoder=JSONDecoder()
    do {
      let satellite=try decoder.decode(Satellite.self,from:raw)
      let station=try decoder.decode(Station.self,from:raw)
      let orbits=try decoder.decode([Orbit].self,from:JSONEncoder().encode([first,second]))
      let index:Int=satellite.index
      guard let n=orbits[index].distance,let code=station.id else{return "absent"}
      return "\(satellite.id) / \(code) / \(n) / \(plain)"
    } catch {return String(describing:error)}
  }
  var body:some Scene { WindowGroup { Text(roundTrip()) } }
}`})
  await see('9007199254740993 / 9007199254740993 / -5100000000 / 2000')
})

test('A decoded ID used by an Int-only API keeps its original type',{timeout:90000},async t=>{
  const {run,see}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
struct User:Decodable { let id:Int }
func indexValue(_ value:Int)->String { "ID \(value)" }
@main struct AppEntry:App {
  var body:some Scene { WindowGroup { Text(indexValue(User(id:42).id)) } }
}`})
  await see('ID 42')
})

test('switchToLatest handles synchronous replacement, late completion, failure and cancellation',{timeout:90000},async t=>{
  const {run,see}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
import Combine
enum Problem:Error { case failure }
func evaluate()->String {
  typealias Stream=AnyPublisher<String,Problem>
  let parent=PassthroughSubject<Stream,Problem>()
  let stale=PassthroughSubject<String,Problem>()
  let last=PassthroughSubject<String,Problem>()
  var output=""
  let token=parent.switchToLatest().sink(receiveCompletion:{end in
    switch end {case .finished:output+=".";case .failure:output+="!"}
  },receiveValue:{text in
    output+=text
    if text=="a" {parent.send(last.eraseToAnyPublisher())}
  })
  parent.send(stale.eraseToAnyPublisher())
  stale.send("s")
  parent.send(Just("a").setFailureType(to:Problem.self))
  stale.send("z")
  stale.send(completion:.failure(.failure))
  last.send("b")
  parent.send(completion:.finished)
  last.send("c")
  last.send(completion:.finished)
  token.cancel()
  let subject=PassthroughSubject<Stream,Never>()
  let second=subject.switchToLatest().sink(receiveCompletion:{_ in output+="!"},receiveValue:{output+=$0})
  subject.send(Fail(error:Problem.failure).eraseToAnyPublisher())
  subject.send(Just("late").setFailureType(to:Problem.self))
  second.cancel()
  let cancelled=PassthroughSubject<PassthroughSubject<String,Never>,Never>()
  let stream=PassthroughSubject<String,Never>()
  let third=cancelled.switchToLatest().sink{output+=$0}
  cancelled.send(stream)
  stream.send("x")
  third.cancel()
  stream.send("ignored")
  return output
}
@main struct Root:App {
  var body:some Scene { WindowGroup { Text(evaluate()) } }
}`})
  await see('sabc.!x')
})

test('Custom Combine publishers bound four inner requests and collect in completion order',{timeout:90000},async t=>{
  const {run,see}=await start(t)
  await run({'Feeds.swift':String.raw`import SwiftUI
import Combine

struct Article:Publisher {
  typealias Output=Int
  typealias Failure=Error
  let topic:PassthroughSubject<Int,Error>
  func receive<S:Subscriber>(subscriber:S) where S.Input==Int,S.Failure==Error {
    topic.map{$0*2}.receive(subscriber:subscriber)
  }
}
func collectFeed()->String {
  let feeds=(0..<6).map{_ in PassthroughSubject<Int,Error>()}
  var started=[Int](),values=[Int](),completionCount=0
  let token=Publishers.Sequence(sequence:0..<6)
    .flatMap(maxPublishers:.max(4)){id in
      started.append(id)
      return Article(topic:feeds[id])
    }
    .collect()
    .sink(receiveCompletion:{_ in completionCount+=1},receiveValue:{values=$0})
  guard started==[0,1,2,3] else{return "Wrong initial set \(started)"}
  feeds[5].send(99)
  for index in [3,4,0,5,1,2] {
    guard started.contains(index),values.isEmpty else{return "Released early"}
    feeds[index].send(index)
    feeds[index].send(completion:.finished)
  }
  token.cancel()
  return "\(started.count) | \(values) | \(completionCount)"
}
@main struct AppEntry:App {
  var body:some Scene { WindowGroup { Text(collectFeed()) } }
}`})
  await see('6 | [6, 8, 0, 10, 2, 4] | 1')
})

test('A formatter reply preserves a replacement selection made after blur and before the worker returns', {timeout:90000},async t=>{
  const {page,run,ui,see}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
import Foundation
@main struct Root:App {
  var body:some Scene {WindowGroup { TestView() }}
}
struct TestView:View {
  @State var mass=0.0
  @State var text=""
  @State var done=0
  @State var searched=0
  @State var query=""
  var body:some View {
    VStack{
      TextField("Mass",value:$mass,formatter:NumberFormatter())
      TextField("Formula",text:$text).submitLabel(.search)
      Text("Mass \(Int((mass * 100).rounded()))")
      Text("Text \(done) Search \(searched)")
    }
    .searchable(text:$query)
    .onSubmit(of:.search){searched += 1}
    .onSubmit(of:.text){done += 1}
  }
}`})
  const field=ui.getByRole('textbox',{name:'Mass'})
  await field.fill('180.')
  await see('Mass 18000')
  await field.evaluate(el=>{el.blur();el.focus();el.setSelectionRange(0,el.value.length,'backward')})
  await page.waitForFunction(()=>document.querySelector('#screen [aria-label="Mass"]').value==='180')
  assert.deepEqual(await field.evaluate(e=>[e.selectionStart,e.selectionEnd,e.selectionDirection]),[0,3,'backward'])
  await page.keyboard.insertText('180.16')
  await see('Mass 18016')
  await ui.getByRole('textbox',{name:'Formula'}).press('Enter')
  await see('Text 1 Search 0')
  await ui.getByRole('textbox',{name:'Search'}).press('Enter')
  await see('Text 1 Search 1')
})

test('A local XML data plist is available through Bundle and NSDictionary', {timeout:90000},async t=>{
  const {run,see}=await start(t)
  await run({
    'Resources/Plan.plist':'<?xml version="1.0"?><plist version="1.0"><dict><key>Task</key><string>Read &amp; write</string></dict></plist>',
    'App.swift':String.raw`import SwiftUI
import Foundation
@main struct Root:App {
  let plan = Bundle.main.url(forResource:"Plan",withExtension:"plist").flatMap{NSDictionary(contentsOf:$0)}
  var body:some Scene{WindowGroup{
    Text(plan?.object(forKey:"Task") as? String ?? "Missing")
  }}
}`,
  })
  await see('Read & write')
})

test('A local integer recurrence can outgrow a 32-bit word without changing indices or public APIs',{timeout:90000},async t=>{
  const {run,see}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
final class Store:ObservableObject{
  @Published var amount:Int?
  @Published var last:Int = -1
  func calculate(){
    amount = count(steps:40)
    let a:[String] = ["yes"]
    let index:Int = last-39
    if a[index]=="yes" { last += 1 }
  }
  private func count(steps:Int)->Int{
    var total=1
    for step in 0..<steps {
      total *= 2
      last=step
    }
    return total
  }
}
struct Sample:View {
  @StateObject private var store=Store()
  var body:some View{
    Text("Total \(String(store.amount ?? 0)), steps \(store.last)").onAppear{store.calculate()}
  }
}
@main struct Root:App {var body:some Scene{WindowGroup{Sample()}}}`})
  await see('Total 1099511627776, steps 40')
})

test('Published assignments, CombineLatest and HandleEvents forward demand and release subscribers', {timeout:90000},async t=>{
  const {run,see,click}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
import Combine
final class Limited:Subscriber {
  typealias Input=Int
  typealias Failure=Never
  var received=[Int]()
  var ends=0
  func receive(subscription:Subscription){subscription.request(.max(2))}
  func receive(_ input:Int)->Subscribers.Demand{received.append(input);return .none}
  func receive(completion:Subscribers.Completion<Never>){ends += 1}
}
final class Owner:ObservableObject{
  @Published var name=""
  @Published var count:Int?=nil
  @Published private(set) var summary=""
  init(){
    Publishers.CombineLatest($name,$count)
      .map{($0.0.isEmpty ? "none":$0.0)+" "+String($0.1 ?? -1)}
      .assign(to:&$summary)
  }
  func connect(_ source:AnyPublisher<String,Never>){source.assign(to:&$name)}
}
struct Screen:View {
  @StateObject var model=Owner()
  @State private var log=""
  var body:some View{
    VStack{
      Text(model.summary)
      Text(log)
      Button("Run"){
        let limited=Limited()
        var events=""
        [4,5].publisher.handleEvents(
          receiveSubscription:{_ in events+="S"},
          receiveOutput:{events+=String($0)},
          receiveCompletion:{_ in events+="F"},
          receiveCancel:{events+="C"},
          receiveRequest:{events+=String($0.max ?? 0)}
        ).subscribe(limited)
        let source=PassthroughSubject<String,Never>()
        var owner:Owner?=Owner()
        weak var weakOwner=owner
        owner?.connect(source.handleEvents(receiveCancel:{events+="D"}).eraseToAnyPublisher())
        source.send("yes")
        owner=nil
        if weakOwner == nil {events+="R"}
        model.name="done"
        model.count=limited.received.reduce(0,+)
        log=events+" "+String(limited.ends)
      }
    }
  }
}
@main struct Root:App{var body:some Scene{WindowGroup{Screen()}}}`})
  await see('none -1')
  await click('Run')
  await see('done 9')
  await see('S245FDR 1')
})

test('A stacked luminance mask cuts a real hole out of an offset rounded rectangle',{timeout:90000},async t=>{
  const {page,ui,run}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
@main struct MaskApp:App{
  var body:some Scene {WindowGroup{ContentView()}}
}
struct ContentView:View {
  var body:some View{
    Rectangle().fill(Color(red:1,green:0,blue:0))
      .mask(ZStack {
        RoundedRectangle(cornerRadius:6).offset(CGSize(width:24,height:0)).fill(Color.white)
        RoundedRectangle(cornerRadius:6).foregroundColor(.black).offset(x:-24)
      }.compositingGroup().luminanceToAlpha())
      .frame(width:100,height:48)
      .background(Color.white)
  }
}`})
  const target=ui.locator('[data-effect="maskLuma"]')
  const png=await target.screenshot()
  const samples=await page.evaluate(async base64=>{
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
    const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
    const c=new OffscreenCanvas(image.width,image.height).getContext('2d')
    c.drawImage(image,0,0)
    const values=[.1,.5,.9].map(x=>[...c.getImageData(Math.floor(x*image.width),Math.floor(image.height*.5),1,1).data])
    image.close()
    return values
  },png.toString('base64'))
  const white=([r,g,b])=>r>230&&g>230&&b>230
  assert(white(samples[0])&&white(samples[1]),JSON.stringify(samples))
  const [r,g,b]=samples[2]
  assert(r>230&&g<30&&b<30,JSON.stringify(samples))
})

test('Queue-local values and cooperative synchronous waits serialize mixed work',{timeout:90000},async t=>{
  const {run,see,click}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
import Foundation
@main struct QueueApp:App{
  var body:some Scene{WindowGroup{QueueView()}}
}
struct QueueView:View{
  @State private var report="idle"
  var body:some View{
    VStack {
      Text(report)
      Button("Loop"){
        let queue=DispatchQueue(label:"resubmit")
        let never=DispatchSemaphore(value:0)
        var again=true
        func tick(){ if again {queue.async{tick()}} }
        tick()
        let result=never.wait(timeout:.distantFuture)
        again=false
        report=result == .timedOut ? "Yielded" : "Unexpected signal"
      }
      Button("Go"){
        let key=DispatchSpecificKey<String>()
        DispatchQueue.main.setSpecific(key:key,value:"M")
        let queue=DispatchQueue(label:"database",qos:.userInitiated)
        queue.setSpecific(key:key,value:"D")
        let reader=DispatchQueue(label:"reader",target:queue)
        let group=DispatchGroup()
        let semaphore=DispatchSemaphore(value:0)
        var events=""
        queue.async(group:group){
          events += DispatchQueue.getSpecific(key:key) ?? "?"
          events += Thread.isMainThread ? "m":"w"
          semaphore.signal()
        }
        if semaphore.wait(timeout:.distantFuture) == .success {events += "s"}
        group.wait()
        reader.sync { events += DispatchQueue.getSpecific(key:key) ?? "?" }
        report=events+(DispatchQueue.getSpecific(key:key) ?? "?")
      }
    }
  }
}`})
  await click('Go')
  await see('DwsDM')
  await click('Loop')
  await see('Yielded')
})

test('UITextField edits use UIKit empty text, grapheme boundaries and UTF-16 delegate offsets',{timeout:90000},async t=>{
  const {run,ui,see,page}=await start(t)
  await run({'Input.swift':String.raw`import SwiftUI
import UIKit

struct Proposed:UIViewRepresentable {
  @Binding var last:String
  class Delegate:NSObject,UITextFieldDelegate {
    var source:Proposed
    init(_ source:Proposed){self.source=source}
    func textField(_ field:UITextField, shouldChangeCharactersIn range:NSRange, replacementString replacement:String)->Bool {
      var preview=field.text!
      preview.replaceSubrange(Range(range,in:preview)!,with:replacement)
      source.last="\(range.location)/\(range.length) \(preview)"
      return replacement != "#"
    }
    func textFieldDidEndEditing(_ field:UITextField){source.last="Final \(field.text!)"}
  }
  func makeCoordinator()->Delegate{Delegate(self)}
  func makeUIView(context:Context)->UITextField {
    let field=UITextField()
    field.text=nil
    field.delegate=context.coordinator
    field.placeholder="Propose"
    return field
  }
  func updateUIView(_ view:UITextField,context:Context){}
}
@main struct Entry:App {
  @State var last="Start"
  var body:some Scene{WindowGroup{
    VStack{
      Proposed(last:$last)
      Text(last)
      Text(NSPredicate(format:"SELF MATCHES %@", argumentArray:["[A-Z]+"]).evaluate(with:"OK") ? "Valid":"Invalid")
    }
  }}
}`})
  await see('Valid')
  const input=ui.getByRole('textbox',{name:'Propose'})
  await input.fill('面🍞包')
  await see('0/0 面🍞包')
  await input.fill('面团包')
  await see('1/2 面团包')
  await input.fill('面团#包')
  await see('2/0 面团#包')
  await page.waitForFunction(()=>document.activeElement?.value==='面团包')
  await input.blur()
  await see('Final 面团包')
})

test('Browser launch options deliver one local URL and preserve Swift arguments and formatted values',{timeout:90000},async t=>{
  const {run,page,see,ready,ui}=await start(t)
  const requests=[]
  page.on('request',r=>{if(r.url().startsWith('https://example.test'))requests.push(r.url())})
  await run({'Launch.swift':String.raw`import SwiftUI
import Foundation
import CryptoKit
@main struct Preview:App{
  @State var route="Lobby"
  var body:some Scene{
    WindowGroup{
      VStack{
        Text(ProcessInfo.processInfo.environment["EXAMPLE_DEMO_STATE"] ?? "App default")
        Text(CommandLine.arguments.contains("--sample") ? "Flag set" : "Flag missing")
        Text(ProcessInfo.processInfo.arguments.contains("--demo") ? "Demo on" : "Demo off")
        Text(route)
        Text(String(format:"%lld and %llu", Int(-5),UInt(97)))
        Text(String(format:"%02d / %lld / %@", 4, Int(123), "tail"))
        Text(HMAC<SHA256>.authenticationCode(for:Data("test".utf8),using:SymmetricKey(data:Data("fixture".utf8))).map{String(format:"%02x",$0)}.joined())
      }.onOpenURL{route="Custom "+$0.absoluteString}
       .onContinueUserActivity(NSUserActivityTypeBrowsingWeb){route="Web "+($0.webpageURL?.absoluteString ?? "unknown")}
    }
  }
}`})
  await see('Lobby')
  await see('Flag missing')
  await see('Demo off')
  await see('-5 and 97')
  await see('04 / 123 / tail')
  const {createHmac}=await import('node:crypto')
  await see(createHmac('sha256','fixture').update('test').digest('hex'))
  const settings=page.locator('#launchControls')
  const open=async()=>{
    await page.click('#display')
    if(!await settings.locator('input').first().isVisible())await settings.locator('summary').click()
  }
  const apply=async()=>{
    await settings.getByRole('button',{name:'Run with options'}).click()
    await ready()
  }
  await open()
  await settings.getByRole('textbox',{name:'EXAMPLE_DEMO_STATE'}).fill('Test environment')
  await settings.getByRole('checkbox',{name:'--sample'}).check()
  await settings.getByRole('checkbox',{name:'--demo'}).check()
  await settings.getByRole('textbox',{name:'Launch URL'}).fill('https://example.test/item/3')
  await apply()
  await see('Test environment')
  await see('Flag set')
  await see('Demo on')
  await see('Web https://example.test/item/3')
  await page.click('#restart')
  await ready()
  await see('Web https://example.test/item/3')
  assert.deepEqual(requests,[])
  await open()
  await settings.getByRole('button',{name:'Reset'}).click()
  await settings.getByRole('textbox',{name:'Launch URL'}).fill('demo://profile/4')
  await apply()
  await see('Custom demo://profile/4')
  await see('App default')
  await see('Flag missing')
  await see('Demo off')
  assert.equal(await ui.getByText('Test environment').count(),0)
})

test('A disappearing image leaves a shared read alive and the prompt hides key values',{timeout:90000},async t=>{
  const {page,ui,run,see}=await start(t)
  await run({'ContentView.swift':String.raw`import SwiftUI
import Foundation
struct ContentView: View {
  @State private var showFirst=true
  let address=URL(string:"https://image.example/test.png?api_key=sample-value&q=sun")
  var body: some View {
    VStack {
      if showFirst {
        AsyncImage(url:address) { phase in
          if phase.image != nil { Text("First loaded") } else { Text("First waiting") }
        }
      } else { Text("First removed") }
      AsyncImage(url:address) { phase in
        if let value=phase.image { value.resizable().frame(width:60,height:60) }
        else if phase.error != nil { Text("Second failed") }
        else { Text("Second waiting") }
      }
    }.onAppear {
      DispatchQueue.main.asyncAfter(deadline:.now()+0.85){ showFirst=false }
    }
  }
}`})
  const prompt=page.locator('dialog.preview-request')
  await prompt.waitFor()
  const first=await prompt.elementHandle()
  assert.equal(await prompt.locator('code').innerText(),'GET https://image.example/test.png?api_key=REDACTED&q=sun')
  await see('First removed')
  await see('Second waiting')
  assert.ok(await first.evaluate(el=>el.isConnected&&el.open))
  await prompt.locator('input').setInputFiles({
    name:'sample.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64'),
  })
  await ui.getByRole('img',{name:'Selected photo'}).waitFor()
  assert.equal(await prompt.count(),0)
})

test('Mutating DynamicProperty wrappers inside views and modifiers preserve nested State and read the live environment',{timeout:90000},async t=>{
  const {run,see,click,page}=await start(t)
  await run({'ContentView.swift':String.raw`import SwiftUI
@propertyWrapper struct Tracker: DynamicProperty {
  @State private var taps=0
  @Environment(\.colorScheme) private var scheme
  private var summary="pending"
  var wrappedValue:String { summary }
  var projectedValue:Binding<Int> { $taps }
  mutating func update(){ summary="\(scheme == .light ? "Day" : "Night") \(taps)" }
}
@propertyWrapper struct Nested: DynamicProperty {
  @Tracker private var count
  var wrappedValue:String { count }
  var projectedValue:Binding<Int> { $count }
}
struct Footer:ViewModifier {
  @Tracker private var state
  func body(content:Content)->some View {
    VStack { content; Text("Footer \(state)") }
  }
}
struct ContentView:View {
  @Nested private var counter
  @State private var rerender=0
  var body:some View {
    VStack {
      Text("View \(counter)")
      Text("Pass \(rerender)")
      Button("Tap"){ $counter.wrappedValue+=1 }
      Button("Refresh"){ rerender+=1 }
    }.modifier(Footer())
  }
}`})
  await see('View Day 0')
  await see('Footer Day 0')
  await click('Tap')
  await see('View Day 1')
  await click('Refresh')
  await see('Pass 1')
  await see('View Day 1')
  await page.click('#display')
  await page.selectOption('#theme','dark')
  await page.click('#closeDisplay')
  await see('View Night 1')
  await see('Footer Night 0')
})

test('A mesh tracks Float sliders, primitive buttons and a menu primary action',{timeout:90000},async t=>{
  const {run,see,ui,page}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
struct Link<Value> {let value:Value}
struct Twice:PrimitiveButtonStyle {
  func makeBody(configuration:BorderedButtonStyle.Configuration)->some View{
    Button {configuration.trigger();configuration.trigger()} label:{configuration.label}
  }
}
struct FrameStyle:MenuStyle {
  func makeBody(configuration:MenuStyle.Configuration)->some View{
    Menu(configuration).padding(4).border(.blue)
  }
}
@main struct Demo:App{
  @State var x:Float=0.5
  @State var taps=0
  var body:some Scene{
    WindowGroup{
      VStack{
        Text("Controls").accessibilityHeading(.h3)
        MeshGradient(width:3,height:2,points:[
          .init(0,0),.init(x,0),.init(1,0),.init(0,1),.init(x,1),.init(1,1)
        ],colors:[.black,.white,.black,.black,.white,.black]).frame(width:200,height:96)
        Slider(value:$x,in:0.25...0.75,step:0.25){Text("Control point")}
        Text("Total \(Link(value:taps).value)")
        Button("Count"){taps+=1}.buttonStyle(Twice())
        Menu{Button("Reset"){taps=0}} label:{Text("Add")} primaryAction:{taps+=5}
          .menuStyle(FrameStyle())
        DisclosureGroup{Text("Inside")} label:{Label("Details",systemImage:"star")}
      }
    }
  }
}`})
  await ui.getByRole('heading',{name:'Controls',level:3}).waitFor()
  const canvas=ui.locator('[data-effect="meshGradient"] canvas')
  await canvas.waitFor()
  const sample=(min,max)=>page.waitForFunction(([min,max])=>{
    const c=document.querySelector('#screen [data-effect=meshGradient] canvas')
    if(!c)return false
    const [red,,,alpha]=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data
    return alpha>250&&red>=min&&red<=max
  },[min,max],{timeout:4000})
  await sample(250,255)
  await ui.getByRole('slider').press('End')
  await sample(100,225)
  await ui.getByText('Count',{exact:true}).click()
  await see('Total 2')
  await ui.getByText('Add',{exact:true}).click()
  await see('Total 7')
  await ui.getByText('Add',{exact:true}).click({button:'right'})
  await ui.getByText('Reset',{exact:true}).click()
  await see('Total 0')
  await ui.getByText('Details',{exact:true}).click()
  await see('Inside')
})

test('Async writers and transfer proxies retain UTF-8 content and require a download gesture',{timeout:90000},async t=>{
  const {run,see,ui,page}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
import StoreKit
import UniformTypeIdentifiers
import CoreTransferable
import Foundation
struct Sample:Transferable{
  let value:String
  static var transferRepresentation:some TransferRepresentation{
    ProxyRepresentation(exporting:\.value)
  }
}
final class Draft:WritableDocument{
  static let writableContentTypes:[UTType]=[.utf8PlainText]
  var text="Demo"
  func writer(configuration:sending WriteConfiguration)->sending FileWrapperDocumentWriter<String>{
    FileWrapperDocumentWriter(configuration){value,_ in FileWrapper(regularFileWithContents:Data(value.utf8))}
  }
  func snapshot(contentType:UTType)async throws->String{text}
}
struct StoreStyle:ProductViewStyle{
  func makeBody(configuration:Configuration)->some View{
    switch configuration.state{
    case .unavailable: Text("Offline storefront")
    default: ProductView(configuration)
    }
  }
}
@main struct Root:App {
  @State var open=false
  @State var draft=Draft()
  @State var status="Ready"
  var body:some Scene{WindowGroup{VStack{
    ProductView(id:"sample").productViewStyle(StoreStyle())
    ShareLink(item:Sample(value:"山海 🌤"),subject:Text("Share"),message:Text("Body"),preview:SharePreview("Sample")){Text("Export text")}
    Button("Export file"){draft.text="One\nDeux\n三";open=true}
      .fileExporter(isPresented:$open,document:draft,defaultFilename:"Sample"){result in
        if case let .success(url)=result{status="Saved "+url.lastPathComponent}
      }
    Text(status)
  }}}
}`})
  await see('Offline storefront')
  const downloads=[]
  page.on('download',file=>downloads.push(file))
  for(const [title,name,contents] of [['Export text','Text.txt','山海 🌤'],['Export file','Sample.txt','One\nDeux\n三']]){
    const count=downloads.length
    await ui.getByText(title,{exact:true}).click()
    const save=page.locator('dialog.preview-document').getByText('Save file')
    await save.waitFor()
    assert.equal(downloads.length,count)
    const [file]=await Promise.all([page.waitForEvent('download'),save.click()])
    assert.equal(file.suggestedFilename(),name)
    const {readFile}=await import('node:fs/promises')
    assert.equal(await readFile(await file.path(),'utf8'),contents)
  }
  await see('Saved Sample.txt')
})

test('A clipped canvas copy leaves its origin and siblings intact',{timeout:90000},async t=>{
  const {run,ui}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
@main struct Demo:App{
  var body:some Scene{WindowGroup{
    Canvas{ctx,size in
      let rect=CGRect(origin:.zero,size:size)
      var copy=ctx
      let half=size.applying(CGAffineTransform(scaleX:0.5,y:1))
      copy.clip(to:Path(CGRect(origin:.zero,size:half)))
      copy.fill(Path(rect),with:.color(.white))
      var smaller=copy
      smaller.translateBy(x:10,y:10)
      smaller.clip(to:Path(CGRect(x:0,y:0,width:20,height:20)))
      smaller.fill(Path(rect),with:.color(.black))
      copy.fill(Path(CGRect(x:0,y:60,width:100,height:30)),with:.color(.white))
      ctx.fill(Path(CGRect(x:60,y:20,width:35,height:65)),with:.color(.black))
      ctx.fill(Path(CGRect(x:70,y:70,width:30,height:30)),with:.conicGradient(Gradient(colors:[.red,.blue]),center:CGPoint(x:85,y:85),angle:.zero,options:.linearColor))
    }.frame(width:100,height:100)
  }}
}`})
  const c=ui.locator('[data-view=canvas] canvas')
  await c.waitFor()
  // The first drawing precedes the measured size, so its clip is too wide.
  for(let i=0;i<50&&await c.evaluate(c=>c.getContext('2d').getImageData(c.width*.56,c.height*.65,1,1).data[3]);i++)await c.page().waitForTimeout(20)
  const pixels=await c.evaluate(c=>[[5,5],[15,15],[35,15],[45,65],[56,65],[70,40],[80,82]].map(([x,y])=>
    [...c.getContext('2d').getImageData(c.width*x/100,c.height*y/100,1,1).data]))
  const white=[255,255,255,255],black=[0,0,0,255]
  assert.deepEqual(pixels.slice(0,6),[white,black,white,white,[0,0,0,0],black])
  assert.ok(pixels[6][0]>50&&pixels[6][2]>50&&pixels[6][3]===255)
})

test('A sampled surface has depth and writes keyboard and pointer camera changes back to Swift',{timeout:90000},async t=>{
  const {run,see,ui,page}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
import Charts
import Foundation
@main struct Demo:App{
  @State var pose:Chart3DPose = .default
  var body:some Scene{WindowGroup{
    VStack{
      Text("View \(Int(pose.azimuth.degrees.rounded()))")
      Chart3D{
        SurfacePlot(x:"Distance",y:"Height",z:"Depth"){x,z in sin(x)*cos(z)}
          .foregroundStyle(.heightBased(Gradient(colors:[.blue,.orange])))
      }
      .chart3DPose($pose)
      .frame(width:300,height:300)
      .chartXScale(domain:-4...4)
      .chartYScale(domain:-1.5...1.5)
      .chartZScale(domain:-4...4)
    }
  }}
}`})
  await see('View 35')
  const figure=ui.getByRole('figure',{name:/3D surface.*Height/})
  const stats=()=>figure.locator('canvas').evaluate(canvas=>{
    const p=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
    let red=0,blue=0,offset=0
    for(let i=0;i<p.length;i+=4){
      if(p[i+3]<200)continue
      if(p[i]-p[i+2]>40){red++;offset+=i}
      if(p[i+2]-p[i]>40)blue++
    }
    return [red,blue,offset]
  })
  const original=await stats()
  assert.ok(original[0]>500&&original[1]>500)
  await figure.press('ArrowRight')
  await see('View 40')
  assert.notDeepEqual(await stats(),original)
  const {x,y,width,height}=await figure.boundingBox()
  await page.mouse.move(x+width*.3,y+height*.4)
  await page.mouse.down()
  await page.mouse.move(x+width*.7,y+height*.6,{steps:5})
  await see('View 40')
  await page.mouse.up()
  await ui.getByText('View 40',{exact:true}).waitFor({state:'hidden'})
  await figure.press('Home')
  await see('View 35')
})

test('Search results with fresh IDs keep the selected destination and its state across nested pushes',{timeout:90000},async t=>{
  const {run,click,ui,see}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
import Foundation
@main struct Root:App {
  var body:some Scene { WindowGroup { Library() } }
}
struct Row: Identifiable { let id=UUID();let title:String }
struct Library:View {
  @State var query = ""
  var body:some View {
    NavigationStack {
      List {
        ForEach([Row(title:query.isEmpty ? "Browse" : "Result " + query)]) { row in
          NavigationLink(destination: Detail(name:row.title)) { Text(row.title) }
        }
      }.searchable(text:$query)
    }
  }
}
struct Detail:View {
  let name:String
  @State var count=0
  var body:some View {
    VStack {
      Button("Read \(count)"){count+=1}
      NavigationLink(destination:Text("Page \(name)")) {Text("Open")}
    }
  }
}`})
  await see('Browse')
  await ui.getByRole('textbox',{name:'Search'}).fill('Luna')
  await click('Result Luna')
  await click('Read 0')
  await click('Open')
  await see('Page Result Luna')
  await click('‹ Back')
  await click('Read 1')
  await see('Read 2')
  await click('‹ Back')
  await click('Clear search')
  await click('Browse')
  await see('Read 0')
})

test('Full-page layout receives available height and standardizes signed rectangles',{timeout:90000},async t=>{
  const {run,ui,see}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
struct Center: Layout {
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Void) -> CGSize {
    proposal.replacingUnspecifiedDimensions()
  }
  func placeSubviews(in bounds:CGRect,proposal:ProposedViewSize,subviews:Subviews,cache:inout Void) {
    for child in subviews {
      child.place(at:CGPoint(x:bounds.midX,y:bounds.midY),anchor:.center,proposal:.unspecified)
    }
  }
}
@main struct Root:App {
  var body:some Scene { WindowGroup {
    NavigationStack {
      Center {
        let r = CGRect(x:20,y:14,width:-10,height:-8)
        Text("\(Int(r.minX)),\(Int(r.midY)),\(Int(r.maxY)),\(Int(r.width)),\(Int(r.standardized.height))")
      }.padding()
    }
  }}
}`})
  await see('10,10,14,10,8')
  const root=ui.locator('[data-effect=layoutRoot]')
  assert.ok((await root.boundingBox()).height>450)
  assert.ok(await root.evaluate(e=>{
    const at=e.querySelector('[data-view=text]').getBoundingClientRect()
    const rect=e.getBoundingClientRect()
    return Math.abs(at.y+at.height/2-rect.y-rect.height/2)<2
  }))
})

test('UITextView keeps UTF-16 ranges through IME, delegate veto, queued input and undo',{timeout:90000},async t=>{
  const {run,page,ui,see}=await start(t)
  await run({'Writer.swift':String.raw`import SwiftUI
import Foundation
import UIKit
@main struct Probe:App{var body:some Scene{WindowGroup{Board()}}}
struct Board:View{
 @State var status="Ready"
 var body:some View{VStack{
   Writer(status:$status).frame(height:152)
   Text(status)
 }}
}
struct Writer:UIViewRepresentable{
 @Binding var status:String
 final class Handler:NSObject,UITextViewDelegate{
   let writer:Writer
   init(_ writer:Writer){self.writer=writer}
   func textView(_ view:UITextView,shouldChangeTextIn range:NSRange,replacementText text:String)->Bool{
     if text=="!"{writer.status="Blocked at \(range.location)";return false}
     return true
   }
   func textViewDidChange(_ view:UITextView){
     let value=view.text ?? ""
     let ns=value as NSString
     let range=ns.paragraphRange(for:view.selectedRange)
     var parts=[String]()
     ns.enumerateSubstrings(in:range,options:[.byParagraphs]){s,span,enclosing,stop in
       parts.append("\(span.location) \(s ?? "-")")
     }
     writer.status="Caret \(view.selectedRange.location) • "+parts.joined(separator:",")
   }
 }
 func makeCoordinator()->Handler{Handler(self)}
 func makeUIView(context:Context)->UITextView{
   let t=UITextView()
   t.delegate=context.coordinator
   t.accessibilityLabel="Body"
   t.allowsEditingTextAttributes=true
   return t
 }
 func updateUIView(_ t:UITextView,context:Context){}
}`})
  const editor=ui.getByRole('textbox',{name:'Body'})
  await editor.focus()
  await page.keyboard.insertText('🍐')
  await see('Caret 2 • 0 🍐')
  await editor.press('Enter')
  await page.keyboard.type('Tea!')
  await see('Blocked at 6')
  assert.equal(await editor.textContent(),'🍐\nTea')
  await editor.press('Backspace')
  await see('Caret 5 • 3 Te')
  await editor.press('Control+z')
  await see('Caret 6 • 3 Tea')
  await editor.press('Control+Shift+z')
  await see('Caret 5 • 3 Te')
  const client=await page.context().newCDPSession(page)
  await client.send('Input.imeSetComposition',{text:'cha',selectionStart:3,selectionEnd:3})
  await see('Caret 5 • 3 Te')
  await client.send('Input.insertText',{text:'茶'})
  await see('Caret 6 • 3 Te茶')
  await client.detach()
  await editor.fill('🧭')
  await see('Caret 2 • 0 🧭')
  await editor.press('Backspace')
  await page.waitForFunction(()=>document.querySelector('#screen [role=textbox]')?.textContent==='')
})

test('Custom Shape masks use the proposed frame, even-odd holes and precise hit regions',{timeout:90000},async t=>{
  const {run,page,click,ui}=await start(t)
  await run({'Mask.swift':String.raw`import SwiftUI
@main struct Probe:App{
  var body:some Scene {WindowGroup{MaskDemo()}}
}
struct Ring:Shape{
  func path(in rect:CGRect)->Path{
    var path=Path(rect)
    path.addEllipse(in:rect.insetBy(dx:rect.width/4,dy:rect.height/4))
    return path
  }
}
struct Slope:Shape{
  func path(in rect:CGRect)->Path{
    var p=Path()
    p.move(to:CGPoint(x:rect.minX,y:rect.minY))
    p.addLine(to:CGPoint(x:rect.maxX,y:rect.maxY))
    p.addLine(to:CGPoint(x:rect.minX,y:rect.maxY))
    p.closeSubpath()
    return p
  }
}
struct MaskDemo:View{
  @State var wide=false
  var body:some View{
    VStack{
      Color.red.frame(width:wide ? 246:124,height:90).clipShape(Ring(),style:FillStyle(eoFill:true))
      Color.blue.frame(width:220,height:94).mask(alignment:.trailing){
        Slope().aspectRatio(contentMode:.fit).frame(width:100)
      }
      Text("Daily Goal\n0%").font(.system(size:400)).minimumScaleFactor(0.01).frame(width:200,height:70)
      Button("Resize"){wide.toggle()}
    }
  }
}`})
  const clips=ui.locator('[data-view=clipShape][style*="path("]')
  const check=async width=>{
    await page.waitForFunction(w=>{
      const matches=[...document.querySelectorAll('#screen [data-view=clipShape]')].filter(e=>e.style.clipPath.startsWith('path('))
      const [ring,slope]=matches
      return ring?.offsetWidth===w&&ring.style.clipPath.includes('evenodd')&&ring.style.clipPath.includes('h '+w)
        &&slope?.style.clipPath.includes('M 120 0')
    },width)
    const inside=await clips.evaluateAll(clips=>clips.map((el,i)=>{
      const box=el.getBoundingClientRect()
      const test=(x,y)=>document.elementsFromPoint(box.x+x*box.width,box.y+y*box.height).some(node=>el.contains(node))
      return i?[test(.65,.75),test(.1,.5),test(.9,.12)]:[test(.08,.3),test(.5,.5)]
    }))
    assert.deepEqual(inside,[[true,false],[true,false,false]])
  }
  await check(124)
  await click('Resize')
  await check(246)
  const title=ui.getByText(/Daily Goal/)
  assert.ok(await title.evaluate(node=>node.offsetHeight<=71&&node.offsetWidth<=201&&node.offsetHeight>35))
})

test('Nested GeometryReaders get the iOS proposal before flexible spacers expand',{timeout:90000},async t=>{
  const {run,see}=await start(t)
  await run({'Layout.swift':String.raw`import SwiftUI
@main struct Trial:App{
 var body:some Scene{WindowGroup{Board()}}
}
struct Meter:View{
 var body:some View{
  GeometryReader{g in
   ZStack{
    Color.cyan
    Circle().stroke(Color.blue,lineWidth:5).frame(width:g.size.width*0.9)
   }.overlay(Text("\(Int(g.size.width)) × \(Int(g.size.height))").font(.caption2).fixedSize())
  }
 }
}
struct Board:View{
 var body:some View{
  VStack(spacing:24){
   HStack{Spacer(minLength:0);VStack{Spacer(minLength:0);Meter();Spacer(minLength:0)};Spacer(minLength:0)}
    .padding().frame(width:70,height:70).background(Color.orange.opacity(0.3))
   HStack{Spacer(minLength:0);VStack{Spacer(minLength:0);Meter();Spacer(minLength:0)};Spacer(minLength:0)}
    .frame(width:240,height:140).background(Color.orange.opacity(0.3))
   HStack{Spacer();Meter();Spacer()}
    .frame(width:240,height:80).background(Color.orange.opacity(0.3))
  }
 }
}`})
  // Proposals recorded from this view in Apple's iOS Simulator.
  for(const size of ['38 × 38','240 × 140','224 × 80'])await see(size)
})

test('DocumentGroup edits independent copies, reopens after restart and only exports on confirmation',{timeout:90000},async t=>{
  const {run,page,ui,click,see,ready}=await start(t)
  const file=String.raw`import SwiftUI
import UniformTypeIdentifiers

struct Entry:FileDocument {
  static let readableContentTypes:[UTType]=[.json]
  struct Item:Codable,Identifiable {let id:Int;var text:String}
  var items:[Item]
  var name:String
  init(){items=[.init(id:2,text:"Tea"),.init(id:1,text:"Coffee")];name="New"}
  init(configuration:ReadConfiguration)throws{
    name=configuration.file.filename ?? "Missing"
    items=try JSONDecoder().decode([Item].self,from:configuration.file.regularFileContents ?? Data())
  }
  func fileWrapper(configuration:WriteConfiguration)throws->FileWrapper{
    FileWrapper(regularFileWithContents:try JSONEncoder().encode(items))
  }
}
`
  await run({'App.swift':file+String.raw`
@main struct Editor:App{
  var body:some Scene{
    DocumentGroup(newDocument:Entry()){file in
      VStack{
        Text(file.document.name)
        Text(file.isEditable ? "Editing" : "Reading")
        ForEach(file.$document.items.sorted{$0.id < $1.id}){ $item in
          TextField("Item \(item.id)",text:$item.text)
        }
      }
    }
    DocumentGroupLaunchScene{NewDocumentButton("New list")} background:{Color.blue.opacity(0.1)}
  }
}`})
  await see('New list')
  await click('New list')
  await see('Editing')
  const one=ui.getByRole('textbox',{name:'Item 1'}),two=ui.getByRole('textbox',{name:'Item 2'})
  assert.equal(await one.inputValue(),'Coffee')
  await one.fill('山海🍵')
  await click('Documents')
  await see('Untitled.json')
  await page.click('#restart')
  await ready()
  await click('Untitled.json')
  assert.equal(await one.inputValue(),'山海🍵')
  assert.equal(await two.inputValue(),'Tea')
  const downloads=[]
  page.on('download',item=>downloads.push(item))
  await click('Export')
  const save=page.locator('dialog.preview-document').getByText('Save file')
  await save.waitFor()
  assert.equal(downloads.length,0)
  const [download]=await Promise.all([page.waitForEvent('download'),save.click()])
  assert.equal(download.suggestedFilename(),'Untitled.json')
  const {readFile}=await import('node:fs/promises')
  const contents=await readFile(await download.path())
  assert.deepEqual(JSON.parse(contents),[{id:2,text:'Tea'},{id:1,text:'山海🍵'}])
  const select=async(name,buffer)=>{
    await click('Open…')
    await page.getByRole('dialog',{name:'Import into preview'}).locator('input')
      .setInputFiles({name,mimeType:'application/json',buffer})
  }
  await click('Documents')
  await click('Open…')
  await page.getByRole('dialog',{name:'Import into preview'}).getByText('Cancel').click()
  await select('Bad.json',Buffer.from('!'))
  await ui.getByText(/Cannot open document/).waitFor()
  await select('Untitled.json',contents)
  await see('Editing')
  assert.equal(await ui.getByText('Untitled 2.json',{exact:true}).count(),2)
  await two.fill('Second')
  // Wait for the document scene's debounced save. Restart without closing.
  await page.waitForTimeout(650)
  await page.click('#restart')
  await ready()
  await click('Untitled 2.json')
  assert.equal(await two.inputValue(),'Second')
  await click('Documents')
  await click('Untitled.json')
  assert.equal(await two.inputValue(),'Tea')
  await click('Documents')
  assert.equal(await ui.getByText('Bad.json').count(),0)
  await run({'App.swift':file+String.raw`
@main struct Viewer:App{
  @State private var attempted=false
  var body:some Scene{
    DocumentGroup(viewing:Entry.self){file in
      Text(file.isEditable ? "Editing" : "Reading")
      Text(file.document.name)
      Text(file.document.items.first?.text ?? "Empty")
      if attempted{Text("Attempted")}
      Button("Try change"){file.document.items[0].text="Changed";attempted=true}
    }
  }
}`})
  assert.equal(await ui.getByText('New Document').count(),0)
  await select('Read.json',contents)
  await see('Reading')
  await see('Tea')
  await click('Try change')
  await see('Attempted')
  await see('Tea')
  assert.equal(await ui.getByText('Export').count(),0)
  await click('Documents')
  await see('Open…')
  assert.equal(await ui.getByText('Read.json').count(),0)
})

test('A Release document decoder expands raw DEFLATE and respects the destination capacity',{timeout:90000},async t=>{
  const {run,see}=await start(t)
  const {deflateRawSync}=await import('node:zlib')
  const text='Hello 文档 🌅 '+('abcd'.repeat(60))
  const compressed=deflateRawSync(Buffer.from(text))
  const source=String.raw`import SwiftUI
#if DEBUG
import QuickLook
#error("Debug tools require QuickLook")
#else
import Compression
func unpack(_ data:[UInt8],_ capacity:Int)->String{
  var output=[UInt8](repeating:0,count:capacity)
  let count=output.withUnsafeMutableBufferPointer{dst in
    data.withUnsafeBufferPointer{src in
      compression_decode_buffer(dst.baseAddress!,capacity,src.baseAddress!,src.count,nil,COMPRESSION_ZLIB)
    }
  }
  return count==0 ? "Invalid" : String(decoding:output.prefix(count),as:UTF8.self)
}
#endif
@main struct Archive:App{
  var body:some Scene{WindowGroup{
    let data:[UInt8]=[PAYLOAD]
    VStack{
      Text(String(unpack(data,4096).prefix(10)))
      Text("Short: "+unpack(data,5))
      Text("Size: \(unpack(data,4096).utf8.count)")
      Text(unpack([7,1,2],30))
    }
  }}
}`
  await run({'Archive.swift':source.replace('PAYLOAD',[...compressed].join(','))})
  await see('Hello 文档 🌅')
  await see('Short: Hello')
  await see('Size: '+Buffer.byteLength(text))
  await see('Invalid')
})

test('Word ranges use UTF-16 offsets, enclosing punctuation and early termination',{timeout:90000},async t=>{
  const {run,see,ui}=await start(t)
  await run({'Words.swift':String.raw`import SwiftUI
func report()->String{
  let text="  This is test.  Pinyin: 🌅 "
  var values:[String]=[]
  text.enumerateSubstrings(in:text.startIndex...,options:[.byWords,.substringNotRequired]) { word,r,full,stop in
    let a=NSRange(r,in:text),b=NSRange(full,in:text)
    values.append("\(word == nil ? a.location : -1)/\(b.location)+\(b.length)")
    if values.count==3 { stop=true }
  }
  let cocoa=text as NSString
  cocoa.enumerateSubstrings(in:NSRange(location:4,length:8),options:[.byWords,.reverse]){ value,_,_,_ in
    values.append(value ?? "-")
  }
  return values.joined(separator:" ")
}
@main struct Words:App{
  var body:some Scene{WindowGroup{
    VStack{
      Text(report())
      Grid{
        GridRow{Text("Quantity").gridColumnAlignment(.trailing);Text("Unit")}
        GridRow{Text("42");Text("USD")}
      }
    }
  }}
}`})
  await see('2/0+7 7/7+3 10/10+7 te is is')
  const positions=await ui.locator('[data-effect="matrixRow"]').evaluateAll(rows=>rows.map(r=>{
    const column=r.firstElementChild
    return [getComputedStyle(column).justifySelf,column.getBoundingClientRect().right]
  }))
  assert.equal(positions.length,2)
  assert(positions.every(([align,x])=>align==='end'&&Math.abs(x-positions[0][1])<1))
})

test('UIKit find, replacement and modified return share text storage and undo',{timeout:90000},async t=>{
  const {run,ui,page,click,see}=await start(t)
  await run({'Search.swift':String.raw`import SwiftUI
import UIKit
@main struct Find:App{var body:some Scene{WindowGroup{Dashboard()}}}
struct Dashboard:View{
  @State var state="Ready"
  var body:some View{VStack{Editor(status:$state).frame(height:220);Text(state)}}
}
final class Input:UITextView,NSTextStorageDelegate{
  var report:((String)->Void)?
  override var keyCommands:[UIKeyCommand]?{
    [UIKeyCommand(input:"\r",modifierFlags:.shift,action:#selector(newLine(_:)))]
  }
  @objc func newLine(_ sender:Any?){insertText("↵")}
  func textStorage(_ textStorage:NSTextStorage,didProcessEditing mask:NSTextStorage.EditActions,
                   range:NSRange,changeInLength delta:Int){
    if mask.contains(.editedCharacters){report?("\(range.location)/\(range.length)/\(delta)")}
  }
}
struct Editor:UIViewRepresentable{
  @Binding var status:String
  func makeUIView(context:Context)->Input{
    let field=Input()
    field.text="🌅 First first"
    field.isFindInteractionEnabled=true
    field.report={status=$0}
    field.textStorage.delegate=field
    return field
  }
  func updateUIView(_ view:Input,context:Context){}
}`})
  const text=ui.locator('[role="textbox"][aria-multiline]')
  await text.focus()
  await text.press('Control+f')
  await ui.getByRole('textbox',{name:'Find',exact:true}).fill('first')
  await see('Found')
  await click('Next')
  await ui.getByRole('textbox',{name:'Replace with'}).fill('章')
  await click('Replace')
  await see('9/1/-4')
  await click('Done')
  await page.waitForFunction(()=>document.querySelector('#screen [aria-multiline]')?.textContent==='🌅 First 章')
  await text.press('Control+z')
  await see('9/5/4')
  await text.press('End')
  await text.press('Shift+Enter')
  await page.waitForFunction(()=>document.querySelector('#screen [aria-multiline]')?.textContent.endsWith('↵'))
})

test('URLSession delegates approve bytes before delivery and receive one completion on cancellation',{timeout:90000},async t=>{
  const {run,page,click,see}=await start(t)
  await run({'Requests.swift':String.raw`import SwiftUI
import Foundation
final class Receiver:NSObject,URLSessionDataDelegate{
  let output:Binding<String>
  let allow:Bool
  var log=[String]()
  init(_ output:Binding<String>,_ allow:Bool){self.output=output;self.allow=allow}
  func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive response:URLResponse,
                  completionHandler:@escaping(URLSession.ResponseDisposition)->Void){
    log.append("Headers")
    DispatchQueue.main.async{completionHandler(self.allow ? .allow:.cancel)}
  }
  func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive data:Data){
    log.append(String(decoding:data,as:UTF8.self))
  }
  func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?){
    log.append(error==nil ? "Complete":"Cancelled")
  }
  func urlSession(_ session:URLSession,didBecomeInvalidWithError error:Error?){
    output.wrappedValue=log.joined(separator:" ")
  }
}
@main struct Download:App{
  @State var result="Ready"
  func start(_ allow:Bool){
    let receiver=Receiver($result,allow)
    let session=URLSession(configuration:.ephemeral,delegate:receiver,delegateQueue:nil)
    session.dataTask(with:URL(string:allow ? "https://fixture.test/data":"https://fixture.test/deny")!).resume()
    session.finishTasksAndInvalidate()
  }
  var body:some Scene{WindowGroup{VStack{
    Button("Read"){start(true)}
    Button("Decline"){start(false)}
    Text(result)
  }}}
}`})
  for(const [name,status] of [['Read','Headers Sample Complete'],['Decline','Headers Cancelled']]){
    await click(name)
    await page.locator('dialog.preview-request input').setInputFiles({name:'demo.txt',mimeType:'text/plain',buffer:Buffer.from('Sample')})
    await see(status)
  }
})

test('WebKit local scheme handlers reload inert structured articles without fetching embedded assets',{timeout:90000},async t=>{
  const {run,page,ui,click}=await start(t)
  const requests=[]
  page.on('request',request=>{if(request.url().includes('never.example'))requests.push(request.url())})
  await run({'Article.swift':String.raw`import SwiftUI
import WebKit
@main struct Reader:App{
 @State var title="Chapter 1"
 var body:some Scene{WindowGroup{VStack{
  Button("Next chapter"){title="Chapter 2"}
  Article(title:title).frame(height:320)
 }}}
}
struct Article:UIViewRepresentable{
 let title:String
 final class Local:NSObject,WKURLSchemeHandler{
  var title=""
  func webView(_ view:WKWebView,start task:WKURLSchemeTask){
    let source="""
      <html><head><style>body{display:none}</style></head><body>
      <h1 onclick="alert(1)">\(title)</h1><p>Intro &amp; more</p>
      <ol><li>Alpha</li><li>Beta</li></ol><pre><code>if a &lt; b</code></pre>
      <table><tr><th>Count</th><td>2</td></tr></table>
      <img src="https://never.example/pixel">
      <iframe src="https://never.example/page">Frame</iframe>
      <script src="https://never.example/js">Invisible</script>
      </body></html>
      """
    task.didReceive(HTTPURLResponse(url:task.request.url!,statusCode:200,httpVersion:nil,headerFields:nil)!)
    task.didReceive(Data(source.utf8))
    task.didFinish()
  }
  func webView(_ view:WKWebView,stop task:WKURLSchemeTask){}
 }
 func makeCoordinator()->Local{Local()}
 func makeUIView(context:Context)->WKWebView{
  let config=WKWebViewConfiguration()
  config.setURLSchemeHandler(context.coordinator,forURLScheme:"local")
  return WKWebView(frame:.zero,configuration:config)
 }
 func updateUIView(_ view:WKWebView,context:Context){
  if context.coordinator.title==title{return}
  context.coordinator.title=title
  if view.url==nil{view.load(URLRequest(url:URL(string:"local://app/index.html")!))}
  else{view.reload()}
 }
}`})
  const article=ui.getByRole('article')
  await article.getByRole('heading',{name:'Chapter 1'}).waitFor()
  assert.equal(await article.getByRole('listitem').count(),2)
  assert.equal(await article.getByRole('cell').innerText(),'2')
  assert.equal(await article.locator('code').innerText(),'if a < b')
  assert.equal(await article.locator('img,script,iframe,style,[onclick],[src]').count(),0)
  assert.doesNotMatch(await article.textContent(),/Invisible|Frame|display:none/)
  await click('Next chapter')
  await article.getByRole('heading',{name:'Chapter 2'}).waitFor()
  assert.deepEqual(requests,[])
})

test('Network path monitors follow the shared virtual connection and stop delivering after cancellation',{timeout:90000},async t=>{
  const {run,see,click,page,ui}=await start(t)
  await run({'App.swift':String.raw`import SwiftUI
import Network
final class LinkModel:ObservableObject {
  let wifi=NWPathMonitor(requiredInterfaceType:.wifi)
  let cellular=NWPathMonitor(prohibitedInterfaceTypes:[.wifi])
  @Published var label="starting"
  @Published var mobile="waiting"
  init(){
    wifi.pathUpdateHandler={ [weak self] path in
      self?.label=path.status == .satisfied && path.usesInterfaceType(.wifi) && !path.isExpensive && !path.isConstrained && path.supportsDNS ? "Wireless" : "Disconnected"
    }
    cellular.pathUpdateHandler={ [weak self] path in self?.mobile=path.status == .unsatisfied ? "No mobile" : "Mobile" }
    wifi.start(queue:DispatchQueue(label:"WiFi"))
    cellular.start(queue:.main)
  }
}
struct ContentView:View {
  @StateObject private var state=LinkModel()
  @State var stopped=false
  var body: some View {
    VStack {
      Text(state.label)
      Text(state.mobile)
      Button(stopped ? "Stopped" : "Stop"){state.wifi.cancel();stopped=true}
      Text(state.cellular.currentPath.usesInterfaceType(.wifi) ? "Unexpected" : "No other path")
    }
  }
}`})
  await see('Wireless')
  await see('No mobile')
  await see('No other path')
  const disconnect=async flag=>{
    await page.click('#display')
    await page.locator('#disconnected').setChecked(flag)
    await page.click('#closeDisplay')
  }
  await disconnect(true)
  await see('Disconnected')
  await disconnect(false)
  await see('Wireless')
  await click('Stop')
  await see('Stopped')
  await disconnect(true)
  await page.waitForTimeout(180)
  assert.equal(await ui.getByText('Disconnected',{exact:true}).count(),0)
  await see('Wireless')
})

test('Incremental file verification preserves copied state across autorelease scopes and multiple frameworks',{timeout:90000},async t=>{
  const {createHash}=await import('node:crypto')
  const {run,see}=await start(t)
  await run({'DigestView.swift':String.raw`import SwiftUI
import Foundation
import CryptoKit
import Security
import ImageIO
func hex<C:Collection>(_ bytes:C)->String where C.Element==UInt8 {
  bytes.map{String(format:"%02x",$0)}.joined()
}
func check()->[String] {
  let attrs:CFDictionary=[:]
  var first=SHA256()
  for _ in 0..<8 {
    autoreleasepool { first.update(data:Data(repeating:97,count:8192)) }
  }
  var second=first
  let original=hex(first.finalize())
  second.update(data:Data("你好".utf8))
  first.update(data:Data("!".utf8))
  return [original,hex(first.finalize()),hex(second.finalize()),hex(Insecure.SHA1.hash(data:Data("archive".utf8))),"options \(attrs.count)"]
}
struct ContentView:View {
  let labels=check()
  var body:some View {
    VStack {ForEach(labels,id:\.self){label in Text(label)}}
  }
}`})
  for(const end of ['','!','你好'])await see(createHash('sha256').update('a'.repeat(65536)+end).digest('hex'))
  await see(createHash('sha1').update('archive').digest('hex'))
  await see('options 0')
})

test('Vision reads a retail barcode from local UIImage bytes and filters the requested formats',{timeout:90000},async t=>{
  const {run,page,see,click}=await start(t)
  const png=await page.evaluate(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=96
    canvas.height=360
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white'
    ctx.fillRect(0,0,96,360)
    ctx.fillStyle='black'
    // Synthetic EAN-8, rotated ninety degrees. The check digit is 4.
    const L=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011']
    const modules='101'+[9,6,3,8].map(n=>L[n]).join('')+'01010'+
      [5,0,7,4].map(n=>L[n].replace(/./g,s=>s==='0'?'1':'0')).join('')+'101'
    ;[...modules].forEach((s,i)=>{if(s==='1')ctx.fillRect(10,44+i*4,76,4)})
    return canvas.toDataURL().split(',')[1]
  })
  await run({'App.swift':String.raw`import SwiftUI
import Vision
import Foundation
struct ContentView:View {
  @State var value="Ready"
  var body:some View{
    VStack{
      Text(value)
      Button("Decode"){
        guard let data=Data(base64Encoded:"`+png+String.raw`"),let image=UIImage(data:data,scale:2)?.cgImage else{value="Image error";return}
        do{
          let a=VNDetectBarcodesRequest()
          a.symbologies=[.ean8]
          let b=VNDetectBarcodesRequest()
          b.symbologies=[.ean13,.upce]
          try VNImageRequestHandler(cgImage:image).perform([a,b])
          let result=a.results?.first
          value=(result?.payloadStringValue ?? "Nothing")+" \(b.results?.count ?? -1) \(image.height)"
        }catch{value=error.localizedDescription}
      }
    }
  }
}`})
  await click('Decode')
  await see('96385074 0 360')
})

test('App URLProtocol handlers return local chunks, respect policy and cancel without network access',{timeout:90000},async t=>{
  const {run,page,see,click}=await start(t)
  await run({'Transport.swift':String.raw`import SwiftUI
import Foundation
import os
final class RecordingProtocol:URLProtocol,@unchecked Sendable {
  static let ended=OSAllocatedUnfairLock(initialState:false)
  override class func canInit(with request:URLRequest)->Bool {request.url?.host=="local.invalid"}
  override class func canonicalRequest(for request:URLRequest)->URLRequest {request}
  override func startLoading(){
    let url=request.url!
    if url.path=="/timeout"{return}
    if url.path=="/fail"{client?.urlProtocol(self,didFailWithError:URLError(.cannotLoadFromNetwork));return}
    client?.urlProtocol(self,didReceive:HTTPURLResponse(url:url,statusCode:201,httpVersion:nil,headerFields:nil)!,cacheStoragePolicy:.notAllowed)
    for word in ["Part ","two"]{client?.urlProtocol(self,didLoad:Data(word.utf8))}
    client?.urlProtocolDidFinishLoading(self)
    client?.urlProtocol(self,didFailWithError:URLError(.badURL))
  }
  override func stopLoading(){Self.ended.withLock{$0=true}}
}
struct ContentView:View {
  @State var value="Ready"
  var body:some View{
    VStack{
      Text(value)
      Button("Play recording"){
        Task {
          let config=URLSessionConfiguration.ephemeral
          config.protocolClasses=[RecordingProtocol.self]
          config.timeoutIntervalForRequest=0.15
          let session=URLSession(configuration:config)
          let url=URL(string:"https://local.invalid/recording")!
          var request=URLRequest(url:url)
          request.httpMethod="POST"
          do {
            let (bytes,response)=try await session.data(for:request)
            if config.urlCache?.cachedResponse(for:request) != nil {value="Cached";return}
            value=String(decoding:bytes,as:UTF8.self)+" \((response as! HTTPURLResponse).statusCode)"
          }catch{value="Unable to load";return}
          do{_=try await session.data(from:URL(string:"https://local.invalid/fail")!)}
          catch{value+=" failed"}
          do{_=try await session.data(from:URL(string:"https://local.invalid/timeout")!)}
          catch{if RecordingProtocol.ended.withLock({$0}) {value+=" stopped"}}
        }
      }
    }
  }
}`})
  await click('Play recording')
  await see('Part two 201 failed stopped')
  assert.equal(await page.locator('dialog[open]').count(),0)
})

test('UIKit bitmap contexts draw and crop actual bitmap pixels and report missing capture hardware',{timeout:90000},async t=>{
  const {run,ui,see,click}=await start(t)
  await run({'Imaging.swift':String.raw`import SwiftUI
import UIKit
import AVFoundation
import AuthenticationServices
struct ContentView:View{
  @Environment(\.webAuthenticationSession) private var auth
  @State var photo:UIImage?
  @State var summary="Waiting"
  var body:some View{
    VStack{
      Button("Render crop"){
        let size=CGSize(width:80,height:40)
        let original=UIGraphicsImageRenderer(size:size).image{ctx in
          UIColor(red:1,green:0,blue:0,alpha:1).setFill()
          ctx.fill(CGRect(origin:.zero,size:size))
          UIColor(red:0,green:0,blue:1,alpha:1).setFill()
          ctx.fill(CGRect(x:40,y:0,width:40,height:40))
        }
        guard let image=original.cgImage else{summary="Failed";return}
        let full=CGRect(x:0,y:0,width:image.width,height:image.height)
        let crop=CGRect(x:39.5,y:1.5,width:50,height:19.1).integral.intersection(full)
        guard let clipped=image.cropping(to:crop) else{summary="Empty";return}
        photo=UIImage(cgImage:clipped,scale:1,orientation:.up)
        let rect=AVMakeRect(aspectRatio:size,insideRect:CGRect(x:0,y:0,width:50,height:50))
        let available=AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:.back) != nil
        summary="\(clipped.width) by \(clipped.height) · \(Int(rect.height)) · \(available)"
      }
      Text(summary)
      if let photo {Image(uiImage:photo).resizable().frame(width:164,height:80)}
    }
  }
}`})
  await click('Render crop')
  await see('41 by 20 · 25 · false')
  const image=ui.locator('[data-view=photo] canvas').first()
  await image.waitFor()
  const channels=await image.evaluate(canvas=>{
    const ctx=canvas.getContext('2d')
    return [0,1,39].map(x=>[...ctx.getImageData(x,10,1,1).data])
  })
  assert.deepEqual(channels,[[255,0,0,255],[0,0,255,255],[0,0,255,255]])
})

test('Subview enumeration preserves ordering and visibility follows the scroll viewport',{timeout:90000},async t=>{
  const {run,ui,see}=await start(t)
  await run({'Screen.swift':String.raw`import SwiftUI
struct Numbered<C:View>:View{
  @ViewBuilder let content:C
  var body:some View{
    Group(subviews:content){ items in
      ForEach(items.indices,id:\.self){ index in
        HStack {Text("\(index+1)");items[index]}
      }
    }
  }
}
struct ContentView:View{
  @State var visible=false
  var body:some View{
    VStack{
      Text(visible ? "Visible" : "Outside")
      Numbered{ Text("Alpha");Text("Beta") }
      ScrollView{
        VStack(spacing:0){
          Color.blue.frame(height:450)
          Text("Marker").frame(height:80).onScrollVisibilityChange(threshold:0.5){visible=$0}
        }
      }.frame(height:180)
    }
  }
}`})
  await see('Alpha')
  await see('Beta')
  await see('Outside')
  const target=ui.locator('[data-view=scroll]').first()
  await target.evaluate(el=>{el.scrollTop=el.scrollHeight})
  await see('Visible')
  await target.evaluate(el=>{el.scrollTop=0})
  await see('Outside')
})

test('A late initial value in a focused empty field remains replaceable', {timeout:90000}, async t=>{
  const {run,ui,page,see}=await start(t)
  await run({'Entry.swift':`import SwiftUI
struct Entry: View {
  @State private var text = ""
  var body: some View {
    VStack {
      TextField("Resistance", text:$text)
      Button("Load value") { text = "47.0" }
      Text("Now " + text)
    }
  }
}
#Preview { Entry() }`})
  const entry=ui.getByRole('textbox',{name:'Resistance'})
  await entry.evaluate(input=>{input.focus();input.select()})
  await ui.getByRole('button',{name:'Load value'}).evaluate(button=>button.click())
  await see('Now 47.0')
  assert.deepEqual(await entry.evaluate(input=>[input.selectionStart,input.selectionEnd]),[0,4])
  await page.keyboard.insertText('2.2')
  await see('Now 2.2')
  assert.equal(await entry.inputValue(),'2.2')
})

test('Local speech preserves consent across pause, resume and stop', {timeout:90000}, async t=>{
  const {run,click,page}=await start(t)
  const {mockSpeech}=await import('./speech.js')
  await page.evaluate(mockSpeech)
  await run({'Voice.swift':`import SwiftUI
import AVFoundation
struct Reading: View {
  @State var speaker = AVSpeechSynthesizer()
  var body: some View {
    VStack {
      Button("Offer speech"){ speaker.speak(AVSpeechUtterance(string:"Local example")) }
      Button("Pause voice"){ _ = speaker.pauseSpeaking(at:.immediate) }
      Button("Resume voice"){ _ = speaker.continueSpeaking() }
      Button("Stop voice"){ _ = speaker.stopSpeaking(at:.immediate) }
    }
  }
}
#Preview { Reading() }`})
  await click('Offer speech')
  const panel=page.locator('.preview-speech')
  await panel.waitFor()
  assert.equal(await page.evaluate(()=>speechSynthesis.played.length),0)
  await panel.getByRole('button',{name:'Play'}).click()
  await page.waitForFunction(()=>speechSynthesis.played.length===1)
  await click('Pause voice')
  await page.waitForFunction(()=>speechSynthesis.paused)
  await click('Resume voice')
  await page.waitForFunction(()=>!speechSynthesis.paused)
  assert.equal(await page.evaluate(()=>speechSynthesis.played.length),1)
  await click('Stop voice')
  await panel.waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>speechSynthesis.line),null)
})

test('Word and sentence ranges preserve UTF-16 offsets and notification removal is synchronous', {timeout:90000},async t=>{
  const {run,see,click}=await start(t)
  await run({'Words.swift':String.raw`import SwiftUI
import CoreFoundation
struct Words: View {
  @State var message = "Ready"
  static var hits=0
  func check(){
    let s="🌙Hello 世界!"
    let token=CFStringTokenizerCreate(nil, s as CFString, CFRangeMake(2,9),
      kCFStringTokenizerUnitWordBoundary, Locale(identifier:"en_US") as CFLocale)!
    var ranges=[Int]()
    while !CFStringTokenizerAdvanceToNextToken(token).isEmpty {
      let span=CFStringTokenizerGetCurrentTokenRange(token)
      ranges.append(span.location)
    }
    let center=CFNotificationCenterGetDarwinNotifyCenter()
    let name=CFNotificationName("unit" as CFString)
    CFNotificationCenterAddObserver(center,nil,{_,_,_,_,_ in Self.hits+=1},"unit",nil,.deliverImmediately)
    CFNotificationCenterPostNotification(center,name,nil,nil,true)
    CFNotificationCenterRemoveEveryObserver(center,nil)
    CFNotificationCenterPostNotification(center,name,nil,nil,true)
    message="Offsets \(ranges) · calls \(Self.hits)"
  }
  var body:some View { VStack{ Text(message); Button("Check", action:check) } }
}
#Preview { Words() }`})
  await click('Check')
  await see('Offsets [2, 7, 8, 10] · calls 1')
})

test('A delegate, suite preferences, Combine throttles and self-sizing fields survive browser restarts',{timeout:90000},async t=>{
  const {page,ui,see,click,ready,run}=await start(t)
  await run({'Demo.swift':String.raw`import SwiftUI
import Combine
import UIKit

private let suite=UserDefaults(suiteName:"group.alpha")!
private let other=UserDefaults(suiteName:"group.alpha2")!
final class Delegate:NSObject,UIApplicationDelegate {
  func application(_ app:UIApplication,didFinishLaunchingWithOptions options:[UIApplication.LaunchOptionsKey:Any]?)->Bool {
    suite.set(suite.integer(forKey:"runs")+1,forKey:"runs")
    other.set(34,forKey:"runs")
    UserDefaults.standard.set(59,forKey:"runs")
    return true
  }
}
@main struct Demo:App {
  @UIApplicationDelegateAdaptor(Delegate.self) var delegate
  var body:some Scene { WindowGroup { Home() } }
}
struct Home:View {
  @State private var value=""
  @State private var source=PassthroughSubject<Int,Never>()
  @State private var first=""
  @State private var last=""
  @State private var stopped=""
  @State private var token:AnyCancellable?
  var formatted:String {
    let f=DateComponentsFormatter()
    f.allowedUnits=[.hour,.minute,.second]
    f.unitsStyle = .positional
    f.zeroFormattingBehavior = .pad
    return f.string(from:3723) ?? "invalid"
  }
  var body:some View {
    TabView {
      VStack {
        Text("Launch \(suite.integer(forKey:"runs")) / \(other.integer(forKey:"runs")) / \(UserDefaults.standard.integer(forKey:"runs"))")
        Text(formatted)
        TextField("Task",text:$value,axis:.vertical)
          .frame(width:156)
        Button("Send"){
          token=source.throttle(for:.milliseconds(130),scheduler:RunLoop.main,latest:true)
            .sink{stopped+=String($0)}
          source.send(1)
          source.send(2)
          source.send(3)
          token?.cancel()
        }
        Text("First \(first), latest \(last), cancelled \(stopped)")
      }
      .onReceive(source.throttle(for:.milliseconds(130),scheduler:RunLoop.main,latest:false)){first+=String($0)}
      .onReceive(source.throttle(for:.milliseconds(130),scheduler:RunLoop.main,latest:true)){last+=String($0)}
      .tabItem{Label("Tasks",systemImage:"checklist")}.badge(3)
      Text("Archive").tabItem{Label("History",systemImage:"clock")}.badge(0)
    }
  }
}`})
  await see('Launch 1 / 34 / 59')
  await see('01:02:03')
  assert.deepEqual(await ui.locator('[data-effect=tabBadge]').allTextContents(),['3'])
  const input=ui.locator('textarea')
  const height=(await input.boundingBox()).height
  assert(height>10&&height<44)
  await input.fill('A much longer task that takes more than one line to fit in the field')
  assert((await input.boundingBox()).height>height*2)
  await click('Send')
  await see('First 12, latest 13, cancelled 1')
  await page.click('#restart')
  await ready()
  await see('Launch 2 / 34 / 59')
})

test('Empty geometry and alignment guide negotiation preserve intrinsic flow layout',{timeout:90000},async t=>{
  const {ui,run,see}=await start(t)
  await run({'Layout.swift':String.raw`import SwiftUI
@main struct LayoutApp:App {
  var body:some Scene { WindowGroup { Measure() } }
}
struct Measure:View {
  @State var empty=999
  var body:some View {
    VStack {
      Text("Empty \(empty)")
      ZStack(alignment:.topLeading){EmptyView()}
        .background(GeometryReader { proxy in
          let _=DispatchQueue.main.async{empty=Int(proxy.size.height)}
          Color.clear
        })
      VStack {
        Text("Centered").alignmentGuide(.leading){d in d[.trailing] + 100}
        Text("Original")
      }
      ZStack(alignment:.topLeading){
        Text("Next row").alignmentGuide(.top){_ in -42}
        Text("First row")
      }
      Text("Foot")
    }
  }
}`})
  await see('Empty 0')
  const rect=label=>ui.getByText(label,{exact:true}).boundingBox()
  const [a,b,c,d,e]=await Promise.all(['Centered','Original','First row','Next row','Foot'].map(rect))
  assert(Math.abs(a.x+a.width/2-b.x-b.width/2)<2)
  assert(d.y>c.y+30)
  assert(e.y>=d.y+d.height-1)
})

test('Trimmed paths draw the requested interval and Metal color helpers receive bounds and tint',{timeout:90000},async t=>{
  const {run,ui,page,see}=await start(t)
  await run({
    'Measure.swift':String.raw`import SwiftUI
@main struct DrawingApp:App {
  var path:Path {
    var line=Path()
    line.move(to:CGPoint(x:0,y:12))
    line.addLine(to:CGPoint(x:160,y:12))
    return line.trimmedPath(from:0.25,to:0.75)
  }
  var summary:String {
    var count=0
    path.forEach{_ in count+=1}
    let r=path.boundingRect
    return "Elements \(count), from \(Int(r.minX)) to \(Int(r.maxX))"
  }
  var body:some Scene {
    WindowGroup {
      VStack {
        Text(summary)
        Canvas{context,size in
          context.stroke(path,with:.color(.black),style:StrokeStyle(lineWidth:6,lineCap:.round))
        }.frame(width:160,height:24)
        Rectangle().fill(Color.red)
          .colorEffect(ShaderLibrary.blend(.boundingRect,.color(.blue)))
          .frame(width:160,height:48)
      }
    }
  }
}`,
    'Blend.metal':`#include <metal_stdlib>
using namespace metal;
float amount(float2 uv){return clamp(uv.x,0.0,1.0);}
[[ stitchable ]] half4 blend(float2 point, half4 current, float4 bounds, half4 target){
  float2 uv=point/bounds.zw;
  uv.y=1.0-uv.y;
  return mix(current,target,amount(uv));
}`,
  })
  await see('Elements 2, from 40 to 120')
  await page.waitForFunction(()=>{
    const canvas=document.querySelector('#screen [data-view=canvas] canvas')
    if(!canvas?.width)return false
    const ctx=canvas.getContext('2d')
    const sample=x=>ctx.getImageData(canvas.width*x,canvas.height/2,1,1).data[3]
    return sample(.5)>200&&sample(.1)===0&&sample(.9)===0
  })
  // Composited WebGL canvases need not keep a readable drawing buffer.
  const png=await ui.locator('[data-view=shader]').screenshot()
  const [left,right]=await page.evaluate(async bytes=>{
    const frame=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}))
    const canvas=new OffscreenCanvas(frame.width,frame.height),ctx=canvas.getContext('2d')
    ctx.drawImage(frame,0,0)
    frame.close()
    return [.1,.9].map(x=>Array.from(ctx.getImageData(canvas.width*x,canvas.height/2,1,1).data))
  },Array.from(png))
  assert(left[0]>left[2]+90&&right[2]>right[0]+90,JSON.stringify({left,right}))
})

test('A Swift package saves atomic app-group files under a real lock, without a cloud account',{timeout:90000},async t=>{
  const {page,run,see,ready,click}=await start(t)
  const errors=[]
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  await run({
    'Demo/Package.swift':`// swift-tools-version: 5.9
import PackageDescription
let package=Package(name:"Journal",targets:[
 .target(name:"Store"),.executableTarget(name:"Journal",dependencies:["Store"])
])`,
    'Demo/Sources/Store/Store.swift':String.raw`import Foundation
#if canImport(Darwin)
import Darwin
#else
import Glibc
#endif
public struct LogBook {
  let url:URL
  public init(_ root:URL){url=root.appendingPathComponent("book.txt")}
  public func read()->String {
    guard let data=try? Data(contentsOf:url) else{return "empty"}
    return String(decoding:data,as:UTF8.self)
  }
  public func store(_ text:String)throws->String {
    let path=url.appendingPathExtension("lock").path
    let first=open(path,O_RDWR|O_CREAT,S_IRUSR|S_IWUSR)
    guard first>=0 else{return "bad handle"}
    defer{flock(first,LOCK_UN);close(first)}
    guard flock(first,LOCK_EX)==0 else{return "lock failed"}
    let second=open(path,O_RDWR|O_CREAT,S_IRUSR|S_IWUSR)
    defer{close(second)}
    guard flock(second,LOCK_EX|LOCK_NB) != 0 && errno==EWOULDBLOCK else{return "conflict missed"}
    try Data(text.utf8).write(to:url,options:.atomic)
    return read()
  }
}`,
    'Demo/Sources/Journal/App.swift':String.raw`import SwiftUI
import Store
import CloudKit
@main struct Main:App {
  var body:some Scene{WindowGroup{Page()}}
}
struct Page:View {
  let store=LogBook(FileManager.default.containerURL(forSecurityApplicationGroupIdentifier:"group.local.journal")!)
  @State var status="Checking"
  @State var value=""
  var body:some View{
    VStack{
      Text(status)
      Text(value.isEmpty ? store.read():value)
      Button("Save"){value=(try? store.store(store.read()+"!")) ?? "write failed"}
    }.task{
      let container=CKContainer.default()
      guard (try? await container.accountStatus()) == .noAccount else{return}
      do {
        _=try await container.privateCloudDatabase.allRecordZones()
      }catch let error as CKError where error.code == .notAuthenticated{
        status="Local only"
      }catch{status="Unexpected error"}
    }
  }
}`,
  })
  await see('Local only')
  await see('empty')
  await click('Save')
  await see('empty!')
  await click('Save')
  await see('empty!!')
  await page.click('#restart')
  await ready()
  await see('Local only')
  await see('empty!!')
  assert.deepEqual(errors,[])
})

test('Choosing one Xcode target loads its bundle. Cancelling keeps the open preview.',{timeout:90000},async t=>{
  const {page,run,see,origin}=await start(t)
  const requests=[]
  page.on('request',request=>{if(request.url()===origin+'/compile') requests.push(request.postDataJSON().files)})
  const project=zip({
    'Pair.xcodeproj/project.pbxproj':`{rootObject=P;objects={
      P={isa=PBXProject;mainGroup=G;targets=(One,Two);}; G={isa=PBXGroup;children=(A,B);};
      A={isa=PBXFileSystemSynchronizedRootGroup;path=A;};
      B={isa=PBXFileSystemSynchronizedRootGroup;path=B;exceptions=(X);};
      X={isa=PBXFileSystemSynchronizedBuildFileExceptionSet;target=Two;membershipExceptions=(Bad.swift);};
      One={isa=PBXNativeTarget;name=First;productType=com.apple.product-type.application;fileSystemSynchronizedGroups=(A);};
      Two={isa=PBXNativeTarget;name=Second;productType=com.apple.product-type.application;fileSystemSynchronizedGroups=(B);};
    };}`,
    'A/Draft.swift':'#error("Wrong target")',
    'A/draft.txt':'Private',
    'B/Bad.swift':'#error("Excluded")',
    'B/City.json':'{"name":"Helsinki"}',
    'B/Title.txt':'地名',
    'B/App.swift':`import SwiftUI
import Foundation
struct City: Decodable { let name:String }
@main struct Places: App {
  var body:some Scene {WindowGroup{Text(read())}}
  func read()->String{
    guard let path=Bundle.main.path(forResource:"Title",ofType:"txt"),
      let label=try? String(contentsOfFile:path,encoding:.utf8),
      let url=Bundle.main.url(forResource:"City",withExtension:"json"),
      let city=try? JSONDecoder().decode(City.self,from:Data(contentsOf:url)),
      Bundle.main.url(forResource:"draft",withExtension:"txt")==nil,
      Bundle.main.url(forResource:"../City",withExtension:"json")==nil
    else{return "wrong resources"}
    return label+" "+city.name
  }
}`
  })
  await dropProject(page,project)
  await page.click('#cancelTarget')
  await see('750 ml')
  await dropProject(page,project)
  await page.locator('#targetOptions button').filter({hasText:'Second'}).click()
  assert.equal(requests.length,0)
  await run()
  await see('地名 Helsinki')
  assert.deepEqual(requests.map(files=>files.map(f=>f.name).sort()),[['App.swift','City.json','Title.txt']])
})

test('SwiftData typed predicates, sort, unique upsert and isolation of a memory container',{timeout:90000},async t=>{
  const {page,run,see,click}=await start(t)
  await run({'Store.swift':String.raw`import SwiftUI
import SwiftData
@Model final class Part {
  @Attribute(.unique) var key:String
  var count:Int
  init(_ key:String,_ count:Int){self.key=key;self.count=count}
}
@main struct Stock:App {
  var body:some Scene{WindowGroup{
    VStack{Inventory(tag:"saved").modelContainer(for:Part.self)
           Inventory(tag:"memory").modelContainer(for:Part.self,inMemory:true)}
  }}
}
struct Inventory:View {
  let tag:String
  @Environment(\.modelContext) private var store
  @Query(filter:#Predicate<Part>{$0.count > 0},sort:\Part.count,order:.reverse) var parts:[Part]
  @State private var page = ""
  var body:some View {
    VStack {
      Text(tag+" "+parts.map{$0.key+String($0.count)}.joined(separator:","))
      Text(page)
      Button("Seed "+tag){
        store.insert(Part("pen",1));store.insert(Part("pad",2))
        store.insert(Part("ink",0));store.insert(Part("pen",3))
        try? store.save()
      }
      Button("Edit "+tag){
        var q=FetchDescriptor<Part>(predicate:#Predicate{$0.count>0},sortBy:[SortDescriptor(\.count)])
        q.fetchOffset=1;q.fetchLimit=1
        if let record=(try? store.fetch(q))?.first{
          record.count=1
          page=tag+" / "+record.key
        }
      }
    }
  }
}`})
  await click('Seed saved')
  await see('saved pen3,pad2')
  await see('memory ')
  await click('Edit saved')
  await see('saved / pen')
  await see('saved pad2,pen1')
  await click('Seed memory')
  await see('memory pen3,pad2')
  await see('saved pad2,pen1')
  await page.click('#restart')
  await see('saved pad2,pen1')
  await see('memory ')
})

test('SwiftData restores shared object identity, inverse collections and cascade deletions',{timeout:90000},async t=>{
  const {page,run,see,click,ready}=await start(t)
  await run({
    'Shelf.swift':String.raw`import SwiftData
@Model final class Shelf {
  var label:String
  @Relationship(deleteRule:.cascade,inverse:\Book.shelf) var books:[Book]=[]
  @Transient var expanded=false
  init(_ name:String){label=name}
}`,
    'Book.swift':`import SwiftData
@Model class Book {
  var title:String
  var shelf:Shelf?
  init(_ title:String){self.title=title}
}`,
    'Library.swift':String.raw`import SwiftUI
import SwiftData
@main struct Library:App{
  var body:some Scene{WindowGroup{Main()}.modelContainer(for:[Shelf.self,Book.self])}
}
struct Main:View {
  @Environment(\.modelContext) var store
  @Query(sort:\Shelf.label) var shelves:[Shelf]
  @Query(sort:\Book.title) var books:[Book]
  var body:some View {
    VStack {
      Text("Books "+String(books.count))
      ForEach(shelves){shelf in
        Text(shelf.label+" "+String(shelf.books.count)+" "+String(shelf.expanded))
      }
      if let first=books.first,let shelf=first.shelf {
        Text(first.title+" in "+shelf.label)
        if shelves.first(where:{$0 === shelf}) != nil{Text("Shared")}
      }
      Button("Seed"){
        let top=Shelf("Top")
        top.books.append(Book("First"))
        top.expanded=true
        store.insert(top)
        let other=Book("Second")
        other.shelf=top
        store.insert(other)
        store.insert(Shelf("Bottom"))
      }
      Button("Move"){books.first?.shelf=shelves.first}
      Button("Rename"){shelves.first?.label="Desk"}
      Button("Remove"){if let shelf=shelves.first{store.delete(shelf)}}
    }
  }
}`
  })
  await click('Seed')
  await see('Top 2 true')
  await see('Books 2')
  await see('Shared')
  await page.click('#restart')
  await ready()
  await see('Top 2 false')
  await see('Shared')
  await click('Move')
  await see('Top 1 false')
  await see('Bottom 1 false')
  await click('Rename')
  await see('First in Desk')
  await page.click('#restart')
  await ready()
  await see('First in Desk')
  await see('Shared')
  await click('Remove')
  await see('Second in Top')
  await see('Books 1')
  await page.click('#restart')
  await ready()
  await see('Second in Top')
  await see('Books 1')
})

test('Rapid wheel edits stay ordered, including adjacent columns and rejected bindings',{timeout:90000},async t=>{
  const {run,ui,see}=await start(t)
  await run({'Wheels.swift':String.raw`import SwiftUI
import Foundation
@main struct WheelTest:App{var body:some Scene{WindowGroup{Demo()}}}
struct Demo:View {
  @State var now=Date(timeIntervalSince1970:1700000000)
  @State var index=0
  var body:some View{
    VStack{
      Picker("Choices",selection:$index){
        ForEach(0..<20,id:\.self){Text(String($0)).tag($0)}
      }.pickerStyle(.wheel)
      Text("Item "+String(index))
      DatePicker("Date",selection:$now,displayedComponents:.hourAndMinute).datePickerStyle(.wheel)
      Picker("Locked",selection:Binding.constant(1)){
        Text("First").tag(0);Text("Second").tag(1)
      }.pickerStyle(.wheel)
    }
  }
}`})
  const list=name=>ui.getByRole('listbox',{name})
  const keys=(label,sequence)=>list(label).evaluate((el,sequence)=>{
    for(const key of sequence)el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}))
  },sequence)
  await keys('Choices',['End','ArrowUp','PageUp','ArrowDown','ArrowDown','ArrowDown'])
  await keys('Minute',['Home','PageDown','PageDown'])
  await keys('Hour',['Home','ArrowDown','ArrowDown','ArrowDown'])
  await keys('Minute',['PageDown','PageDown','ArrowUp'])
  await keys('Locked',['ArrowUp'])
  await see('Item 16')
  for (const [label,name] of [['Choices','16'],['Minute','19'],['Hour','03'],['Locked','Second']]){
    await list(label).getByRole('option',{name,selected:true,exact:true}).waitFor()
    await list(label).evaluate(async el=>{
      for(let i=0;i<90;i++){
        if(!el.wheelPending && el.firstElementChild.scrollTop===36*el.selection)return
        await new Promise(resolve=>requestAnimationFrame(resolve))
      }
      throw Error('Scroll position disagrees with the latest committed binding')
    })
  }
})

test('Picker cancel, multi-file inbox and atomic saves are isolated by session',{timeout:90000},async t=>{
  const {page,click,see,ready,run}=await start(t)
  const app={'Notes.swift':String.raw`import SwiftUI
import UniformTypeIdentifiers
@main struct Notes:App { var body: some Scene { WindowGroup { Editor() } } }
struct Editor:View {
  @State var picking=false
  @State var message="No selection"
  let saved=URL.documentsDirectory.appendingPathComponent("notes.txt")
  let scratch=FileManager.default.temporaryDirectory.appendingPathComponent("last.txt")
  func read(_ url:URL)->String {
    (try? String(contentsOf:url,encoding:.utf8)) ?? "empty"
  }
  var body:some View {
    VStack {
      Text(message)
      Text("Saved "+read(saved))
      Text("Temporary "+read(scratch))
      Button("Import"){picking=true}
    }.fileImporter(isPresented:$picking,allowedContentTypes:[.plainText],allowsMultipleSelection:true){result in
      do{
        let files=try result.get()
        let data=files.map{url -> String in
          guard url.startAccessingSecurityScopedResource() else {return "no access"}
          defer {url.stopAccessingSecurityScopedResource()}
          if (try? Data().write(to:url)) != nil {return "writable"}
          return read(url)
        }.joined(separator:" + ")
        try data.write(to:saved,atomically:true,encoding:.utf8)
        try data.write(to:scratch,atomically:true,encoding:.utf8)
        message="Read \(files.count)"
      }catch{message="Error \(error)"}
    }
  }
}`}
  await run(app)
  const picker=page.getByRole('dialog',{name:'Import into preview'})
  await click('Import')
  await picker.getByRole('button',{name:'Cancel'}).click()
  await see('No selection')
  await see('Saved empty')
  for(const parts of [['one','二'],['replacement']]){
    await click('Import')
    await picker.locator('input').setInputFiles(parts.map(content=>({
      name:'same.txt',mimeType:'text/plain',buffer:Buffer.from(content)
    })))
    await see('Read '+parts.length)
    await see('Saved '+parts.join(' + '))
    await see('Temporary '+parts.join(' + '))
  }
  await page.click('#restart')
  await ready()
  await see('Saved replacement')
  await see('Temporary empty')
  await run(app)
  await see('Saved empty')
})

test('Request origins are exact HTTPS sites',()=>{

  assert.deepEqual(requestOrigins(' https://fixture.test/,https://fixture.test,https://api.test:444 '),['https://fixture.test','https://api.test:444'])
  for(const item of ['https://user:pass@fixture.test','http://fixture.test','https://fixture.test/path','https://*.test','https://fixture.test?x=1','data:,x'])assert.throws(()=>requestOrigins(item))
})

test('URLSession waits for local data or a one-time GET and resolves offline and cancellation',{timeout:90000},async t=>{
  const {page,origin,run,click,see}=await start(t,{requestOrigins:'https://fixture.test'})
  const requests=[]
  await page.context().addCookies([{url:'https://fixture.test',name:'token',value:'never-send',sameSite:'None',secure:true}])
  await page.context().route(/^https:\/\//,async route=>{
    const request=route.request()
    requests.push({url:request.url(),method:request.method(),headers:await request.allHeaders()})
    await route.fulfill({status:203,headers:{'access-control-allow-origin':origin},body:'from server'})
  })
  await run({'Requests.swift':String.raw`import SwiftUI
import Foundation
@main struct Requests:App{var body:some Scene{WindowGroup{Loader()}}}
struct Loader:View {
  @State var answer=""
  func start(_ name:String){
    answer="Reading"
    Task{
      do {
        let url=URL(string:"https://"+name+"/data?q=1")!
        let (data,response)=try await URLSession.shared.data(from:url)
        answer=String((response as! HTTPURLResponse).statusCode)+" "+String(decoding:data,as:UTF8.self)
      }catch is CancellationError{answer="Cancelled"}catch{answer="Offline"}
    }
  }
  var body:some View{
    VStack{
      Button("Load"){start("fixture.test")}
      Button("Local"){start("fixture.test.invalid")}
      Button("Cancel"){
        let job=Task{
          do {
            _=try await URLSession.shared.data(from:URL(string:"https://fixture.test/cancel")!)
          }catch is CancellationError{answer="Cancelled"}catch{answer="Failed"}
        }
        job.cancel()
      }
      Text(answer)
    }
  }
}`})
  const dialog=page.locator('dialog.preview-request')
  const file=dialog.locator('input')
  const get=dialog.getByRole('button',{name:'Request once'})
  await click('Local')
  await dialog.waitFor()
  assert(!await get.isVisible())
  await file.setInputFiles({name:'large.txt',mimeType:'text/plain',buffer:Buffer.alloc(2*1024*1024+1)})
  await dialog.getByText('Responses must be 2 MiB or smaller.').waitFor()
  await file.setInputFiles({name:'city.txt',mimeType:'text/plain',buffer:Buffer.from('Helsinki')})
  await see('200 Helsinki')
  await click('Cancel')
  await see('Cancelled')
  await click('Load')
  await get.waitFor()
  assert.equal(requests.length,0)
  await get.click()
  await see('203 from server')
  await click('Load')
  await dialog.waitFor()
  await page.keyboard.press('Escape')
  await see('Offline')
  assert.equal(requests.length,1)
  const [{url,method,headers}]=requests
  assert.equal(url,'https://fixture.test/data?q=1')
  assert.equal(method,'GET')
  assert(!headers.cookie)
  assert(!headers.referer)
})

test('Preference reducers isolate subtrees and a scroll proxy updates named origins and bounds', {timeout:90000}, async t=>{
  const {page,ui,run,see,click}=await start(t)
  await run({'Read.swift':String.raw`import SwiftUI
struct Total:PreferenceKey {
  static var defaultValue=0
  static func reduce(value:inout Int,nextValue:()->Int){value += nextValue()}
}
struct Position:PreferenceKey {
  static var defaultValue=CGPoint.zero
  static func reduce(value:inout CGPoint,nextValue:()->CGPoint){value=nextValue()}
}
struct Target:PreferenceKey {
  static var defaultValue:Anchor<CGRect>?=nil
  static func reduce(value:inout Anchor<CGRect>?,nextValue:()->Anchor<CGRect>?){value=nextValue()}
}
@main struct Sample: App {var body:some Scene{WindowGroup{Reader()}}}
struct Reader:View {
  @State var first=3
  @State var seen=0
  @State var calls=0
  @State var y=0
  var body:some View {
    VStack {
      HStack {
        Text("Left").preference(key:Total.self,value:first)
        Text("Right").preference(key:Total.self,value:5)
      }.onPreferenceChange(Total.self){seen=$0; calls += 1}
      Text("Outside").preference(key:Total.self,value:90)
      Text("Total \(seen) calls \(calls)")
      Button("Increment"){first += 1}
      Text("Y \(y)")
      ScrollViewReader { proxy in
        VStack {
          HStack {
            Button("Lower"){proxy.scrollTo(12,anchor:.top)}
            Button("Upper"){proxy.scrollTo("start",anchor:.top)}
          }
          ScrollView {
            VStack(spacing:0){
              Text("Header").frame(height:30).id("start")
              ForEach(0..<20){row in Text("Row \(row)").frame(width:140,height:30)}
            }.background(GeometryReader { g in
              Color.clear.preference(key:Position.self,value:g.frame(in:.named("test")).origin)
            }).onPreferenceChange(Position.self){y=Int($0.y.rounded())}
          }.frame(width:170,height:150).coordinateSpace(name:"test")
        }
      }
      Text("Source").frame(width:96,height:24)
        .anchorPreference(key:Target.self,value:.bounds){$0}
        .overlayPreferenceValue(Target.self){ target in
          if let target {
            GeometryReader { g in
              Text("Size \(Int(g[target].width)) \(Int(g[target].height))")
            }
          }
        }
    }
  }
}`})
  await see('Total 8 calls 1')
  await see('Size 96 24')
  await see('Y 0')
  await click('Lower')
  await see('Y -390')
  assert.equal(await ui.locator('[data-view=scroll]').evaluate(e=>e.scrollTop),390)
  await click('Upper')
  await see('Y 0')
  await click('Increment')
  await see('Total 9 calls 2')
  assert.equal(await page.isVisible('#error'),false)
})

test('Mutable ForEach bindings follow stable IDs and preserve intermediate numeric edits', {timeout:90000},async t=>{
  const {ui,run,see,click,page}=await start(t)
  await run({'Items.swift':String.raw`import SwiftUI
import Foundation
struct Row: Identifiable {let id:Int;var value:Double}
@main struct Sample:App{
  var body:some Scene{WindowGroup{Editor()}}
}
struct Editor:View{
  @State var rows=[Row(id:1,value:1.0),Row(id:2,value:2.0)]
  var body:some View{
    VStack{
      ForEach($rows){$row in
        TextField("Value \(row.id)",value:$row.value,formatter:NumberFormatter())
      }
      Button("Swap"){rows.reverse()}
      Button("Remove"){rows.removeFirst()}
      ForEach(rows){item in Text("Item \(item.id) = \(item.value)")}
    }
  }
}`})
  const first=ui.getByRole('textbox',{name:'Value 1'})
  await first.fill('12.')
  await see('Item 1 = 12.0')
  assert.equal(await first.inputValue(),'12.')
  await first.fill('12.25')
  await see('Item 1 = 12.25')
  await click('Swap')
  await page.waitForFunction(()=>document.querySelector('#screen input')?.getAttribute('placeholder')==='Value 2')
  await first.fill('3.25')
  await see('Item 1 = 3.25')
  await see('Item 2 = 2.0')
  await click('Remove')
  await ui.getByRole('textbox',{name:'Value 2'}).waitFor({state:'detached'})
  await see('Item 1 = 3.25')
})

test('Swift selection drives paging and settled scrolling updates the typed binding', {timeout:90000}, async t=>{
  const {run,page,ui,click,see}=await start(t)
  await run({'Pages.swift':String.raw`import SwiftUI
struct ContentView: View {
  @State var page: Int? = 1
  @State var ink = Color(red:0.2,green:0.4,blue:0.6,opacity:0.5)
  var body: some View {
    VStack {
      ScrollView(.horizontal) {
        LazyHStack(spacing:0) {
          ForEach(0..<4,id:\.self){ i in
            Text("Card \(i)")
              .containerRelativeFrame(.horizontal)
              .scrollTransition(.interactive,axis:.horizontal){ view, phase in
                view.opacity(1-abs(phase.value)).scaleEffect(phase.isIdentity ? 1 : 0.7)
              }
          }
        }.scrollTargetLayout()
      }.scrollTargetBehavior(.paging).scrollPosition(id:$page).frame(height:96)
      Text("Selected **\(page ?? -1)** of *four*")
      Text(verbatim:"**plain**")
      ColorPicker("Ink",selection:$ink)
      Button("Start"){page=0}
      Button("End"){page=3}
      Button("Blue"){ink = .blue}
    }.padding()
  }
}`})
  const scroll=ui.locator('[data-view=scroll]')
  const active=async n=>{
    await page.waitForFunction(n=>{
      const view=document.querySelector('#screen [data-view=scroll]')
      return view.clientWidth && Math.abs(view.scrollLeft-view.clientWidth*n)<2
    },n,{timeout:3300})
    await ui.locator('[data-effect=inlineText]').getByText(String(n),{exact:true}).waitFor()
  }
  await active(1)
  await see('**plain**')
  assert.equal(await ui.getByText('four',{exact:true}).evaluate(el=>getComputedStyle(el).fontStyle),'italic')
  assert(+await ui.getByText('1',{exact:true}).evaluate(el=>getComputedStyle(el).fontWeight)>=600)
  await click('End')
  await active(3)
  await scroll.evaluate(el=>el.scrollLeft=2*el.clientWidth)
  await active(2)
  await click('Start')
  await active(0)
  await page.waitForFunction(()=>{
    const children=document.querySelectorAll('#screen [data-effect=scrollEffect] > *')
    return children.length===4 && Number(getComputedStyle(children[0]).opacity)>.99 &&
      Number(getComputedStyle(children[1]).opacity)<.02
  },null,{timeout:2400})
  const swatch=ui.getByLabel('Ink',{exact:true})
  const opacity=ui.getByLabel('Ink opacity')
  await swatch.fill('#fd76ba')
  await opacity.press('Home')
  await opacity.press('ArrowRight')
  await click('End')
  await active(3)
  assert.equal(await swatch.inputValue(),'#fd76ba')
  assert.equal(await opacity.inputValue(),'1')
  await click('Blue')
  await page.waitForFunction(()=>document.querySelector('#screen input[type=color]').value==='#0088ff')
  assert.equal(await opacity.inputValue(),'255')
})

test('AsyncImage uses the same request prompt, image decoding and in-session cache as URLSession',{timeout:90000},async t=>{
  const {page,ui,run,click,see}=await start(t,{requestOrigins:'https://fixture.test'})
  const fetched=[]
  await page.context().route(/^https:\/\//,async route=>{
    fetched.push(route.request().url())
    await route.abort()
  })
  await run({'ContentView.swift':String.raw`import SwiftUI
import Foundation
struct ContentView: View {
  @State var index=0
  var body:some View {
    let url=index==0 ? nil : URL(string:"https://fixture.test/\(index).png")
    VStack {
      AsyncImage(url:url){ phase in
        switch phase {
        case .success(let image):
          image.resizable().scaledToFit().frame(width:45,height:45)
          Text("Loaded \(index)")
        case .failure: Text("Failed \(index)")
        case .empty: Text("Waiting \(index)")
        }
      }
      Button("First"){ index=1 }
      Button("Second"){ index=2 }
      Button("Third"){ index=3 }
    }
  }
}`})
  const prompt=page.locator('dialog.preview-request')
  const input=prompt.locator('input')
  const accept=buffer=>input.setInputFiles({name:'sample.png',mimeType:'image/png',buffer})
  await see('Waiting 0')
  assert.equal(await prompt.count(),0)
  await click('First')
  await prompt.waitFor()
  await see('Waiting 1')
  await accept(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64'))
  await see('Loaded 1')
  const image=ui.getByRole('img',{name:'Selected photo'})
  assert.deepEqual(await image.evaluate(canvas=>Array.from(canvas.getContext('2d').getImageData(0,0,1,1).data)),[255,0,0,255])
  await click('Second')
  await prompt.waitFor()
  await accept(Buffer.from('invalid image'))
  await see('Failed 2')
  await click('Third')
  await prompt.getByRole('button',{name:'Simulate offline'}).click()
  await see('Failed 3')
  await click('First')
  await see('Loaded 1')
  assert.equal(await prompt.count(),0)
  assert.deepEqual(fetched,[])
})

test('Environment entries, a UIKit field, Canvas measurements and keyboard callbacks stay live',{timeout:90000},async t=>{
  const {page,ui,run,click,see}=await start(t)
  await run({'Probe.swift':String.raw`import SwiftUI
import UIKit

extension EnvironmentValues{
  @Entry var labels:[String:String] = ["name":"Default"]
  @Entry var optionalID:Int?
  @Entry var caption = "Entry"
}
@main struct Probe:App{
  var body:some Scene{WindowGroup{Editor().environment(\.labels,["name":"Name"]).environment(\.optionalID,4)}}
}
struct Field:UIViewRepresentable{
  @Binding var current:String
  class Handler:NSObject,UITextFieldDelegate {
    let source:Field
    init(_ source:Field){self.source=source}
    @objc func changed(_ sender:UITextField){
      let latest=sender.text?.last.map(String.init) ?? ""
      sender.text=latest
      source.current=latest
    }
  }
  func makeCoordinator()->Handler{Handler(self)}
  func makeUIView(context:Context)->UITextField {
    let view=UITextField()
    view.font = .systemFont(ofSize:24)
    view.placeholder="Glyph"
    view.textAlignment = .center
    view.autocorrectionType = .no
    view.delegate=context.coordinator
    view.addTarget(context.coordinator,action:#selector(Handler.changed),for:.editingChanged)
    DispatchQueue.main.async{view.becomeFirstResponder()}
    return view
  }
  func updateUIView(_ view:UITextField,context:Context){view.text=current}
}
struct Editor:View{
  @Environment(\.labels) var labels
  @Environment(\.optionalID) var id
  @Environment(\.caption) var caption
  @State var glyph=""
  @State var presses=0
  @State var confirmed=0
  @State var pressed=false
  var body:some View{
    VStack{
      Text("\(caption) \(labels["name"] ?? "") \(id ?? 0) \(glyph)")
      Field(current:$glyph).frame(width:170,height:50)
      Canvas{ctx,size in
        let font=UIFont.systemFont(ofSize:20)
        let small=("iii" as NSString).size(withAttributes:[.font:font]).width
        let large=ctx.resolve(Text("WWW").font(.system(size:20)).foregroundStyle(Color.red))
        if large.measure(in:size).width>small{
          ctx.draw(large,at:CGPoint(x:size.width/2,y:size.height/2))
        }
      }.frame(width:190,height:55)
      Button("Press \(presses)"){presses+=1}
        .onLongPressGesture(minimumDuration:.infinity,pressing:{pressed=$0},perform:{presses=999})
        .keyframeAnimator(initialValue:1.0,trigger:presses){content,value in
          content.scaleEffect(value)
        } keyframes:{_ in
          LinearKeyframe(0.8,duration:0.07)
          SpringKeyframe(1,duration:0.18,spring:.bouncy)
        }
        .sensoryFeedback(trigger:presses){old,new in new>old ? .selection:nil}
      Text(pressed ? "Pressed":"Released")
      Button("Count"){confirmed+=1}
        .highPriorityGesture(LongPressGesture(minimumDuration:0.15).onEnded{_ in confirmed+=10})
      Text("Confirmed \(confirmed)")
    }
  }
}`})
  const field=ui.getByRole('textbox',{name:'Glyph'})
  await page.waitForFunction(()=>document.activeElement?.placeholder==='Glyph')
  await field.fill('a🌱')
  await see('Entry Name 4 🌱')
  assert.equal(await field.inputValue(),'🌱')
  const canvas=ui.locator('canvas').first()
  assert(await canvas.evaluate(c=>{
    const ctx=c.getContext('2d'),pixels=ctx.getImageData(0,0,c.width,c.height).data
    let red=0
    for(let i=0;i<pixels.length;i+=4)if(pixels[i]>180&&pixels[i+1]<140&&pixels[i+3]>80)red++
    return red>10
  }))
  const press=async name=>{
    const button=ui.getByRole('button',{name,exact:true})
    const box=await button.boundingBox()
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
    await page.mouse.down()
  }
  await press('Press 0')
  await see('Pressed')
  await page.mouse.up()
  await see('Released')
  await see('Press 1')
  await click('Count')
  await see('Confirmed 1')
  await press('Count')
  await see('Confirmed 11')
  await page.mouse.up()
  await page.waitForTimeout(220)
  await see('Confirmed 11')
})

test('SwiftData optional arrays keep nil, empty and linked rows distinct across reloads',{timeout:120000},async t=>{
  const {page,run,see,click,ready}=await start(t)
  await run({
    'Row.swift':String.raw`import SwiftData
@Model final class Row {
  var group:Folder?
  var name:String
  init(_ name:String){self.name=name}
}
@Model final class Folder {
  var number:Int
  @Relationship(deleteRule:.nullify,inverse:\Row.group) var items:[Row]? = []
  @Relationship(deleteRule:.cascade) var drafts:[Row]?
  init(_ number:Int){self.number=number}
}`,
    'Library.swift':String.raw`import SwiftUI
import SwiftData
@main struct Library:App{
  var body:some Scene{WindowGroup{ListView()}.modelContainer(for:[Row.self, Folder.self])}
}
struct ListView:View {
  @Environment(\.modelContext) var context
  @Query(sort:\Folder.number) var folders:[Folder]
  @Query(sort:\Row.name) var rows:[Row]
  var body:some View {
    VStack {
      Text("Rows \(rows.count)")
      ForEach(folders){folder in
        Text("Folder \(folder.number) \(folder.items?.count ?? -1) \(folder.drafts?.count ?? -1)")
      }
      if let row=rows.first {Text("Owner \(row.group?.number ?? 0)")}
      Button("Seed"){
        let home=Folder(1)
        home.items?.append(Row("Article"))
        home.drafts=[Row("Draft")]
        context.insert(home)
        context.insert(Folder(2))
      }
      Button("Move"){rows.first?.group=folders.last}
      Button("Clear"){folders.last?.items=nil}
      Button("Reset"){folders.last?.items=[]}
      Button("Delete"){if let home=folders.first{context.delete(home)}}
    }
  }
}`
  })
  const restart=async()=>{await page.click('#restart');await ready()}
  await click('Seed')
  await see('Folder 1 1 1')
  await see('Folder 2 0 -1')
  await see('Owner 1')
  await restart()
  await see('Folder 1 1 1')
  await see('Rows 2')
  await click('Move')
  await see('Owner 2')
  await see('Folder 1 0 1')
  await see('Folder 2 1 -1')
  await click('Clear')
  await see('Owner 0')
  await restart()
  await see('Folder 2 -1 -1')
  await click('Reset')
  await see('Folder 2 0 -1')
  await click('Delete')
  await see('Rows 1')
  await restart()
  await see('Rows 1')
  await see('Folder 2 0 -1')
  await see('Owner 0')
})

test('SwiftData many-to-many relationships edit from either end and survive deletion and restart',{timeout:100000},async t=>{
  const {page,run,see,click,ready}=await start(t)
  await run({
    'Labels.swift':String.raw`import SwiftData
@Model final class Category {
  var name:String
  @Relationship var entries:[Entry] = []
  init(_ name:String){self.name=name}
}`,
    'Entries.swift':String.raw`import SwiftData
@Model final class Entry {
  var name:String
  @Relationship(inverse:\Category.entries) var categories:[Category]?
  init(_ name:String){self.name=name}
}`,
    'Library.swift':String.raw`import SwiftUI
import SwiftData
@main struct Library: App{
  var body:some Scene{WindowGroup{Main()}.modelContainer(for:[Entry.self,Category.self])}
}
struct Main: View {
  @Environment(\.modelContext) private var store
  @Query(sort:\Category.name) private var labels:[Category]
  @Query(sort:\Entry.name) private var entries:[Entry]
  var body:some View {
    VStack {
      Text("Counts \(entries.count),\(labels.count)")
      ForEach(labels){tag in
        Text("Label \(tag.name) "+tag.entries.map(\.name).sorted().joined())
      }
      ForEach(entries){item in
        Text("Entry \(item.name) "+(item.categories ?? []).map(\.name).joined())
      }
      Button("Seed"){
        let a=Entry("A"),b=Entry("B"),x=Category("X"),y=Category("Y")
        a.categories=[y,x]
        store.insert(a)
        x.entries.append(b)
      }
      Button("Remove A from X"){
        labels[0].entries.removeAll{$0.name=="A"}
      }
      Button("Link B to Y"){entries[1].categories?.append(labels[1])}
      Button("Delete Y"){store.delete(labels[1])}
      Button("Delete B"){store.delete(entries[1])}
    }
  }
}`})
  const restart=async()=>{await page.click('#restart');await ready()}
  await click('Seed')
  await see('Counts 2,2')
  await see('Label X AB')
  await see('Entry A YX')
  await see('Entry B X')
  await restart()
  await see('Label X AB')
  await click('Remove A from X')
  await see('Entry A Y')
  await click('Link B to Y')
  await see('Label Y AB')
  await restart()
  await see('Label X B')
  await see('Entry B XY')
  await click('Delete Y')
  await see('Counts 2,1')
  await see('Entry B X')
  await click('Delete B')
  await restart()
  await see('Counts 1,1')
  await see('Entry A')
  await see('Label X')
})

test('Scene command groups track live publications, key handlers bubble and text fields retain cursor keys',{timeout:100000},async t=>{
  const {page,ui,see,run,click}=await start(t)
  await run({
    'Actions.swift':String.raw`import SwiftUI
struct PageKey:FocusedValueKey { typealias Value=Binding<Int> }
extension FocusedValues {
  var pageNumber:Binding<Int>? {
    get {self[PageKey.self]}
    set {self[PageKey.self]=newValue}
  }
}
struct Actions:Commands {
  @FocusedValue(\.pageNumber) var page
  var body:some Commands {
    CommandGroup(after:.sidebar){
      Button("Next page"){page?.wrappedValue+=10}.keyboardShortcut("j")
        .disabled(page==nil)
    }
    CommandGroup(replacing:.newItem){
      Button("Previous page"){page?.wrappedValue-=10}.keyboardShortcut("k")
    }
  }
}`,
    'Book.swift':String.raw`import SwiftUI
@main struct Book:App {
  var body:some Scene {WindowGroup(id:"Book"){Reader()}.commands {Actions()}}
}
struct Reader:View {
  @State var number=1
  @State var query=""
  @State var publish=true
  var body:some View {
    VStack {
      if publish{Text("Listening").focusedSceneValue(\.pageNumber,$number)}
      Text("Page \(number)")
      TextField("Search",text:$query)
      Button("Focus"){}
      Button("Switch chapter"){publish.toggle()}
    }
    .onKeyPress(.rightArrow){number+=1;return .handled}
    .onKeyPress(.leftArrow){.ignored}
    .onKeyPress(.leftArrow){number-=1;return .handled}
  }
}`
  })
  const focus=ui.getByRole('button',{name:'Focus'})
  const next=ui.locator('[data-effect=commands] button').filter({hasText:'Next page'})
  await focus.press('Meta+j')
  await see('Page 11')
  await focus.press('ArrowRight')
  await see('Page 12')
  await focus.press('ArrowLeft')
  await see('Page 11')
  const input=ui.getByRole('textbox',{name:'Search'})
  await input.fill('reading')
  await input.press('ArrowLeft')
  assert.equal(await input.evaluate(el=>el.selectionStart),6)
  await click('Switch chapter')
  await ui.getByText('Listening').waitFor({state:'hidden'})
  assert(await next.isDisabled())
  await focus.press('Meta+k')
  await focus.press('ArrowRight')
  await see('Page 12')
  await click('Switch chapter')
  await see('Listening')
  await focus.press('Meta+k')
  await see('Page 2')
})

test('SwiftData seeds inverse collections before scalar fields, saves groups and undoes cascades',{timeout:120000},async t=>{
  const {run,click,see,page,ready}=await start(t)
  await run({
    'Catalog.swift':String.raw`import SwiftData
@Model final class Catalog {
  @Relationship(deleteRule:.cascade,inverse:\Item.owner) var items:[Item]
  var number:Int
  @Transient var highlighted=false
  @Relationship(deleteRule:.cascade,inverse:\Note.catalog) var notes:[Note]?
  init(_ items:[Item],notes:[Note]?){
    self.items=items
    number=items.count
    self.notes=notes
  }
}
@Model final class Item {
  var name:String
  var owner:Catalog?
  init(_ name:String){self.name=name}
}
@Model final class Note {
  var text:String
  var catalog:Catalog?
  init(_ text:String){self.text=text}
}`,
    'Library.swift':String.raw`import SwiftUI
import SwiftData
import Foundation
@main struct Library:App {
  var body:some Scene{
    WindowGroup {Content()}.modelContainer(for:[Catalog.self,Note.self,Item.self])
  }
}
struct Content:View{
  @Environment(\.modelContext) var context
  @Environment(\.undoManager) var history
  @Query var books:[Catalog]
  @Query var items:[Item]
  @Query var notes:[Note]
  @State var connected=false
  var body:some View{
    VStack{
      Text("Rows \(books.count) / \(items.count) / \(notes.count)")
      if let book=books.first{
        Text("Links \(book.items.count) / \(book.notes?.first?.text ?? "None")")
        if items.first?.owner===book, notes.first?.catalog===book{Text("Same owner")}
        Button("Delete"){context.delete(book);try? context.save()}
      }
      if connected{Text("Linked before insertion")}
      Button("Insert"){
        context.undoManager=history
        let item=Item("Jazz")
        let note=Note("Available")
        let book=Catalog([item,Item("Rock")],notes:[note])
        connected = item.owner===book && note.catalog===book
        context.insert(book)
        try? context.save()
      }
      Button("Undo"){history?.undo()}
      Button("Redo"){history?.redo()}
    }
  }
}`
  })
  const filled=async()=>{
    await see('Rows 1 / 2 / 1')
    await see('Same owner')
    await see('Links 2 / Available')
  }
  await click('Insert')
  await see('Linked before insertion')
  await filled()
  await click('Delete')
  await see('Rows 0 / 0 / 0')
  await click('Undo')
  await filled()
  await click('Redo')
  await see('Rows 0 / 0 / 0')
  await click('Undo')
  await filled()
  await page.click('#restart')
  await ready()
  await filled()
})
test('Nested property lists, dates and typed rate dictionaries survive a cold restart',{timeout:100000},async t=>{
  const {run,click,see,page,ready}=await start(t)
  await run({'Rates.swift':String.raw`import SwiftUI
import Foundation
@main struct Rates:App{
  var body:some Scene {WindowGroup {RatesView()}}
}
struct RatesView:View {
  let cache=UserDefaults.standard
  var body:some View{
    VStack{
      Button("Save rates"){
        let rates:[String:Double]=["one":1,"half":0.5]
        cache.set(rates,forKey:"rates")
        let row:[String:Any]=["created":Date(timeIntervalSince1970:1_800_000_000),"values":[true,false],"bytes":Data([1,2])]
        cache.set(["first":row],forKey:"rows")
        cache.set(["one":URL(string:"https://example.com")!],forKey:"rates")
      }
      if let rates=cache.dictionary(forKey:"rates") as? [String:Double],rates["one"]==1,rates["half"]==0.5,
         let row=cache.dictionary(forKey:"rows")?["first"] as? [String:Any],
         let date=row["created"] as? Date,date.timeIntervalSince1970==1_800_000_000,
         row["bytes"] as? Data == Data([1,2]),row["values"] as? [Bool] == [true,false]{
        Text("Preserved")
      }
    }
  }
}`})
  await click('Save rates')
  await see('Preserved')
  await page.click('#restart')
  await ready()
  await see('Preserved')
})
