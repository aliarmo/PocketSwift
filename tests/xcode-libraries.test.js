import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {strToU8,zipSync} from 'fflate'
import {playground,dropProject} from './playground.js'
import {importProject,xcodeArchive} from '../web/files.js'
import {loadProject} from '../offline.js'
import {libraryPlan} from '../web/modules.js'
import {readDataModel} from '../web/data-model.js'

// One target is linked by its product reference, one via a build dependency.
// Groups, shared sources and build phases deliberately occur out of order.
const project=`{rootObject=root;objects={
 root={isa=PBXProject;mainGroup=g;targets=(app,unused,facade,core,);};
 g={isa=PBXGroup;children=(a,b,c,d,shared,product,skipped,);};
 a={isa=PBXFileReference;path=Main.swift;};
 b={isa=PBXFileReference;path=Feature.swift;};
 c={isa=PBXFileReference;path=Engine.swift;};
 d={isa=PBXFileReference;path=Unused.swift;};
 shared={isa=PBXFileReference;path=Shared.swift;};
 product={isa=PBXFileReference;path=Some.framework;sourceTree=BUILT_PRODUCTS_DIR;};
 skipped={isa=PBXFileReference;path=TV.swift;};
 app={isa=PBXNativeTarget;productType=com.apple.product-type.application;name=Demo;
    buildPhases=(appFiles,link,script,);};
 link={isa=PBXFrameworksBuildPhase;files=(p,notLinked,);};
 p={isa=PBXBuildFile;fileRef=product;};
 notLinked={isa=PBXBuildFile;fileRef=other;platformFilter=macos;};
 script={isa=PBXShellScriptBuildPhase;files=(f,);shellScript="exit 99";};
 appFiles={isa=PBXSourcesBuildPhase;files=(i,h,);};
 facade={isa=PBXNativeTarget;productType=com.apple.product-type.framework;name="Some";
    productReference=product;buildConfigurationList=cfg;buildPhases=(facadeFiles,);dependencies=(dep,);};
 cfg={buildConfigurations=(debug,);};
 debug={name=Debug;buildSettings={PRODUCT_MODULE_NAME=Feature;};};
 dep={isa=PBXTargetDependency;target=core;};
 facadeFiles={isa=PBXSourcesBuildPhase;files=(j,tv,);};
 core={isa=PBXNativeTarget;productType=com.apple.product-type.library.static;name="Price Kit";
    buildConfigurationList=cfg2;buildPhases=(coreFiles,);dependencies=();};
 cfg2={buildConfigurations=(dbg,);};
 dbg={name=Debug;buildSettings={PRODUCT_NAME="$(TARGET_NAME:c99extidentifier)";};};
 coreFiles={isa=PBXSourcesBuildPhase;files=(k,h,);};
 unused={isa=PBXNativeTarget;productType=com.apple.product-type.framework;productReference=other;
    name=Unused;buildPhases=(unrelated,);};
 unrelated={isa=PBXSourcesBuildPhase;files=(f,);};
 i={fileRef=a;};j={fileRef=b;};k={fileRef=c;};f={fileRef=d;};h={fileRef=shared;};
 tv={fileRef=skipped;platformFilters=(tvos,);};
 back={isa=PBXTargetDependency;target=facade;};
};}`
function archive(pbx=project){
  const input={
    'Demo.xcodeproj/project.pbxproj':pbx,
    'Main.swift':`import SwiftUI
import Feature
@main struct Demo: App {
  var body:some Scene {WindowGroup{Main()}}
}
struct Main:View {
  @State var count=0
  var body:some View{
    VStack {
      Text(digest())
      Text(marker+" "+String(saved()+count))
      Button("Save"){save();count=1}
    }
  }
}`,
    'Feature.swift':`import Price_Kit
public func digest()->String { hex() }
public func saved()->Int { readCount() }
public func save(){ writeCount() }`,
    'Engine.swift':`import Foundation
import CryptoKit
public func hex()->String {
  SHA256.hash(data:Data(marker.utf8)).map{String(format:"%02x",$0)}.joined()
}
public func readCount()->Int{UserDefaults.standard.integer(forKey:"views")}
public func writeCount(){UserDefaults.standard.set(1,forKey:"views")}`,
    'Shared.swift':'let marker="shared-value"',
    'TV.swift':'#error("tv only")',
    'Unused.swift':'#error("unlinked")',
    'Some.framework/Imported.swift':'#error("binary framework")',
  }
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(input).map(([name,value])=>[name,strToU8(value)]))))
}
const imported=buffer=>importProject([new File([buffer],'Source.zip')])
const paths=files=>files.map(({name,module})=>(module??'App')+'/'+name).sort()
test('Xcode app includes only reachable source libraries and preserves shared membership on export',async t=>{
  const bytes=archive(),files=await imported(bytes)
  assert.deepEqual(paths(files),['App/Main.swift','App/Shared.swift','Feature/Feature.swift','Price_Kit/Engine.swift','Price_Kit/Shared.swift'])
  assert.deepEqual(libraryPlan(files).map(m=>[m.name,m.dependencies]),[['Price_Kit',[]],['Feature',['Price_Kit']]])
  const root=await mkdtemp(join(tmpdir(),'linked-targets-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await writeFile(join(root,'Source.zip'),bytes)
  assert.deepEqual(paths(await loadProject(join(root,'Source.zip'))),paths(files))
  const exported=xcodeArchive(files,await readFile('web/project.pbxproj','utf8'))
  assert.deepEqual(paths(await imported(exported)),paths(files))
})
test('Xcode source module names are literal and the project dependency graph is acyclic',async()=>{
  await assert.rejects(imported(archive(project.replace('dependencies=()','dependencies=(back,)'))),/Circular Xcode/)
  await assert.rejects(imported(archive(project.replace('PRODUCT_MODULE_NAME=Feature','PRODUCT_MODULE_NAME="$(SHELL)"'))),/module name/)
  await assert.rejects(imported(archive(project.replace('PRODUCT_MODULE_NAME=Feature','PRODUCT_MODULE_NAME=SwiftUI'))),/module name/)
  const model=name=>readDataModel({name:'Demo.xcdatamodel',source:'<model type="com.apple.IDECoreDataModeler.DataModel"><entity name="Row" representedClassName="'+name+'"/></model>'})
  assert.equal(model('Store.Row').entities[0].cls,'Row')
  for(const name of ['Store.Row.Field','Foo().Row','A...Row'])assert.throws(()=>model(name),/identifier/)
})
test('Unmodified framework sources share app preferences and can derive stable IDs in a worker',{timeout:100000},async t=>{
  const {page,origin,see,click,ready}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Demo.zip',mimeType:'application/zip',buffer:archive()})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  const expected=createHash('sha256').update('shared-value').digest('hex')
  await see(expected)
  await see('shared-value 0')
  await click('Save')
  await see('shared-value 2')
  await page.click('#restart')
  await ready()
  await see('shared-value 1')
  await see(expected)
})
