import {mkdir,readFile,rename,stat,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {zipSync,strToU8} from 'fflate'
import {validRepository} from '../web/package-pins.js'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const output='dist/compatibility'
const json=async path=>JSON.parse(await readFile(path,'utf8'))
const labels=await json('scripts/compatibility-labels.json')
const entries=[]
const times=[]
const key=r=>r.repo+'@'+r.commit+'#'+(r.variant??'')
function verified(r,pin,kind){
  assert.equal(r.stage,'passed','Incomplete result for '+pin.repo)
  assert.equal(r.roundTrip,true,'Missing export check for '+pin.repo)
  assert(Number.isFinite(r.readyMs)&&r.readyMs>=0)
  if(kind!=='component')assert.equal(r.interactive,true,'Missing interaction for '+pin.repo)
  if(kind!=='browser')assert(r.nativeBuildMs>0,'Missing Apple SDK build for '+pin.repo)
}
async function add(kind,pin,r,folder,base){
  verified(r,pin,kind)
  assert(validRepository(pin.repo)&&/^[a-f0-9]{40}$/i.test(pin.commit))
  assert(!/[/\\\0]/.test(base)&&!base.includes('..'))
  const file=await readFile(join(folder,base+'.png'))
  assert.equal(file.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  assert(file.length<=4*1024*1024)
  const label=kind!=='component'&&labels[pin.repo+(pin.variant?'#'+pin.variant:'')]
  if(kind!=='component'){
    assert((r.scenario||label?.en)&&label?.zh,'Missing test description for '+pin.repo)
    if(pin.nativeLimitation)assert(label.reason,'Missing SDK detail for '+pin.repo)
  }
  const data={kind,repo:pin.repo,commit:pin.commit,sha256:pin.sha256,
    name:r.title||pin.target||pin.variant,key:r.key,swift:r.swift,
    projectSwift:r.projectSwift,scenario:r.scenario||label?.en||r.checked,
    scenarioZh:label?.zh,reasonZh:label?.reason,
    limitation:pin.nativeLimitation,blocked:pin.blocked,sourceNote:pin.sourceNote,
    time:r.readyMs,native:r.nativeBuildMs,mode:r.mode,
    resources:r.resources,images:r.images,modules:r.modules,files:r.files,
    minimumIOS:r.minimumIOS,dependencies:pin.dependencies?.map(d=>d.repo),
    digest:r.targetDigest,previewData:pin.previewData,
    screenshot:'data:image/png;base64,'+file.toString('base64')}
  entries.push(data)
}
// Never merge old partial.json retries into a successful full run. A pin
// change, missing image, failed export or skipped native check stops release.
for(const [kind,list,sub] of [['target','upstream',''],['browser','browser-projects','browser-only'],['component','components','components']]){
  const folder=join(output,sub)
  const path=join(folder,'results.json')
  const [pins,report,metadata]=await Promise.all([json('tests/'+list+'.json'),json(path),stat(path)])
  times.push(metadata.mtime.toISOString())
  const index=new Map(report.results.map(r=>[key(r),r]))
  assert.equal(report.results.length,pins.length,'Rerun the complete '+list+' suite')
  assert.equal(index.size,pins.length)
  assert.equal(report.nativeBuild,kind!=='browser')
  assert.equal(report.passed,kind==='component'?report.total:pins.length)
  for(const pin of pins){
    const r=index.get(key(pin))
    assert(r&&r.sha256===pin.sha256&&r.swift===pin.swift,'Stale result for '+pin.repo)
    const name=pin.repo.replace('/','--')
    if(kind==='component'){
      assert.deepEqual(r.previews.map(item=>item.key).sort(),Object.keys(pin.previews).sort())
      for(const item of r.previews)await add(kind,pin,item,folder,name+'--'+item.key.replace(':','-'))
    }else await add(kind,pin,r,folder,name+(pin.variant?'--'+pin.variant:''))
  }
}
const text=path=>readFile('web/'+path,'utf8')
const [layout,style,js]=await Promise.all(['html','css','js'].map(ext=>text('compatibility-report.'+ext)))
assert(!/<\/script/i.test(js)&&!/<\/style/i.test(style))
const data=JSON.stringify({times,entries}).replaceAll('<','\\u003c')
const html=layout.replace('/*STYLE*/',()=>style).replace('/*REPORT*/',()=>data).replace('/*SCRIPT*/',()=>js)
const archive=zipSync({'index.html':strToU8(html)},{level:6})
await mkdir(output,{recursive:true})
for(const [path,contents] of [[output+'/index.html',html],['dist/PocketSwift-Compatibility.html',html],['dist/PocketSwift-Compatibility.zip',archive]]){
  const tmp=path+'.'+process.pid+'.tmp'
  await writeFile(tmp,contents)
  await rename(tmp,path)
}
console.log('Verified '+entries.length+' screenshots. Open dist/PocketSwift-Compatibility.html')
