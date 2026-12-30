import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {zipSync,strToU8} from 'fflate'
import {playground,dropProject} from './playground.js'
import {importProject,xcodeArchive} from '../web/files.js'
import {loadProject} from '../offline.js'
import {libraryPlan} from '../web/modules.js'
import {fileLabel} from '../web/project.js'
import {packageSource,fetchPackages} from '../package-source.js'
import {localResponse} from '../web/requests.js'

const zip=files=>Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([path,text])=>[path,strToU8(text)]))))
const a='a'.repeat(40),b='b'.repeat(40)
test('Download transport receives one pinned public URL, no credentials, and enforces the remaining byte budget',async()=>{
  const input={repo:'author/BadgeKit',revision:a}
  const archive=zip({'BadgeKit/Package.swift':'import PackageDescription'})
  let requests=0
  const transport=async(url,options)=>{
    requests++
    assert.equal(url,'https://codeload.github.com/author/BadgeKit/zip/'+a)
    assert.equal(options.method,'GET')
    assert.equal(options.redirect,'error')
    assert.equal(options.credentials,'omit')
    assert.deepEqual(options.headers,{Accept:'application/zip'})
    assert(options.signal instanceof AbortSignal)
    return new Response(archive)
  }
  for(const repo of ['other.example.org/a/b','a/..','author/BadgeKit?x','http://localhost:7777','a/b#c']){
    await assert.rejects(packageSource({...input,repo},{transport}),/public GitHub/)
  }
  for(const revision of [undefined,'main',a.slice(1),a+'/b']){
    await assert.rejects(packageSource({...input,revision},{transport}),/full pinned revision/)
  }
  await assert.rejects(packageSource(input,{transport,bytes:0}),/32 MiB/)
  await assert.rejects(fetchPackages([input],{bytes:320,remaining:0}),/24 public packages/)
  assert.equal(requests,0)
  assert.deepEqual(await packageSource(input,{transport,bytes:archive.length}),archive)
  await assert.rejects(packageSource(input,{transport,bytes:archive.length-1}),/32 MiB/)
  assert.equal(requests,2)
  await assert.rejects(packageSource(input,{transport:async()=>new Response(archive,{headers:{'content-length':'1000000'}}),bytes:512}),/32 MiB/)
  for(const response of [new Response('missing',{status:404}),new Response('invalid'),Response.redirect('https://github.com/')]){
    await assert.rejects(packageSource(input,{transport:async()=>response}),/Could not download/)
  }
  const cancel=new AbortController()
  cancel.abort(new Error('cancelled import'))
  await assert.rejects(packageSource(input,{signal:cancel.signal,transport:async(_,options)=>options.signal.throwIfAborted()}),/cancelled import/)
})

test('Local responses match a single bundled resource, prefer the app and decode image data',()=>{
  const url=new URL('https://example.test/data/quick%20look.json?language=en')
  const app={name:'quick look.json',source:'["树"]'}
  const module={...app,module:'PreviewData',source:'[]'}
  const local=localResponse(url,[module,app])
  assert.equal(local.label,app.name)
  assert.equal(new TextDecoder().decode(local.read()),app.source)
  assert.equal(localResponse(url,[module]).label,'PreviewData/'+app.name)
  assert.equal(localResponse(url,[module,{...module,module:'Utilities'}]),undefined)
  assert.equal(localResponse(url,[app,{...app,source:'[]'}]),undefined)
  assert.equal(localResponse(new URL('https://example.test/test.swift'),[{name:'test.swift',source:'Text("input")'}]),undefined)
  assert.equal(localResponse(new URL('https://example.test/wrong%zz.json'),[app]),undefined)
  assert.equal(localResponse(new URL('https://example.test/%2Fquick%20look.json'),[app]),undefined)
  assert.deepEqual(localResponse(new URL('https://example.test/cover.jpg'),[{name:'cover.jpg',source:'/9j/'}]).read(),Uint8Array.of(255,216,255))
})
const one='https://github.com/local-fixtures/sample-design.git'
const two='https://github.com/local-fixtures/number-helper'
const pin=(location,revision)=>({location,state:{revision}})
const lock={version:3,pins:[pin(one,a),pin(two,b)]}
const main=`import SwiftUI
import Display
@main struct Sample:App{var body:some Scene{WindowGroup{Content()}}}
struct Content:View{
  @State var amount=5
  var body:some View{Badge(n:amount) {amount+=1}}
}`
const manifest=`import PackageDescription
let package=Package(name:"App",dependencies:[.package(url:"`+one+`",from:"1.0.0")],
 targets:[.executableTarget(name:"Main",dependencies:[.product(name:"DesignKit",package:"sample-design")])])`
const project=record=>zip({
  'App/Package.swift':manifest,
  'App/Sources/Main/Main.swift':main,
  'App/Package.resolved':JSON.stringify(record),
})
const checkout=(rev=a)=>zip({
 ['sample-design-'+rev+'/Package.swift']:`import PackageDescription
fatalError("Do not run third-party manifests")
let package=Package(name:"Design",products:[.library(name:"DesignKit",targets:["Display"])],
 dependencies:[.package(url:"`+two+`",from:"1.0.0")],
 targets:[.target(name:"Display",dependencies:[.product(name:"Core",package:"number-helper")]),
 .executableTarget(name:"PreviewTool")])`,
 ['sample-design-'+rev+'/LICENSE.md']:'Sample design license\n',
 ['sample-design-'+rev+'/Example/Example.xcodeproj/project.pbxproj']:'Not the selected app',
 ['sample-design-'+rev+'/Sources/PreviewTool/main.swift']:'#error("unused")',
 ['sample-design-'+rev+'/Sources/Display/Badge.swift']:`import SwiftUI
import Counter
public struct Badge:View {
  public let n:Int
  public let change:()->Void
  public init(n:Int,change:@escaping ()->Void){self.n=n;self.change=change}
  public var body:some View{Button("Score "+n.text,action:change)}
}`,
})
const helper=zip({
 ['number-helper-'+b+'/Package.swift']:`let package=Package(name:"CounterKit",products:[.library(name:"Core",targets:["Counter"])],
 targets:[.target(name:"Counter")])`,
 ['number-helper-'+b+'/LICENSE.txt']:'Number license\n',
 ['number-helper-'+b+'/Sources/Counter/Label.swift']:'extension Int{public var text:String{String(self*2)}}',
 ['number-helper-'+b+'/Sources/Counter/Other.swift']:'import SwiftUI\npublic struct Helper: View { public var body:some View{Text("Unused")} }',
 ['number-helper-'+b+'/Sources/Counter/native.a']:'unused',
})
const archives=[project(lock),checkout(),helper]
const files=items=>items.map((buffer,i)=>new File([buffer],i+'.zip'))
const signature=items=>items.map(item=>[fileLabel(item),item.source]).sort()

test('Transitive, pinned GitHub checkouts follow product names, keep licenses and omit example apps',async t=>{
  const selected=await importProject(files([helper,project(lock),checkout()]))
  assert.deepEqual(selected.map(fileLabel).sort(),['Counter/LICENSE-Counter.txt','Counter/Label.swift',
    'Counter/Other.swift','Display/Badge.swift','Display/LICENSE-Display.txt','Main.swift'])
  assert.deepEqual(libraryPlan(selected).map(lib=>[lib.name,lib.dependencies]),[['Counter',[]],['Display',['Counter']]])
  const dir=await mkdtemp(join(tmpdir(),'pocket-fixtures-'))
  t.after(()=>rm(dir,{force:true,recursive:true}))
  const paths=await Promise.all(archives.map(async (bytes,i)=>{
    const path=join(dir,i+'.zip')
    await writeFile(path,bytes)
    return path
  }))
  assert.deepEqual(signature(await loadProject(paths[0],undefined,paths.slice(1))),signature(selected))
  const reopened=await importProject(files([xcodeArchive(selected,await readFile('web/project.pbxproj','utf8'))]))
  assert.deepEqual(signature(reopened),signature(selected))
})

test('A wrong, duplicate or unrelated checkout cannot register an imported product',async()=>{
  await assert.rejects(importProject(files([project(lock),checkout(b)])),/Wrong revision.*sample-design/)
  await assert.rejects(importProject(files([project(lock),checkout(),checkout()])),/Duplicate project metadata/)
  for(const pins of [[pin(one,a),pin(one,a)],[],[pin('https://github.com/another/sample-design',a)]]){
    const selected=await importProject(files([project({pins}),checkout()]))
    assert.deepEqual(selected.map(fileLabel),['Main.swift'])
  }
  const selected=await importProject(files([project(lock),helper]))
  assert.deepEqual(selected.map(fileLabel),['Main.swift'])
})

test('An Xcode target only uses checkouts from its own Package.resolved',async()=>{
  const makeApp=(folder,locked)=>({
    [folder+'/Project.xcodeproj/project.pbxproj']:`{rootObject=P;objects={
      P={isa=PBXProject;mainGroup=G;targets=(T);packageReferences=(Remote);};
      G={isa=PBXGroup;children=(S);};
      S={isa=PBXFileSystemSynchronizedRootGroup;path=Sources;};
      T={isa=PBXNativeTarget;name=`+folder+`;productType=com.apple.product-type.application;fileSystemSynchronizedGroups=(S);packageProductDependencies=(D);};
      D={isa=XCSwiftPackageProductDependency;productName=DesignKit;package=Remote;};
      Remote={isa=XCRemoteSwiftPackageReference;repositoryURL="`+one+`";};
    };}`,
    [folder+'/Sources/App.swift']:main,
    [folder+'/Project.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved']:JSON.stringify(locked),
  })
  const app=zip({...makeApp('One',lock),...makeApp('Two',{pins:[]})})
  const selected=await importProject(files([app,checkout(),helper]),'One')
  assert.equal(selected.filter(f=>f.module==='Display').length,2)
  const second=await importProject(files([app,checkout(),helper]),'Two')
  assert.deepEqual(second.map(fileLabel),['App.swift'])
})

test('Multiple ZIPs dropped in a browser compile and execute offline without evaluating a manifest',async t=>{
  const {page,origin,see,click,ready}=await playground(t)
  const requests=[]
  await page.context().route(/^https:\/\//,route=>{requests.push(route.request().url());return route.abort()})
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,archives.map((buffer,i)=>({name:i+'.zip',mimeType:'application/zip',buffer})))
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run'||!document.querySelector('#error').hidden)
  assert.equal(await page.isVisible('#error'),false,await page.innerText('#error'))
  await page.click('#run')
  await ready()
  await click('Score 10')
  await see('Score 12')
  assert.deepEqual(requests,[])
})

test('Public checkout selection follows reachable products in rounds and validates every archive root',async()=>{
  const unused=pin('https://github.com/unused/example','c'.repeat(40))
  const inputs=files([project({pins:[...lock.pins,unused]})])
  const rounds=[]
  const selected=await importProject(inputs,undefined,async(missing,{remaining,bytes})=>{
    assert.equal(missing.length,1)
    rounds.push([missing[0],remaining,bytes])
    return files([missing[0].revision===a?checkout():helper])
  })
  assert.deepEqual(rounds.map(r=>r[0].products),[['DesignKit'],['Core']])
  assert.deepEqual(rounds.map(r=>r[0].revision),[a,b])
  assert.equal(rounds[0][1]-rounds[1][1],1)
  assert.equal(rounds[0][2]-rounds[1][2],checkout().length)
  assert.deepEqual(signature(selected),signature(await importProject(files(archives))))
  const offered=async()=>files([checkout(b)])
  await assert.rejects(importProject(inputs,undefined,offered),/Unexpected checkout root/)
  const wrong=zip({
    ['sample-design-'+a+'/Package.swift']:'let package=Package(name:"One")',
    'App/Sources/Main/Extra.swift':'#error("not a dependency")',
  })
  await assert.rejects(importProject(inputs,undefined,async()=>files([wrong])),/one .*root/)
  for(const pins of [[],[pin(one,'main')],[pin(one,a),pin(one,a)],[pin('https://user@github.com/local-fixtures/sample-design',a)]]){
    await importProject(files([project({pins})]),undefined,()=>assert.fail('Invalid pin requested'))
  }
})

test('Only an explicit click selects a public ZIP, errors can be retried, and skipping remains offline',{timeout:90000},async t=>{
  const {page,origin,see,click,ready}=await playground(t)
  const calls=[]
  await page.route(origin+'/package-source',async route=>{
    const req=route.request()
    assert.equal(req.method(),'POST')
    const data=req.postDataJSON()
    calls.push(data)
    if(calls.length===1)return route.fulfill({status:400,body:'Unavailable for test'})
    const body=data.revision===a?checkout():helper
    return route.fulfill({contentType:'application/zip',body})
  })
  const open=async()=>{
    await dropProject(page,{name:'App.zip',mimeType:'application/zip',buffer:project(lock)})
    await page.locator('#sourcePins').getByText('local-fixtures/sample-design',{exact:true}).waitFor()
  }
  await page.goto(origin)
  await see('750 ml')
  await open()
  assert.equal(calls.length,0)
  await page.keyboard.press('Escape')
  await page.locator('#projectIssue').waitFor()
  assert.equal(calls.length,0)
  await open()
  await page.click('#downloadPackages')
  await page.getByText('Unavailable for test').waitFor()
  assert.equal(calls.length,1)
  await page.click('#downloadPackages')
  await page.locator('#sourcePins').getByText('local-fixtures/number-helper',{exact:true}).waitFor()
  assert.equal(calls.length,2)
  await page.click('#downloadPackages')
  await page.locator('#packageSources').waitFor({state:'hidden'})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run'&&document.querySelector('#projectIssue').hidden)
  assert.deepEqual(calls.map(d=>d.revision),[a,a,b])
  assert.deepEqual(calls.map(d=>d.repo),['local-fixtures/sample-design','local-fixtures/sample-design','local-fixtures/number-helper'])
  for(const call of calls)assert.deepEqual(Object.keys(call).sort(),['bytes','repo','revision'])
  await page.click('#run')
  await ready()
  await click('Score 10')
  await see('Score 12')
})
