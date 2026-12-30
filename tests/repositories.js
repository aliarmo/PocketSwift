// Deliberately opt-in. Only pinned public archives are read. No upstream
// Xcode project, manifest, test, build phase or native binary is executed.
import assert from 'node:assert/strict'
import { readFile, writeFile,rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import {numericsFile,numericsModule,numericsPin} from '../web/numerics.js'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import {importProject,xcodeArchive} from '../web/files.js'
import {appInfo} from '../web/info.js'
import {dataModelFile} from '../web/data-model.js'
import {archiveBudget} from '../web/package-pins.js'
import {minimumIOS,bundleFile,artworkFile,colorFile,fileLabel} from '../web/project.js'
import {mediaFile} from '../web/media.js'
import {languageOf,languageResource,stringCatalog,readCatalog} from '../web/locales.js'

const offline = process.argv.includes('--offline')
const template=await readFile('web/project.pbxproj','utf8')
export const cache = '.tools/upstream'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
export async function archive({repo,commit,sha256}){
  assert.match(repo,/^[\w.-]+\/[\w.-]+$/)
  assert.match(commit,/^[a-f0-9]{40}$/)
  const path=join(cache,commit+'.zip')
  let bytes
  try {
    bytes=await readFile(path)
  } catch(e){
    if(e.code!=='ENOENT'||offline) throw e
    const url='https://codeload.github.com/'+repo+'/zip/'+commit
    const {stdout}=await promisify(execFile)('curl',[
      '--fail','--silent','--show-error','--proto','=https','--retry','2','--max-time','45',
      '--max-filesize',String(archiveBudget),url
    ],{encoding:'buffer', maxBuffer:archiveBudget,timeout:150000})
    assert.equal(digest(stdout),sha256,'Unexpected public ZIP bytes for '+repo)
    await writeFile(path,stdout)
    bytes=stdout
  }
  assert.equal(digest(bytes),sha256,'Unexpected cached ZIP bytes for '+repo)
  return {path,entries:unzipSync(bytes)}
}
export async function verifySources(files,entries,pin,result) {
  const swift=files.filter(f=>f.name.endsWith('.swift'))
  const generated=swift.filter(f=>f.module===numericsModule)
  assert.equal(generated.length,pin.generated??0,'Unexpected generated Swift sources')
  if(generated.length){
    assert(pin.dependencies?.some(dep=>dep.repo==='apple/swift-numerics'&&dep.commit===numericsPin))
    assert.deepEqual(generated.map(({name,module,source})=>({name,module,source})),[numericsFile()])
    result.generated=generated.length
  }
  const sources=swift.filter(f=>f.module!==numericsModule)
  assert.equal(sources.length,pin.swift)
  const original=Object.entries(entries)
  const packages=new Map()
  let dependencySources=0
  for(const pod of pin.vendored??[]){
    const prefix='/Pods/'+pod.name+'/'
    const pool=original.filter(([path])=>path.includes(prefix))
    const notice=pool.find(([path])=>path.endsWith(prefix+'LICENSE'))
    const selected=files.filter(file=>file.module===pod.module)
    const license=selected.find(file=>file.name==='LICENSE-'+pod.module+'.txt')
    assert(license&&notice&&Buffer.from(notice[1]).equals(Buffer.from(license.source)),
      'Missing or modified license for '+pod.name)
    assert.equal(selected.filter(f=>f.name.endsWith('.swift')).length,pod.swift,pod.module)
    assert(!packages.has(pod.module))
    packages.set(pod.module,pool)
    dependencySources+=pod.swift
  }
  for(const dep of pin.dependencies??[]) {
    const repo=await archive(dep)
    const root=dep.repo.split('/')[1]+'-'+dep.commit+'/'
    const modules=dep.modules??{[dep.module]:dep.swift}
    const license=files.find(f=>Object.hasOwn(modules,f.module)&&f.name==='LICENSE-'+f.module+'.txt')
    assert(license && Buffer.from(repo.entries[root+(dep.license??'LICENSE')]).equals(Buffer.from(license.source)),
      'Missing or modified license for '+dep.repo)
    for(const [module,count] of Object.entries(modules)){
      assert(!packages.has(module),'Duplicate package module '+module)
      const selected=sources.filter(f=>f.module===module)
      assert.equal(selected.length,count,module)
      const prefix=root+(dep.paths?.[module]??'Sources/'+module) + '/'
      packages.set(module,Object.entries(repo.entries).filter(([path])=>path.startsWith(prefix)))
      dependencySources+=selected.length
    }
  }
  result.projectSwift=pin.swift-dependencySources
  for(const {name,source,module} of sources) {
    const pool=packages.get(module)??original
    const matching=pool.some(([path,data])=>path.endsWith('/'+name)&&Buffer.from(data).equals(Buffer.from(source)))
    assert(matching,'Changed or generated .swift file sent to compiler: '+name)
  }
  return files
}
export async function verifyExport(files,result,selection,exported=xcodeArchive(files,template,selection)) {
  const reimported=await importProject([new File([exported],'Pocket.zip')])
  assert.deepEqual(appInfo(reimported),appInfo(files),'Xcode ZIP changed app display info')
  const signature=items=>items.map(file=>[fileLabel(file),file.minimumIOS,digest(file.source)])
    .sort(([a],[b])=>a<b?-1:a>b?1:0)
  const membership=items=>items.filter(f=>f.activity).map(f=>f.activity+'/'+f.name).sort()
  assert.deepEqual(membership(reimported),membership(files),'Xcode ZIP changed widget target membership')
  if(membership(files).length)result.activitySources=membership(files)
  const summary=signature(files)
  assert.deepEqual(signature(reimported),summary,'Xcode ZIP changed the selected files')
  result.targetDigest=digest(JSON.stringify(summary))
  result.files=files.length
  result.modules=[...new Set(files.map(f=>f.module).filter(Boolean))].sort()
  result.images=files.filter(f=>artworkFile(f.name)).length
  result.symbols=files.filter(f=>f.name.endsWith('.symbolset')).length
  result.models=files.filter(f=>dataModelFile(f.name)).length
  result.resources=files.filter(f=>bundleFile(f.name)||languageOf(f.name)||stringCatalog(f.name)).length
  result.minimumIOS=minimumIOS(files)
  result.roundTrip=true
}
// Explicit macOS-only option. Compile the reconstructed targets using our
// own allowlisted build tool. No installation, xcodebuild, scripts or launch.
export async function verifyNative(files,result){
  const {build}=await import('../native/server.js')
  const start=performance.now()
  const dir=await build(files)
  try {
    const catalogs=new Set()
    for(const file of files){
      const folder=file.module?'Pocket.'+file.module+'.bundle':''
      if((colorFile(file.name)||artworkFile(file.name)) && !catalogs.has(folder)){
        const assets=join(dir,'Pocket.app',folder,'Assets.car')
        assert((await readFile(assets)).length>0,'Missing asset catalog at '+assets)
        catalogs.add(folder)
      }
      if(dataModelFile(file.name)){
        const model=join(dir,'Pocket.app',file.name.replace(/\.xcdatamodel$/,'.mom'))
        assert((await readFile(model)).length>0)
      }
      const language=languageOf(file.name)
      if(stringCatalog(file.name)){
        const {tables,sourceLanguage}=readCatalog(file.source)
        for(const [tag,table] of tables){
          if(tag===sourceLanguage||!table.size)continue
          const bytes=await readFile(join(dir,'Pocket.app',folder,tag+'.lproj',file.name.replace(/\.xcstrings$/,'.strings')))
          assert(bytes.length>0)
        }
      }
      if(language || bundleFile(file.name)){
        const path=language?languageResource(file.name):file.name
        assert.equal(digest(await readFile(join(dir,'Pocket.app',folder,path))),digest(mediaFile(path)?Buffer.from(file.source,'base64'):file.source))
      }
    }
    if(files.some(f=>f.activity==='widget')){
      const ext=join(dir,'Pocket.app','PlugIns','PocketActivities.appex')
      assert((await readFile(join(ext,'PocketActivities'))).length>0)
      assert.match(await readFile(join(ext,'Info.plist'),'utf8'),/com\.apple\.widgetkit-extension/)
      assert.match(await readFile(join(dir,'Pocket.app','Info.plist'),'utf8'),/NSSupportsLiveActivities<\/key><true\/>/)
      if(catalogs.has(''))assert((await readFile(join(ext,'Assets.car'))).length>0)
    }
    result.nativeBuildMs=Math.round(performance.now()-start)
  }finally{await rm(dir,{recursive:true,force:true})}
}

