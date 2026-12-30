// A frozen sample, including failures. No repository-specific workarounds,
// launch arguments, sample accounts, interactions or synthetic responses.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createReadStream} from 'node:fs'
import {access,mkdir,readFile,rename,rm,stat,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {dropProject,playground} from './playground.js'
import {validRepository} from '../web/package-pins.js'

const args=process.argv.slice(2)
const offline=args.includes('--offline'),packages=args.includes('--packages')
const views=args.includes('--views')
const native=args.includes('--native-build')
const filters=args.filter(v=>!['--offline','--packages','--views','--native-build'].includes(v))
assert(!(native&&(views||packages)),'Measure full-app Apple SDK builds separately from other modes')
assert(!native||(process.platform==='darwin'&&process.arch==='arm64'),'Native builds require an Apple Silicon Mac with Xcode')
assert(!filters.some(v=>v.startsWith('--')),'Unknown option')
assert(!(offline&&packages),'Locked dependency downloads require a connected run')
const cache='.tools/first-import'
const output='dist/first-import'+(native?'-native':views?'-views':'')+(packages?'-packages':'')+(filters.length?'-subset':'')
const pins=JSON.parse(await readFile('tests/first-import.json','utf8'))
const selected=pins.filter(r=>!filters.length||filters.some(s=>r.repo.toLowerCase().includes(s.toLowerCase())))
assert(selected.length)
assert.equal(new Set(pins.map(r=>r.repo.toLowerCase())).size,pins.length)
const limit=256*1024*1024
async function verify(path,pin){
  const info=await stat(path)
  assert(info.isFile()&&info.size===pin.bytes&&info.size<=limit,'Unexpected ZIP length')
  const hash=createHash('sha256')
  for await(const bytes of createReadStream(path))hash.update(bytes)
  assert.equal(hash.digest('hex'),pin.sha256,'Unexpected archive digest')
}
async function archive(pin){
  assert(validRepository(pin.repo)&&/^[a-f0-9]{40}$/.test(pin.commit))
  if(pin.error)return null
  const path=join(cache,pin.commit+'.zip')
  if(!await access(path).then(()=>true,()=>false)){
    if(offline)throw Error('Missing cached ZIP for '+pin.repo)
    const url='https://codeload.github.com/'+pin.repo+'/zip/'+pin.commit
    const tmp=path+'.'+process.pid+'.tmp'
    try{
      await promisify(execFile)('curl',['-q','-fsSL','--proto','=https','--max-filesize',String(limit),
        '--max-time','240','--retry','1','-o',tmp,url],{timeout:500000})
      await verify(tmp,pin)
      await rename(tmp,path)
    }finally{await rm(tmp,{force:true})}
  }else await verify(path,pin)
  return path
}
const message=e=>String(e.message||e).split('\n').filter(Boolean).slice(0,4).join('\n').slice(0,500)
async function importArchive(page,path,result){
  const start=performance.now()
  await dropProject(page,path)
  for(let i=0;i<27;i++){
    await page.waitForFunction(()=>document.querySelector('#targetDialog[open], #error:not([hidden]), #packageSources[open] #downloadPackages:enabled')||
      document.querySelector('#packageSources[open] #sourceProgress')?.textContent.includes('exceeds')||
      document.querySelector('#status').textContent==='Press Run')
    if(await page.isVisible('#error'))throw Error(await page.innerText('#error'))
    if(await page.isVisible('#targetDialog')){
      const options=page.locator('#targetOptions button')
      result.targets=await options.evaluateAll(items=>items.map(v=>v.firstChild.textContent))
      await options.first().click()
      continue
    }
    if(await page.isVisible('#packageSources')){
      const deps=await page.locator('#sourcePins li').evaluateAll(items=>items.map(v=>v.querySelector('strong').textContent))
      result.packages=[...(result.packages||[]),...deps]
      if(packages){
        if(!await page.isEnabled('#downloadPackages')||await page.innerText('#downloadPackages')==='Retry')
          throw Error(await page.innerText('#sourceProgress')||'Package download failed')
        await page.click('#downloadPackages')
      }else await page.click('#skipPackages')
      continue
    }
    result.imported=true
    result.importMs=Math.round(performance.now()-start)
    if(await page.isVisible('#projectCheck')){
      await page.click('#projectCheck')
      result.selection=await page.innerText('#projectSummary')
      result.missing=await page.locator('#projectDetails .dependency-heading strong').allTextContents()
      result.previews=await page.locator('#projectDetails .isolated select option').count()
      if(views && result.previews){
        // Evaluate the first recommendation as displayed, with no per-repo overrides.
        result.component=await page.getByLabel('Independent preview').inputValue()
        return
      }
      await page.locator('#projectDialog header button').click()
    }
    if(!views)assert.equal(await page.inputValue('#previewTarget'),'','Not an app target')
    return
  }
  throw Error('Too many package or target choices')
}
async function waitForApp(page,ui,result){
  const start=performance.now()
  const observe=response=>{
    if(new URL(response.url()).pathname==='/compile'){
      result.status=response.status()
      if(response.ok())result.compiled=true
    }
  }
  page.on('response',observe)
  try{
    if(views)await page.getByRole('button',{name:'Run preview',exact:true}).click()
    else await page.click('#run')
    await page.waitForFunction(()=>document.querySelector('#status.live,#error:not([hidden]),dialog[open]'),null,{timeout:100000})
    if(await page.isVisible('#error'))throw Error(await page.innerText('#error'))
    if(await page.isVisible('dialog[open]'))throw Error('User input required: '+await page.locator('dialog[open]').first().innerText())
    assert.match(await page.innerText('#metrics'),/WebAssembly/)
    assert(result.compiled,'No successful compiler response')
    result.readyMs=Math.round(performance.now()-start)
    await ui.locator(':scope > *').first().waitFor({timeout:4000})
    await page.waitForTimeout(1100)
    if(await page.isVisible('#error'))throw Error(await page.innerText('#error'))
    result.ready=true
  }finally{page.off('response',observe)}
}

// Require a stable change to a control's value/state or to visible text
// following a local input. A live worker or a screenshot alone is insufficient.
const state=ui=>ui.evaluate(root=>({
  text:root.innerText.slice(0,4000),
  controls:[...root.querySelectorAll('[aria-checked],[aria-selected],[aria-expanded],input,textarea,select')]
    .slice(0,80).map(el=>[el.getAttribute('aria-checked'),el.getAttribute('aria-selected'),el.getAttribute('aria-expanded'),el.value,el.checked])
}))
// Measure central content separately from the device rim, status bar and home
// indicator. A static graphic is evidence of pixels only, never an interaction.
async function contentPixels(page,bytes){
  return page.evaluate(async encoded=>{
    const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
    const image=await createImageBitmap(new Blob([data],{type:'image/png'}))
    const w=160,h=240,ctx=new OffscreenCanvas(w,h).getContext('2d')
    ctx.drawImage(image,image.width*.05,image.height*.12,image.width*.9,image.height*.76,0,0,w,h)
    image.close()
    const pixels=ctx.getImageData(0,0,w,h).data
    const bins=new Uint32Array(4096)
    let max=0,base=0
    for(let i=0;i<pixels.length;i+=4){
      const key=((pixels[i]>>4)<<8)|((pixels[i+1]>>4)<<4)|(pixels[i+2]>>4)
      if(++bins[key]>max){max=bins[key];base=i}
    }
    let contrast=0
    for(let i=0;i<pixels.length;i+=4)
      if(Math.max(Math.abs(pixels[i]-pixels[base]),Math.abs(pixels[i+1]-pixels[base+1]),
        Math.abs(pixels[i+2]-pixels[base+2]))>=32)contrast++
    return contrast
  },bytes.toString('base64'))
}
async function probe(page,ui,result){
  const before=await state(ui)
  const controls=ui.locator('button:visible,input:visible,[role="switch"]:visible,[role="tab"]:visible,select:visible,textarea:visible')
  result.controls=await controls.count()
  result.textLength=before.text.trim().length
  result.nonempty=!!(result.textLength||result.controls)
  result.visible=result.nonempty||result.contrastPixels>=40
  if(!result.nonempty)return
  const pattern=/^(?:settings?|about|next|skip|menu|more|help|info|details|browse|today|history|back|profile|preferences|explore|search|plus|minus|continue|add|new|cancel|create|close|done|get started|start|dismiss|home|chevron\.right|gear(?:shape)?|ellipsis|设置|下一步|开始|跳过|搜索|主页|返回|更多|添加|取消|新建|确定|[+\-−])(?:$|\s|\.|…|,)/i
  const probe=await controls.evaluateAll((els,pattern)=>{
    const safe=new RegExp(pattern,'i')
    const visible=els.map((el,i)=>{
      const name=(el.ariaLabel||el.innerText||el.title||el.getAttribute('placeholder')||'').trim()
      const role=el.getAttribute('role')
      const input=el.matches('input[type=search],input[type=text],input:not([type]),textarea')&&!el.readOnly
      const toggle=el.matches('input[type=checkbox],input[type=radio],[role=switch]')
      const tab=role==='tab'&&el.ariaSelected!=='true'
      const rect=el.getBoundingClientRect()
      const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)
      if(!el.contains(hit)||el.disabled||el.ariaDisabled==='true')return
      if(tab||toggle||input||safe.test(name))
        return {i,kind:input?'input':tab?'tab':toggle?'toggle':'button',name:name.slice(0,72),order:tab?0:toggle?1:input?2:3}
    }).filter(Boolean)
    return visible.sort((a,b)=>a.order-b.order)[0]
  },pattern.source)
  if(!probe)return
  const control=controls.nth(probe.i)
  await page.waitForTimeout(250)
  const stable=await state(ui)
  if(JSON.stringify(before)!==JSON.stringify(stable))return
  if(probe.kind==='input')await control.fill('PocketSwift',{timeout:2600})
  else await control.click({timeout:2600})
  await page.waitForTimeout(600)
  if(await page.isVisible('#error'))throw Error(await page.innerText('#error'))
  const after=await state(ui)
  await page.waitForTimeout(250)
  const confirmed=await state(ui)
  result.action={kind:probe.kind,name:probe.name}
  result.changed=JSON.stringify(before)!==JSON.stringify(after)&&JSON.stringify(confirmed)===JSON.stringify(after)
}
function summarize(results){
  const keys=native?['archive','imported','sdk']:['archive','imported',...(views?['component']:[]),'compiled','ready','nonempty','visible','changed']
  return Object.fromEntries(keys.map(key=>[key,results.filter(r=>r[key]).length]))
}
async function sdkBuild(path,result){
  const {loadProject}=await import('../offline.js')
  const {verifyNative}=await import('./repositories.js')
  const {minimumIOS}=await import('../web/project.js')
  result.stage='import'
  const start=performance.now()
  const files=await loadProject(path,options=>{result.targets=options.map(o=>o.name);return 0})
  result.importMs=Math.round(performance.now()-start)
  result.imported=true
  result.minimumIOS=minimumIOS(files)
  result.stage='Apple SDK'
  await verifyNative(files,result)
  result.sdk=true
  result.stage='compiled'
}
test(native?'Apple SDK builds of pinned public apps':views?'First independent view in pinned public apps':'First import of pinned public apps',{timeout:8*60*60*1000},async t=>{
  await mkdir(cache,{recursive:true})
  await mkdir(output,{recursive:true})
  const {page,origin,ready,ui}=native?{}:await playground(t)
  if(page)await page.context().route('**/*',route=>{
    const {origin:source,protocol}=new URL(route.request().url())
    if(source===origin||protocol==='data:'||protocol==='blob:')return route.continue()
    return route.abort()
  })
  const results=[]
  const snapshot=async name=>{
    const data={packages,views,native,total:results.length,counts:summarize(results),results}
    await writeFile(join(output,name+'.json'),JSON.stringify(data,null,2)+'\n')
  }
  for(const pin of selected){
    const result={repo:pin.repo,commit:pin.commit,stage:'archive'}
    results.push(result)
    try{
      const path=await archive(pin)
      if(!path)throw Error(pin.error)
      result.archive=true
      if(native){
        await sdkBuild(path,result)
        console.log(results.length,result.repo,result.stage,result.nativeBuildMs+'ms')
        await snapshot('partial')
        continue
      }
      await page.goto(origin)
      await ready()
      page.setDefaultTimeout(45000)
      result.stage='import'
      await importArchive(page,path,result)
      if(views&&!result.component){
        result.stage='component'
        throw Error('No independent preview offered')
      }
      result.stage='run'
      await waitForApp(page,ui,result)
      result.stage='screen'
      const name=pin.repo.replace('/','--')
      const screenshot=await ui.screenshot({path:join(output,name+'.png'),timeout:5000})
      result.contrastPixels=await contentPixels(page,screenshot)
      await probe(page,ui,result)
      if(result.changed)await ui.screenshot({path:join(output,name+'--after.png'),timeout:5000})
      result.stage=result.changed?'changed':result.nonempty?'visible':result.visible?'graphic':'empty'
    }catch(error){
      result.detail=message(error)
      if(/Missing cached ZIP|Unexpected .*digest|Unexpected ZIP length/.test(result.detail))throw error
    }
    console.log(results.length,result.repo,result.stage,result.detail?.split('\n')[0].slice(0,120)||'')
    await snapshot('partial')
  }
  assert.equal(results.length,selected.length)
  await snapshot('results')
  console.log(summarize(results))
})
