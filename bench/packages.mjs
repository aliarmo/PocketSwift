// Measure edits on a real local package. Use a fresh Node process, with
// the shared runtime already built and without a final-program cache hit.
import assert from 'node:assert/strict'
import { loadProject } from '../offline.js'
import { appTarget } from '../web/swift.js'
import { compile, moduleCacheStats } from '../compiler.js'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { mkdir,readFile } from 'node:fs/promises'
import { archive,cache } from '../tests/repositories.js'

const {positionals,values:{repo,edit,fast=false}}=parseArgs({allowPositionals:true,options:{
  repo:{type:'string'},edit:{type:'string'},fast:{type:'boolean'},offline:{type:'boolean'},
}})
const projects=positionals.map(path=>({path}))
if(repo){
  const pins=JSON.parse(await readFile('tests/upstream.json','utf8'))
  const pin=pins.find(p=>p.repo===repo)
  assert(pin,'Pass the exact owner/repository from tests/upstream.json.')
  await mkdir(cache,{recursive:true})
  const {path}=await archive(pin)
  const packages=[]
  for(const dependency of pin.dependencies??[])if(dependency.attach)packages.push((await archive(dependency)).path)
  projects.push({path,packages,repo:pin.repo,commit:pin.commit,target:pin.target})
}
if (!projects.length) throw Error('Pass a Swift project directory, ZIP or --repo owner/name with at least one library.')
for (const {path,packages,repo,commit,target} of projects) {
  const files = appTarget(await loadProject(path,target,packages), '', { forPreview: true })
  const libraries = new Set(files.filter(f=>f.module && f.name.endsWith('.swift')).map(f=>f.module))
  const main = files.find(f=>!f.module && f.name.endsWith('.swift') && /@(?:main|UIApplicationMain)\b/.test(f.source))
  assert(main && libraries.size,'Expected an application and a linked Swift package.')
  const changed=edit&&files.find(f=>f.module===edit&&f.name.endsWith('.swift'))
  assert(!edit||changed,'Expected one of these libraries: '+[...libraries].join(', '))
  // Give each application revision a distinct constant. The build must
  // compile the application and link each time even for a trivial edit.
  const runs=[]
  for (let revision=0;revision<=(edit?4:3);revision++) {
    const file=revision===4?changed:main
    const inputs=files.map(f=>f===file && revision ?
      {...f,source:f.source+'\nprivate let _pocketBenchRevision = '+revision+'\n'}:f)
    const before=moduleCacheStats()
    const start=performance.now()
    const bytes=await compile(inputs,{fast})
    const ms=Math.round(performance.now()-start)
    const after=moduleCacheStats()
    const hits=after.hits-before.hits, builds=after.builds-before.builds
    // Projects using shared framework overlays have one extra module.
    assert([libraries.size,libraries.size+1].includes(hits+builds))
    if(revision&&revision<4)assert.equal(builds,0)
    if(revision===4)assert(builds>=1)
    runs.push({revision,module:file.module??'app',ms,hits,builds,gzipBytes:bytes.length})
  }
  const editMedian=runs.slice(1,4).map(t=>t.ms).sort((a,b)=>a-b)[1]
  console.log(JSON.stringify({path,repo,commit,fast,libraries:[...libraries],runs,editMedian,cacheBytes:moduleCacheStats().bytes}))
}
