import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CompiledModules, dependencyPlan } from '../module-cache.js'
import { compile, moduleCacheStats } from '../compiler.js'

test('The build plan uses translated imports and preserves visibility for conditional modules',()=>{
  const modules=new Map(['Shim','Model','Feed','Screen','Other'].map((n,i)=>[n,i]))
  const sources=new Map([
    ['Shim',[['Shim.swift','struct Shared{}']]],
    ['Model',[['Model.swift','@testable import Shim']]],
    ['Feed',[['Feed.swift','import struct Model.Post\nlet t="import Other"']]],
    ['Screen',[['First.swift','@_exported import Feed'],['Second.swift','import Model; import Feed']]],
    ['Other',[['Other.swift','/* import Feed */ // import Shim']]],
  ])
  assert.deepEqual([...dependencyPlan(modules,sources)],[
    ['Shim',[]],['Model',['Shim']],['Feed',['Model']],['Screen',['Feed','Model']],['Other',[]],
  ])
  sources.get('Screen').push(['Missing.swift','#if canImport(OptionalKit)\nimport OptionalKit\n#endif'])
  assert.deepEqual([...dependencyPlan(modules,sources)],[
    ['Shim',[]],['Model',['Shim']],['Feed',['Model']],['Screen',['Feed']],['Other',['Screen']],
  ])
  assert.throws(()=>dependencyPlan(new Map([['../escape',1]]),sources),/Invalid library name/)
})

test('An edit invalidates the transitive users of a Swift module and keeps sibling binaries',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pocket-dag-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const cache=new CompiledModules()
  const modules=new Map(['Core','Storage','Independent','UI','Menu'].map((name,i)=>[name,i]))
  const run=async (source,expect)=>{
    const sources=new Map([
      ['Core',[['Model.swift',source]]],
      ['Storage',[['Read.swift','import Core']]],
      ['Independent',[['Icon.swift','public struct Icon {}']]],
      ['UI',[['UI.swift','import Storage']]],
      ['Menu',[['Contents.swift','import Independent']]],
    ])
    const save=await cache.stage(root,modules,sources,'bridge')
    const restored=[]
    for(const name of modules.keys()){
      const path=join(root,'Modules',name)
      if(await readFile(path+'.cached','utf8').catch(()=>''))
        restored.push(name)
      else{
        await writeFile(path+'.o','obj')
        await writeFile(path+'.swiftmodule','swift')
      }
      await writeFile(path+'.bridge','a'.repeat(64))
    }
    assert.deepEqual(restored,expect)
    await save()
  }
  await run('public enum Key{}',[])
  await run('public enum Key{case new}',['Independent','Menu'])
  await run('public enum Key{}',[...modules.keys()])
})

test('Module pairs expire on a change of source, prior dependency, bridge, or capacity',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pocket-cache-test-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const cache=new CompiledModules(16,2)
  const plan=new Map([['Shared',0],['Profile',1]])
  const run=async (base,app,bridge,expect,fast=[])=>{
    const save=await cache.stage(root,plan,new Map([
      ['Shared',[['Shared.swift',base]]],['Profile',[['Profile.swift','import Shared\n'+app]]],
    ]),bridge,new Set(fast))
    for(const name of plan.keys()){
      const path=join(root,'Modules',name)
      const restored=await readFile(path+'.cached','utf8').catch(()=>'')
      assert.equal(Boolean(restored),expect.includes(name))
      if(!restored){
        await writeFile(path+'.o','obj')
        await writeFile(path+'.swiftmodule','swift')
      }
      await writeFile(path+'.bridge','a'.repeat(64))
    }
    await save()
    assert(cache.stats.bytes<=16)
    assert(cache.stats.count<=2)
  }
  await run('v1','v1','old',[])
  await run('v1','v1','old',['Shared','Profile'])
  await run('v1','v2','old',['Shared'])
  await run('v2','v2','old',[])
  await run('v2','v2','new',[])
  await run('v1','v1','old',[])
  assert.equal(cache.stats.hits,3)
  await run('v1','v1','old',['Shared'],['Profile'])
  await run('v1','v1','old',['Shared','Profile'],['Profile'])
  await run('v1','v1','old',[],['Shared','Profile'])
})

test('Editing the app reuses real compiled packages but a dependency edit rebuilds consumers', {timeout:120000},async ()=>{
  const project=(tag,label)=>[
    {module:'Values',name:'Shared.swift',source:'public enum DataSource { public static let title = "'+tag+'" }'},
    {module:'Screen',name:'Shared.swift',source:'import Values\npublic enum LabelText { public static let text = DataSource.title }'},
    {name:'App.swift',source:'import SwiftUI\nimport Screen\n@main struct Demo:App{var body:some Scene{WindowGroup{Text(LabelText.text+"'+label+'")}}}'},
  ]
  const before=moduleCacheStats()
  const compiled=await compile(project('original','v1'))
  const cold=moduleCacheStats()
  assert.equal(cold.builds-before.builds,2)
  assert.notDeepEqual(await compile(project('original','v2')),compiled)
  const warm=moduleCacheStats()
  assert.equal(warm.hits-cold.hits,2)
  assert.notDeepEqual(await compile(project('changed','v1')),compiled)
  assert.equal(moduleCacheStats().builds-warm.builds,2)
  assert.equal(moduleCacheStats().hits,warm.hits)
  const fastBefore=moduleCacheStats()
  const fast=await compile(project('original','v1'), {fast:true})
  assert.notDeepEqual(fast,compiled)
  assert.equal(moduleCacheStats().builds,fastBefore.builds)
  assert.equal(moduleCacheStats().hits,fastBefore.hits+2)
  // Avoid serializing two whole binaries into TAP if the cache evicts one.
  assert.ok(await compile(project('original','v1'))===compiled,'optimized compilation was evicted')
  assert.ok(await compile(project('original','v1'), {fast:true})===fast,'fast compilation was evicted')
  const broken=project('changed','v3')
  broken[0].source='public let missing: Int = "string"'
  await assert.rejects(compile(broken),error=>{
    assert.match(error.stderr,/Shared\.swift:1:\d+: error:/)
    assert.doesNotMatch(error.stderr,/conflicts with '#fileID'/)
    return true
  })
})
