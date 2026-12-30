import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {parseResponseSet,redactedAddress,responseLimit,responseSetLimit} from '../web/response-set.js'
import {extractArticle} from '../web/article.js'
import {playground,dropProject} from './playground.js'
import {zipSync,strToU8} from 'fflate'
import {responseSamples,sampleIndex} from '../response-samples.js'
import {missingConfig} from '../web/preview-config.js'

const address='https://data.example/posts?q=Swift'
const parse=(responses,options={})=>parseResponseSet(JSON.stringify({version:1,responses,...options}))
test('Offline query placeholders preserve paths, order, escaping, fragments and duplicate keys',()=>{
  const url=new URL('https://example.test/posts?app_%6Bey=a&tag=a+b&tag=a%20b&APIKey=2&token=3#ref')
  const expected='https://example.test/posts?app_%6Bey=REDACTED&tag=a+b&tag=a%20b&APIKey=REDACTED&token=REDACTED#ref'
  assert.equal(redactedAddress(url),expected)
  const responses={[expected]:{text:'yes'}}
  const options={unmatched:'offline',redactQueryCredentials:true}
  const data=parse(responses,options)
  assert.equal(data.has(url),true)
  assert.deepEqual(data.read(new URL(url.href.replace('a+b','a%20b'))),{status:0})
  assert.equal(data.has(new URL(url.href.replace('token=3','q=3'))),false)
  assert.equal(parse(responses).has(url),false)
  assert.throws(()=>parse(responses,{redactQueryCredentials:true}),/offline/)
  assert.throws(()=>parse({[url.href]:{text:'no'}},options),/REDACTED/)
})
test('Image fixtures share app art, reject paths and expose only the selected file to the worker',()=>{
  const url=new URL(address)
  const image='cover@3x.jpg'
  const file={name:image,source:'AQID',namespace:'Gallery'}
  const make=(name,files,unmatched='offline')=>parseResponseSet(JSON.stringify({
    version:1,unmatched,responses:{[address]:{image:name}},
  }),files)
  const data=make(image,[file,{...file,module:'Kit'},{name:'private.swift',source:'not an asset'}])
  assert.deepEqual(data.images,[{name:image,source:'AQID'}])
  data.read(url).bytes[0]=99
  assert.deepEqual([...data.read(url).bytes],[1,2,3])
  for(const name of ['../cover.png','a/b.png','a\\b.jpg','file.swift','photo.pdf','.hidden.png'])
    assert.throws(()=>make(name,[file]),/filename/)
  for(const files of [[],[file,file],[{...file,module:'Lib'}]])assert.throws(()=>make(image,files),/one app image/)
  assert.throws(()=>make(image,[file],'prompt'),/offline/)
  assert.deepEqual(make(image).read(url),{status:0})
})
test('The sample index offers distinct choices only for intentional variants of an exact URL',async()=>{
  const samples=await sampleIndex()
  assert.equal(samples.length,responseSamples.length)
  const known=new Map()
  assert.equal(new Set(samples.map(s=>s.label)).size,samples.length)
  for(const {id,addresses,family} of samples){
    const source=await readFile('docs/'+id+'.responses.json','utf8')
    const data=parseResponseSet(source)
    assert.equal(data.count,addresses.length)
    for(const address of addresses){
      assert.equal(data.has(new URL(address)),true)
      if(known.has(address))assert(family && known.get(address)===family,'Ambiguous sample for '+address)
      known.set(address,family)
    }
  }
})
test('Only offline sets can fill a missing configuration before launch',async()=>{
  const response={[address]:{text:'demo'}}
  const config=previewDefaults=>parse(response,{unmatched:'offline',previewDefaults})
  const values={TITLE:'<&></string>'}
  assert.throws(()=>parse(response,{previewDefaults:{'Stub.plist':values}}),/offline/)
  for(const name of ['../Stub.plist','Info.plist','path/Stub.plist','Stub.swift','x\0.plist','PocketActivities.plist'])
    assert.throws(()=>config({[name]:values}),/property list/)
  for(const value of [false,'bad\0','a'.repeat(513),{url:address}])
    assert.throws(()=>config({'Stub.plist':{key:value}}),/short string/)
  const [[name,xml]]=config({'Stub.plist':values}).bundleDefaults
  assert.equal(name,'Stub.plist')
  assert(xml.includes('<key>TITLE</key><string>&lt;&amp;&gt;&lt;/string&gt;</string>'))
  const samples=await sampleIndex()
  const path={name:'Data.swift',source:'Bundle.main.path(forResource:"WordsAPI-Info",ofType:"plist")'}
  const service={name:'Service.swift',source:'let url = "https://wordsapiv1.p.rapidapi.com/words/"'}
  assert.equal(missingConfig([path,service],samples)?.id,'Words')
  for(const files of [[path],[service],[path,{...service,module:'Library'}],
    [path,{...service,source:service.source.replace('.com/','.com.example/')}],
    [path,service,{name:'WordsAPI-Info.plist'}]]){
    assert.equal(missingConfig(files,samples),undefined)
  }
})
test('Response sets match exact URLs, preserve status and provide independent transfer buffers',async()=>{
  const entries=parse({
    [address]:{json:{message:'你好'},status:201},
    'https://data.example/pic':{base64:'AAEC/w=='},
    'https://data.example/error':{text:'Try again',status:503},
  })
  assert.equal(entries.count,3)
  for(let i=0;i<2;i++){
    const {bytes,status}=entries.read(new URL(address))
    assert.equal(status,201)
    assert.deepEqual(JSON.parse(new TextDecoder().decode(bytes)),{message:'你好'})
    structuredClone(bytes,{transfer:[bytes.buffer]})
    assert.equal(bytes.length,0)
  }
  assert.equal(entries.read(new URL(address.replace('Swift','swift'))),undefined)
  assert.equal(entries.read(new URL(address+'&more=1')),undefined)
  assert.equal(entries.read(new URL(address.replace('data.example','other.example'))),undefined)
  assert.deepEqual([...entries.read(new URL('https://data.example/pic')).bytes],[0,1,2,255])
  assert.equal(entries.read(new URL('https://data.example/error')).status,503)
  const feed=parseResponseSet(await readFile('docs/Ember.responses.json','utf8'))
  assert.equal(feed.read(new URL('https://offline.example/')).status,0)
  const html=feed.read(new URL('https://preview.example/blog'))
  assert.equal(extractArticle(new TextDecoder().decode(html.bytes)).replace(/\s+/g,' ').trim(),'Reader mode Offline article for the preview.')
})
test('Invalid or large fixtures cannot request a URL, grant network access or silently replace the map',()=>{
  for(const text of ['{}','not JSON','null','{"version":2,"responses":{}}'])assert.throws(()=>parseResponseSet(text))
  for(const url of ['invalid','data:text/plain,hi','file:///tmp/test','https://user@data.example','https://u:p@data.example'])
    assert.throws(()=>parse({[url]:{text:'hi'}}))
  for(const item of [{json:1,text:'one'},{text:7},{base64:'???'},{text:'',status:999},{status:0},{file:'test.json'}])
    assert.throws(()=>parse({[address]:item}))
  assert.throws(()=>parse({[address]:{text:'ok'}},{unmatched:'fetch'}))
  assert.throws(()=>parse({[address]:{json:1},[address.replace('example/','example:443/')]:{text:'other'}}))
  assert.throws(()=>parse(Object.fromEntries(Array.from({length:129},(_,i)=>[address+i,{text:''}]))))
  assert.throws(()=>parse({[address]:{text:'水'.repeat(Math.ceil(responseLimit/3)+1)}}),/2 MiB/)
  assert.throws(()=>parseResponseSet(' '.repeat(responseSetLimit+1)),/8 MiB/)
})

test('A user-picked response set is scoped to the running app, even for allowlisted sites', {timeout:90000},async t=>{
  const {page,origin,see,click,ready}=await playground(t,{requestOrigins:'https://data.example'})
  let network=0
  await page.route('https://data.example/**',route=>{network++;return route.abort()})
  await page.goto(origin)
  await see('750 ml')
  const app=String.raw`import SwiftUI
import Security
import WebKit
@main struct Fixture:App {var body:some Scene{WindowGroup{Screen()}}}
struct Screen:View{
  @State var status="Idle"
  @State var attempts=0
  var body:some View{
    VStack{
      Text(status)
      Text("Keychain \(SecItemAdd([kSecClass:kSecClassGenericPassword],nil) == errSecNotAvailable ? "unavailable":"unexpected")")
      Button("Fetch"){
        Task{
          do{
            let url=URL(string:"https://data.example/posts?q=Swift")!
            let (data,response)=try await URLSession.shared.data(from:url)
            attempts+=1
            status="\(attempts) · \((response as? HTTPURLResponse)?.statusCode ?? 0) · \(String(decoding:data,as:UTF8.self))"
          }catch{status="Offline"}
        }
      }
    }
  }
}`
  await dropProject(page,{name:'Reader.zip',mimeType:'application/zip',buffer:Buffer.from(zipSync({'App.swift':strToU8(app)}))})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await see('Keychain unavailable')
  const dialog=page.locator('.preview-request')
  const file=responses=>dialog.locator('input').setInputFiles({name:'posts.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({version:1,responses}))})
  await click('Fetch')
  await dialog.getByLabel('Local data',{exact:true}).selectOption('set')
  await file({'https://data.example/other':{json:null}})
  await dialog.getByText(/no entry for the current URL/).waitFor()
  await file({[address]:{text:'Sample',status:201}})
  await see('1 · 201 · Sample')
  await click('Fetch')
  await see('2 · 201 · Sample')
  await page.click('#restart')
  await ready()
  await click('Fetch')
  await dialog.getByText('Offline for this run').click()
  await see('Offline')
  // A conventional resource name is only an offer, even if its policy
  // sends unmatched requests offline. The app cannot activate a response set.
  const pack=JSON.stringify({version:1,unmatched:'offline',responses:{[address]:{text:'Packaged'}}})
  await dropProject(page,{name:'WithData.zip',mimeType:'application/zip',buffer:Buffer.from(zipSync({
    'Main.swift':strToU8(app),'PocketSwift.responses.json':strToU8(pack),
  }))})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await click('Fetch')
  const use=dialog.getByRole('button',{name:'Use PocketSwift.responses.json'})
  await use.waitFor()
  assert.equal(await dialog.locator('.sample-response').count(),1)
  await dialog.getByLabel('Local data',{exact:true}).selectOption('set')
  await dialog.locator('input').setInputFiles({name:'other.json',mimeType:'application/json',
    buffer:Buffer.from(pack.replace('q=Swift','q=SwiftPlus'))})
  await dialog.getByText(/no entry for the current URL/).waitFor()
  await use.click()
  await see('1 · 200 · Packaged')
  await click('Fetch')
  await see('2 · 200 · Packaged')
  await page.click('#restart')
  await ready()
  await click('Fetch')
  await use.waitFor()
  await dialog.getByText('Offline for this run').click()
  await see('Offline')
  assert.equal(network,0)
})
