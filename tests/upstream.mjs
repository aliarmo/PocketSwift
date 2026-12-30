// Deliberately opt-in. Only pinned public archives are read. No upstream
// Xcode project, manifest, test, build phase or native binary is executed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile,rm } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { commitURL } from '../web/repository.js'
import { localAsset,browserInputs,catalogKey } from '../web/project.js'
import { loadProject } from '../offline.js'
import { playground, dropProject } from './playground.js'
import { interactions } from './interactions.mjs'

import {cache,archive,verifySources,verifyNative,verifyExport} from './repositories.js'

const browserOnly=process.argv.includes('--browser-only')
const pins = JSON.parse(await readFile(browserOnly?'tests/browser-projects.json':'tests/upstream.json','utf8'))
const nativeBuild = process.argv.includes('--native-build')
assert(!browserOnly||!nativeBuild,'The browser-only set contains sources incompatible with the current Apple SDK.')
const optimized=process.argv.includes('--optimized')
const github=process.argv.includes('--github')
assert(!github||!process.argv.includes('--offline'),'Choose --github or --offline.')
const filters = process.argv.slice(2).filter(v => !['--offline','--native-build','--optimized','--github','--browser-only'].includes(v))
assert(!filters.some(v=>v.startsWith('--')),'Unknown test option')
const selected = pins.filter(r => !filters.length || filters.some(part => r.repo.includes(part)||r.variant?.includes(part)))
assert(selected.length, 'Specify a matching repository or omit filters to test all projects')
const output = join('dist/compatibility',browserOnly?'browser-only':'',github?'github':'')
async function importGitHub(page,origin,pin){
  const url=commitURL(pin.repo,pin.commit)
  await page.click('#import')
  await page.fill('#repositoryURL',url)
  const download=page.waitForResponse(origin+'/repository-source')
  await page.click('#downloadRepository')
  const response=await download
  assert.equal(response.status(),200,'Could not fetch '+url)
  assert.equal(response.headers()['x-pocketswift-revision'],pin.commit)
  assert.equal(createHash('sha256').update(await response.body()).digest('hex'),pin.sha256)
}
async function approveDependencies(page,pin){
  const remaining=new Map(pin.dependencies?.filter(d=>d.attach).map(d=>[d.repo.toLowerCase(),d.commit]))
  while(remaining.size){
    await page.waitForFunction(()=>document.querySelector('#packageSources[open] #downloadPackages:enabled')||
      document.querySelector('#status').textContent==='Press Run'||!document.querySelector('#error').hidden)
    if((await page.textContent('#downloadPackages'))==='Retry')throw Error(await page.innerText('#sourceProgress'))
    const pins=await page.locator('#packageSources[open] #sourcePins li').evaluateAll(items=>items.map(item=>
      [item.querySelector('strong').textContent,item.querySelector('code').textContent]))
    assert(pins.length,'Missing pinned package confirmation')
    for(const [repo,revision] of pins){
      assert.equal(remaining.get(repo.toLowerCase()),revision,'Unexpected dependency request for '+repo)
      remaining.delete(repo.toLowerCase())
    }
    await page.click('#downloadPackages')
  }
}
test('Unmodified SwiftUI repositories through the browser compiler', {timeout:3600000},async t=>{
  await mkdir(cache,{recursive:true})
  await mkdir(output,{recursive:true})
  const env=await playground(t,{sourceCache:!github})
  const {page,origin,ui,see,ready}=env
  const results=[]
  for (const pin of selected) {
    const id=pin.repo+(pin.variant?'--'+pin.variant:'')
    await t.test(id,{timeout:300000},async()=>{
      const name=id.replace('/','--')
      const result={...pin,stage:'archive'}
      results.push(result)
      try{
        const {path,entries}=await archive(pin)
        page.setDefaultTimeout(90000)
        // Start each import with fresh editor state. A previous repo may have
        // left an iPad or another locale selected. Keep the compiler warm.
        await page.goto(origin)
        await ready()
        await see('750 ml')
        assert(await page.locator('#native').isDisabled())
        assert.equal(await page.inputValue('#device'),'iPhone')
        result.stage='import'
        if(github)await importGitHub(page,origin,pin)
        else{
          const archives=[path]
          for(const dep of pin.dependencies??[])if(dep.attach)archives.push((await archive(dep)).path)
          await dropProject(page,archives)
        }
        if(pin.target){
          await page.waitForFunction(()=>document.querySelector('#targetDialog[open]')||!document.querySelector('#error').hidden)
          if(await page.isVisible('#error')) throw Error(await page.innerText('#error'))
          const options=page.locator('#targetOptions button')
          const labels=await options.evaluateAll(btns=>btns.map(b=>b.firstChild.textContent))
          assert(labels.includes(pin.target),'Target not available: '+pin.target)
          await options.nth(labels.indexOf(pin.target)).click()
        }
        if(github)await approveDependencies(page,pin)
        await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run'||!document.querySelector('#error').hidden||
          document.querySelector('#packageSources[open] #downloadPackages:enabled'))
        if(await page.isVisible('#packageSources'))throw Error(await page.innerText('#sourceProgress')||'Unexpected package prompt')
        if(await page.isVisible('#error')) throw Error(await page.innerText('#error'))
        if(github)assert.equal(await page.getAttribute('#sourceRevision','href'),commitURL(pin.repo,pin.commit))
        assert.equal(await page.inputValue('#previewTarget'),'')
        if(optimized){
          await page.click('#display')
          await page.selectOption('#buildMode','optimized')
          await page.click('#closeDisplay')
        }
        result.stage='compile'
        const sent = page.waitForRequest(origin+'/compile')
        const start=performance.now()
        await page.click('#run')
        const request=await sent
        const {files:sentFiles,compare,fastPreview}=request.postDataJSON()
        assert.equal(compare,false)
        assert.equal(fastPreview,!optimized)
        result.mode=fastPreview?'fast':'optimized'
        if(pin.previewData){
          const missing=page.getByRole('dialog',{name:'Missing app configuration'})
          await missing.getByRole('button',{name:'Use '+pin.previewData+' sample data'}).click()
          result.previewData=pin.previewData
        }
        await ready()
        assert.match(await page.innerText('#metrics'),/WebAssembly/)
        result.readyMs=Math.round(performance.now()-start)
        const sizes=await request.sizes()
        result.transferBytes=sizes.responseBodySize
        result.requestBytes=sizes.requestBodySize
        // Restore full artwork independently from pinned sources. Never
        // substitute a reference for actual content in SDK or export tests.
        const refs=sentFiles.filter(f=>localAsset(f.name))
        let files=sentFiles
        if(refs.length){
          const packages=(pin.dependencies??[]).filter(dep=>dep.attach).map(dep=>join(cache,dep.commit+'.zip'))
          const source=await loadProject(path,pin.target,packages)
          const artwork=source.filter(f=>localAsset(f.name))
          const originals=new Map(artwork.map(f=>[catalogKey(f),f]))
          const sorted=a=>a.slice().sort((x,y)=>catalogKey(x).localeCompare(catalogKey(y)))
          assert.deepEqual(sorted(refs),sorted(browserInputs(artwork)),'The compiler needs only the original artwork names')
          files=sentFiles.map(f=>f.artworkReference?originals.get(catalogKey(f)):f)
          result.fullRequestBytes=Buffer.byteLength(JSON.stringify({files,compare,fastPreview}))
          result.artworkBytes=artwork.reduce((n,f)=>n+Buffer.byteLength(f.source,f.name.endsWith('.symbolset')?'utf8':'base64'),0)
        }
        await verifySources(files,entries,pin,result)
        result.stage='interaction'
        page.setDefaultTimeout(6500)
        const role=(type,label)=>ui.getByRole(type,{name:label,exact:typeof label==='string'})
        result.scenario=await interactions[pin.repo]({
          files,entries,pin,
          ...env, role, field:label=>role('textbox',label),
          radio:label=>role('radio',label).click(),
          select:(label,value)=>role('combobox',label).selectOption({label:value}),
          match:pattern=>ui.getByText(pattern).waitFor(),
        })
        assert(!(await page.isVisible('#error')),await page.innerText('#error'))
        // Finish finite presentation animations so a delayed fade doesn't
        // hide the state we just verified. Leave continuous clocks alone.
        await ui.screenshot({path:join(output,name+'.png'),animations:'disabled'})
        result.interactive=true
        result.stage='export'
        page.setDefaultTimeout(90000)
        const download=page.waitForEvent('download')
        await page.click('#export')
        const zip=await readFile(await (await download).path())
        await verifyExport(files,result,undefined,zip)
        result.exportBytes=zip.length
        if(nativeBuild) {
          result.stage='Apple SDK'
          await verifyNative(files,result)
        }
        for(const suffix of ['-failure.png','.txt']) await rm(join(output,name+suffix),{force:true})
        result.stage='passed'
      }catch(error) {
        result.error=error.message.split('\n')[0].slice(0,320)
        // Preserve the original failed interaction even if the page itself
        // stopped responding, or a secondary screenshot times out.
        const [details,tree]=await Promise.all([
          page.innerText('#error',{timeout:2500}).catch(()=>page.url()),
          ui.ariaSnapshot({timeout:2500}).catch(()=>'Preview unavailable'),
          page.screenshot({path:join(output,name+'-failure.png'),timeout:3500}).catch(()=>{})
        ])
        await writeFile(join(output,name+'.txt'),[error.stack??String(error),details,tree].join('\n'))
        throw error
      }
    })
  }
  const passed=results.filter(r=>r.stage==='passed').length
  const report={passed,interactive:results.filter(r=>r.interactive).length,browserOnly,nativeBuild,optimized,github,results}
  await writeFile(join(output,filters.length?'partial.json':'results.json'),JSON.stringify(report,null,2)+'\n')
  console.log(report.interactive+'/'+results.length+' browser interactions, '+passed+'/'+results.length+' all requested checks')
})
