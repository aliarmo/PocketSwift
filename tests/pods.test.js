import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {zipSync,strToU8} from 'fflate'
import {importProject} from '../web/files.js'
import {droppedFiles} from '../web/drop.js'
import {loadProject} from '../offline.js'
import {projectLoader} from '../web/imports.js'
import {localRenderers} from '../web/platform.js'
import {inspectProject} from '../web/compatibility.js'

const application=`{rootObject=root;objects={
  root={isa=PBXProject;mainGroup=group;targets=(mobile,);};
  group={isa=PBXGroup;children=(app,config,);};
  app={isa=PBXFileReference;path=Main.swift;};
  config={isa=PBXFileReference;path="Pods/Target Support Files/Pods-Mobile/Pods-Mobile.debug.xcconfig";};
  configs={buildConfigurations=(debug,);};
  debug={name=Debug;baseConfigurationReference=config;};
  mobile={isa=PBXNativeTarget;name=Mobile;productType=com.apple.product-type.application;
    buildConfigurationList=configs;buildPhases=(phase,);};
  phase={isa=PBXSourcesBuildPhase;files=(file,);};
  file={isa=PBXBuildFile;fileRef=app;};
};}`
const pods=`{rootObject=root;objects={
  root={isa=PBXProject;mainGroup=group;targets=(aggregate,lib,core,test,);};
  group={isa=PBXGroup;children=(a,b,c,d,);};
  a={isa=PBXFileReference;path="my-lib/Sources/Value.swift";};
  b={isa=PBXFileReference;path="Core/Value.swift";};
  c={isa=PBXFileReference;path="Unused/Other.swift";};
  d={isa=PBXFileReference;path="Core/Watch.swift";};
  aggregate={isa=PBXAggregateTarget;name=Pods-Mobile;dependencies=(dep,);};
  dep={isa=PBXTargetDependency;target=lib;};
  transitive={isa=PBXTargetDependency;target=core;};
  lib={isa=PBXNativeTarget;name=my-lib;productType=com.apple.product-type.framework;
    dependencies=(transitive,);buildConfigurationList=configs;buildPhases=(source,script,);};
  configs={buildConfigurations=(debug,);};
  debug={name=Debug;buildSettings={PRODUCT_MODULE_NAME=MyLib;};};
  source={isa=PBXSourcesBuildPhase;files=(one,);};
  script={isa=PBXShellScriptBuildPhase;files=(three,);shellScript="do not run";};
  one={isa=PBXBuildFile;fileRef=a;};
  core={isa=PBXNativeTarget;name=Core;productType=com.apple.product-type.library.static;buildPhases=(source2,);};
  source2={isa=PBXSourcesBuildPhase;files=(two,watch,);};
  two={isa=PBXBuildFile;fileRef=b;};
  watch={isa=PBXBuildFile;fileRef=d;platformFilter=watchos;};
  test={isa=PBXNativeTarget;name=Unused;productType=com.apple.product-type.framework;buildPhases=(source3,);};
  source3={isa=PBXSourcesBuildPhase;files=(three,);};
  three={isa=PBXBuildFile;fileRef=c;};
};}`
const lock='PODS:\n  - my-lib (1.0):\n    - Core (= 1.1)\n  - Core/Sub (1.1)\n  - Unused (2.0)\n'
const pbx='Pods/Pods.xcodeproj/project.pbxproj'
const files={
  'App.xcodeproj/project.pbxproj':application,'Main.swift':'import MyLib',
  [pbx]:pods,'Podfile.lock':lock,'Pods/Manifest.lock':lock,
  'Pods/my-lib/Sources/Value.swift':'import Core','Pods/Core/Value.swift':'public struct Value {}',
  'Pods/Core/LICENSE':'A notice','Pods/my-lib/NOTICE.md':'Second notice',
  'Pods/Unused/Other.swift':'excluded','Pods/Core/Watch.swift':'excluded',
  'Pods/Core/NotInBuildPhase.swift':'excluded','Podfile':'excluded',
  'Pods/my-lib/Config.json':'excluded','Pods/test.xcodeproj/project.pbxproj':'excluded',
}
const archive=items=>importProject([new File([zipSync(Object.fromEntries(
  Object.entries(items).map(([name,text])=>['Zip root/'+name,strToU8(text)])
))],'Repo.zip')])
const signature=items=>items.map(({name,source,module})=>[module??'',name,source].join('|')).sort()

test('Vendored Swift pods follow target membership and transitive links for ZIP, CLI and dropped folders',async t=>{
  const expected=['Core|LICENSE-Core.txt|A notice','Core|Value.swift|public struct Value {}',
    'MyLib|NOTICE-MyLib.txt|Second notice','MyLib|Value.swift|import Core','|Main.swift|import MyLib']
  const dir=await mkdtemp(join(tmpdir(),'pods-source-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const loader=projectLoader()
  const tree={}
  for(const [path,source] of Object.entries(files)){
    const file=join(dir,path)
    await mkdir(dirname(file),{recursive:true})
    await writeFile(file,source)
    await loader.file(path,source==='excluded'?32*1024*1024:source.length,()=>{
      assert.notEqual(source,'excluded')
      return strToU8(source)
    })
    const parts=path.split('/'),leaf=parts.pop()
    let obj=tree
    for(const folder of parts)obj=obj[folder]??={}
    obj[leaf]=source
  }
  const directory=(name,tree)=>({name,isDirectory:true,createReader(){
    const entries=Object.entries(tree).sort(([a])=>a==='Pods'?-1:1).map(([key,value])=>
      typeof value==='object'?directory(key,value):{name:key,isFile:true,file:done=>done(new File([value],key))})
    return {readEntries:done=>done(entries.splice(0,1))}
  }})
  const drop=await droppedFiles({items:[{kind:'file',webkitGetAsEntry:()=>directory('Root',tree)}]})
  for(const result of [await loader.finish(),await archive(files),await loadProject(dir),await importProject(drop)]){
    assert.deepEqual(signature(result),expected)
    assert.equal(inspectProject(result).missing.length,0)
  }
})

test('Detached, unpinned, stale and incomplete Pods trees never enter the app module',async()=>{
  const detached=await archive({...files,'App.xcodeproj/project.pbxproj':application.replace('baseConfigurationReference=config;','')})
  assert.deepEqual(signature(detached),['|Main.swift|import MyLib'])
  await assert.rejects(archive({...files,'Pods/Manifest.lock':lock.replace('1.0','1.2')}),/matching Podfile/)
  const unpinned=lock.replace('  - Core/Sub (1.1)\n','')
  await assert.rejects(archive({...files,'Podfile.lock':unpinned,'Pods/Manifest.lock':unpinned}),/entry for Core/)
  const incomplete={...files}
  delete incomplete['Pods/Core/Value.swift']
  await assert.rejects(archive(incomplete),/Incomplete Pods/)
  await assert.rejects(archive({...files,[pbx]:pods.replace('Core/Value.swift','../Main.swift')}),/inside Core/)
  await assert.rejects(archive({...files,[pbx]:pods.replace('PRODUCT_MODULE_NAME=MyLib','PRODUCT_MODULE_NAME=SwiftUI')}),/module name/)
})

test('A module name alone does not activate a vendor renderer',()=>{
  const files=[{name:'Lottie.swift',source:'struct Lottie {}',module:'Lottie'},
    {name:'PieChartView.swift',source:'struct MyChart {}',module:'Charts'}]
  assert.deepEqual([...localRenderers(files)],[])
  assert.equal(inspectProject([{name:'App.swift',source:'import Lottie'}]).missing[0].name,'Lottie')
})
