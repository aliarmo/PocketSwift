import test from 'node:test'
import assert from 'node:assert/strict'
import {zipSync,strToU8} from 'fflate'
import {urlReads} from '../web/url-reads.js'
import {adaptURLReads,storeTransactions,aliasImports} from '../swift-compat.js'
import {dropProject,playground} from './playground.js'

test('Bridge only rewrites real Foundation calls and unqualified StoreKit types',()=>{
  const source=`let message="Data(contentsOf: path)"
// Data(contentsOf: path)
let a=try Foundation.Data.init ( contentsOf: url, options: [])
let b=try Data(/*note*/contentsOf: file)
let c=try Other.Data(contentsOf: file)
let d=try NSData(contentsOf: file)`
  assert.equal(adaptURLReads(source),source.replace('contentsOf: url','pocketContentsOf: url')
    .replace('/*note*/contentsOf','/*note*/pocketContentsOf'))
  const input='import StoreKit\nfunc use(_ x:Transaction){print("Transaction")}\nlet y=StoreKit.Transaction.updates'
  assert.equal(storeTransactions(input),input.replace('x:Transaction','x:StoreKit.Transaction'))
  assert.equal(storeTransactions('import SwiftUI\n'+input),'import SwiftUI\n'+input)
  assert.equal(storeTransactions(input+'\nstruct Transaction{}'),input+'\nstruct Transaction{}')
})

test('Sibling files see exported view modifiers, initializers and shared logger properties',()=>{
  const file=(module,masked)=>({module,masked,source:masked,name:'UI.swift'})
  const access=aliasImports([
    file('Shell','import Core\nimport More'),
    file('Core','public extension View { func expand() -> some View { self } \nprivate func hidden() {} }'),
    file('Core','public extension Image { init(symbol: Symbol) {} }'),
    file('Core','public extension Logger { static let subsystem = "test" }'),
    file('More','public extension Image { init(icon: Symbol) {} }'),
  ],new Set(['Shell','Core','More']))
  for(const source of ['row.expand()', 'Image(symbol: .right)', 'extension Logger { static let item = Logger(subsystem: subsystem) }'])
    assert.equal(access('Shell',source),'@testable import Core\n')
  assert.equal(access('Shell','row.hidden()'),'')
  assert.equal(access('Shell','import Core\nrow.expand()'),'')
  assert.equal(access('Shell','Image(icon: .left)'),'@testable import More\n')
  assert.equal(access('Other','row.expand()'),'')
})

test('Public color extensions follow target imports without leaking private or ambiguous names',()=>{
  const file=(module,source)=>({module,source,masked:source,name:'Styles.swift'})
  const imports=aliasImports([
    file('Palette','public extension Color { static let dawn=Color.red\nprivate static let lake=Color.blue\nstatic let dusk=Color.pink }'),
    file('Icons','public extension ShapeStyle where Self == Color { static var dusk:Color { .purple } }'),
    file(undefined,'import Palette\nimport Icons')
  ],new Set(['Palette','Icons']))
  assert.equal(imports(undefined,'.background(.dawn)'),'@testable import Palette\n')
  assert.equal(imports(undefined,'import Palette\nText("").foregroundStyle(.dawn)'),'')
  assert.equal(imports(undefined,'.background(.lake).foregroundStyle(.dusk)'),'')
  assert.equal(imports('Icons','.background(.dawn)'),'')
})

const dataURL='https://station.example/news'
const contents=JSON.stringify({version:1,responses:{
  [dataURL]:{text:'Hello'},
  'https://station.example/no':{status:404,text:'Missing'}
}})
function bridge(wasm){
  const buffer=new ArrayBuffer(512),posted=[]
  const session=urlReads(()=>buffer,msg=>posted.push(msg),wasm)
  const read=address=>{
    const bytes=strToU8(address)
    new Uint8Array(buffer).set(bytes)
    return session.imports.read(0,bytes.length)
  }
  return {session,read,buffer,posted}
}
test('Without JSPI only a previously chosen exact response can satisfy a synchronous read',()=>{
  const {session,read,buffer,posted}=bridge({})
  assert.equal(read(dataURL),-1)
  session.receive({responseSet:contents})
  assert.equal(read(dataURL),5)
  assert.equal(session.imports.copy(100,5),5)
  assert.equal(new TextDecoder().decode(new Uint8Array(buffer,100,5)),'Hello')
  assert.equal(session.imports.copy(100,5),-1)
  assert.equal(read('https://station.example/no'),-1)
  assert.equal(read(dataURL+'?different'),-1)
  assert.equal(read('file:///private'),-1)
  assert.equal(read('https://user:pw@station.example/news'),-1)
  session.receive({responseSet:''})
  assert.equal(read(dataURL),-1)
  assert.deepEqual(posted,[])
})

test('A suspended read consumes one matching reply and rejects stale, invalid or oversized data',async()=>{
  const {session,read,posted}=bridge({Suspending:class {constructor(fn){return fn}},promising:fn=>fn})
  const first=read(dataURL)
  assert.equal(read(dataURL),-1)
  assert.equal(posted[0].readURL,dataURL)
  const reply=(readReply,bytes,status=200)=>session.receive({readReply,status,bytes})
  reply(99,strToU8('late'))
  reply(posted[0].ticket,strToU8('one'))
  assert.equal(await first,3)
  assert.equal(session.imports.copy(80,4),-1)
  const second=read(dataURL)
  reply(posted[0].ticket,strToU8('one'))
  reply(posted[1].ticket,new Uint8Array(2*1024*1024+1))
  assert.equal(await second,-1)
  const third=read(dataURL)
  reply(posted[2].ticket,strToU8('bad'),500)
  assert.equal(await third,-1)
  assert.equal(read('javascript:bad()'),-1)
  assert.equal(posted.length,3)
})

test('Completion handlers, cancellation, text editing and synchronous GET share an isolated preview', {timeout:120000},async t=>{
  const {page,origin,ui,see,ready,click}=await playground(t,{requestOrigins:'https://station.example'})
  const sent=[]
  await page.route('https://station.example/**',route=>{sent.push(route.request().url());return route.abort()})
  await page.goto(origin)
  await ready()
  const app=String.raw`import SwiftUI
import Foundation
@main struct News:App {
  var body:some Scene {
    WindowGroup { Screen() }
    .commands { CommandMenu("Actions"){ Button("Ignored") {}.keyboardShortcut("z") } }
    WindowGroup("New Feed") { Text("Secondary") }
  }
}
struct Screen:View {
  @State var retained:URLSessionDataTask?
  @State var last="Idle"
  @State var calls=0
  @State var display="No data"
  @State var query=""
  @State var editing=false
  @State var submitted=""
  let address=URL(string:"https://station.example/news")!
  func make()->URLSessionDataTask {
    URLSession.shared.dataTask(with:address) { data,response,error in
      calls += 1
      if (error as? URLError)?.code == .cancelled {last="Cancelled"}
      else if let data,let response=response as? HTTPURLResponse {
        last="\(response.statusCode) \(String(decoding:data,as:UTF8.self))"
      } else {last="Failed"}
    }
  }
  var body:some View {
    VStack {
      Text("\(calls) \(last)")
      Text(display)
      Text(editing ? "Editing" : "Blurred")
      TextField("Search",text:$query,onEditingChanged:{editing=$0},onCommit:{submitted=query})
      Text("Query \(submitted)")
      Button("Prepare") {let t=make();retained=t;last=t.state == .suspended ? "Suspended":"Running"}
      Button("Resume") {retained?.resume()}
      Button("Pause request") {let t=make();retained=t;t.resume();t.suspend();last="Paused"}
      Button("Cancel") {retained?.cancel();retained?.cancel()}
      Button("Cancel live") {
        let t=make();retained=t;t.resume()
        DispatchQueue.main.asyncAfter(deadline:.now()+0.8) {t.cancel()}
      }
      Button("Read") {
        do {
          let data=try Data(contentsOf:address,options:[])
          display=String(decoding:data,as:UTF8.self)
        } catch {display="Offline"}
      }.keyboardShortcut("g")
      Button("Bad address") {
        let secret=URL(string:"https://name:pw@station.example/news")!
        if (try? Data(contentsOf:secret)) == nil {display="Rejected"}
      }
    }
  }
}`
  await dropProject(page,{name:'Reader.zip',mimeType:'application/zip',buffer:Buffer.from(zipSync({'App.swift':strToU8(app)}))})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  const dialog=page.locator('.preview-request')
  const file=text=>dialog.locator('input').setInputFiles({name:'posts.txt',mimeType:'text/plain',buffer:Buffer.from(text)})
  assert.equal(await ui.getByText('Secondary').count(),0)
  const field=ui.getByRole('textbox',{name:'Search'})
  await field.fill('Shore')
  await see('Editing')
  await field.press('Enter')
  await see('Query Shore')
  await see('Blurred')
  await click('Prepare')
  await see('0 Suspended')
  assert.equal(await dialog.count(),0)
  await click('Cancel')
  await see('1 Cancelled')
  await click('Pause request')
  await file('Held')
  await see('1 Paused')
  await click('Resume')
  await see('2 200 Held')
  await click('Cancel live')
  await dialog.waitFor()
  await dialog.waitFor({state:'detached'})
  await see('3 Cancelled')
  await click('Bad address')
  await see('Rejected')
  await field.press('Meta+g')
  await dialog.locator('code').filter({hasText:dataURL}).waitFor()
  await dialog.getByText('Simulate offline').click()
  await see('Offline')
  await click('Read')
  await file('Picked from disk')
  await see('Picked from disk')
  assert.deepEqual(sent,[])
  assert.equal(await page.isVisible('#error'),false)
})
