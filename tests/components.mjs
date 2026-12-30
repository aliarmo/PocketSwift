// These fixtures require third-party services or packages. Keep every result
// separate from the full app matrix, even when all the chosen views work.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {loadProject} from '../offline.js'
import {appTarget} from '../web/swift.js'
import {inspectProject} from '../web/compatibility.js'
import {independentPreviews} from '../web/isolated.js'
import {playground,dropProject} from './playground.js'
import {archive,cache,verifySources,verifyExport,verifyNative} from './repositories.js'
import {browserInputs} from '../web/project.js'

const pins=JSON.parse(await readFile('tests/components.json','utf8'))
const nativeBuild=process.argv.includes('--native-build')
const filters=process.argv.slice(2).filter(v=>!['--offline','--native-build'].includes(v))
const output='dist/compatibility/components'

async function verifyContent(ui,repo,key,pattern) {
  const tree=await ui.ariaSnapshot()
  if(pattern)assert(tree.includes(pattern),'Expected '+pattern+' in '+tree.slice(0,320))
  else assert(await ui.locator('[data-view=shape] canvas').count()>0,'Expected drawn loading ring')
  assert.equal(await ui.locator('[data-view=image][title]').count(),0,'Missing system symbol')
  if(repo==='anibalventura/to-do-list-ios') {
    if(key==='AuthFormField.swift:1'){
      const email=ui.getByPlaceholder('Enter your email')
      assert.equal(await email.getAttribute('inputmode'),'email')
      assert.equal(await email.getAttribute('data-content-type'),'emailAddress')
      assert.equal(await ui.getByPlaceholder('Enter your password').getAttribute('type'),'password')
      await email.focus()
      return 'focus'
    }
    if(key==='AuthButtons.swift:1'){
      assert(await ui.getByRole('button',{name:/Create Account/}).isDisabled())
      await ui.getByRole('button',{name:/Sign In/}).click()
      return 'button'
    }
    if(key==='AppearanceSettingsView.swift:1'){
      const picker=ui.getByRole('combobox',{name:'Theme'})
      await picker.selectOption({label:'Dark'})
      await ui.getByRole('option',{name:'Dark',selected:true}).waitFor({state:'attached'})
      return 'choose theme'
    }
    if(key==='EmptyStateView.swift:1'){
      await ui.getByRole('button').click()
      return 'button'
    }
  }
  if(repo==='rcasanovan/SwiftData'&&key.startsWith('HeaderView.')){
    assert.equal(await ui.getByRole('button',{name:'-'}).isDisabled(),key.endsWith(':2'))
    await ui.getByRole('button',{name:'+'}).click()
    return 'button state'
  }
  return 'render'
}

test('Independent #Preview components from apps with unsupported imports',{timeout:3600000},async t=>{
  await mkdir(cache,{recursive:true})
  await mkdir(output,{recursive:true})
  const {page,ui,origin,ready,see}=await playground(t)
  const results=[]
  for (const pin of pins){
    if(filters.length&&!filters.some(key=>pin.repo.includes(key)||Object.keys(pin.previews).some(k=>k.includes(key))))continue
    await t.test(pin.repo,async t=>{
      const {path,entries}=await archive(pin)
      const files=await loadProject(path,pin.target)
      await verifySources(files,entries,pin,{})
      const analysis=inspectProject(files)
      assert.deepEqual(analysis.missing.map(m=>m.name).sort(),[...pin.blocked].sort())
      const options=independentPreviews(files,analysis)
      const expected=Object.keys(pin.previews)
      for(const key of expected)assert(options.some(item=>item.key===key),key)
      await page.goto(origin)
      await see('750 ml')
      await dropProject(page,path)
      await page.waitForFunction(()=>document.querySelector('#packageSources[open],#projectIssue:not([hidden]),#error:not([hidden])'))
      if(await page.isVisible('#packageSources'))await page.click('#skipPackages')
      await page.locator('#projectIssue').waitFor()
      const full=await page.inputValue('#example')
      const name=pin.repo.replace('/','--')
      const project={repo:pin.repo,commit:pin.commit,sha256:pin.sha256,swift:pin.swift,blocked:pin.blocked,previews:[]}
      results.push(project)
      for(const key of expected){
        if(filters.length&&!filters.some(f=>pin.repo.includes(f)||key.includes(f)))continue
        const choice=options.find(o=>o.key===key)
        const result={key,title:choice.title,swift:choice.swift,stage:'select'}
        project.previews.push(result)
        await t.test(key,{timeout:240000},async()=>{
          const file=join(output,name+'--'+key.replace(':','-'))
          try{
            page.setDefaultTimeout(12000)
            if(await page.inputValue('#example')!==full)await page.selectOption('#example',full)
            await page.click('#projectIssue')
            if(key===expected[0])await page.locator('#projectDialog').screenshot({path:join(output,name+'--dialog.png')})
            await page.getByLabel('Independent preview').selectOption(key)
            result.stage='compile'
            const start=performance.now()
            const sent=page.waitForRequest(origin+'/compile')
            await page.getByRole('button',{name:'Run preview'}).click()
            const request=(await sent).postDataJSON()
            assert.deepEqual(request.files,browserInputs(appTarget(choice.files,key,{forPreview:true})))
            assert.equal(await page.inputValue('#source'),choice.files[0].source)
            page.setDefaultTimeout(90000)
            await ready()
            assert.equal(await page.inputValue('#previewTarget'),key)
            assert.match(await page.innerText('#metrics'),/WebAssembly/)
            result.readyMs=Math.round(performance.now()-start)
            result.stage='content'
            page.setDefaultTimeout(4500)
            result.checked=await verifyContent(ui,pin.repo,key,pin.previews[key])
            await page.waitForTimeout(380)
            assert(!(await page.isVisible('#error')),await page.innerText('#error'))
            await ui.screenshot({path:file+'.png'})
            result.stage='export'
            const exported=appTarget(choice.files,key)
            await verifyExport(exported,result)
            if(nativeBuild){
              result.stage='Apple SDK'
              await verifyNative(exported,result)
            }
            await rm(file+'.txt',{force:true})
            result.stage='passed'
          }catch(error){
            result.error=error.message.split('\n')[0].slice(0,380)
            await writeFile(file+'.txt',[error.stack,await page.innerText('#error'),await ui.ariaSnapshot()].join('\n'))
            if(await page.isVisible('#projectDialog'))await page.keyboard.press('Escape')
            throw error
          }
        })
      }
    })
  }
  const all=results.flatMap(r=>r.previews)
  assert(all.length,'No matching component')
  const report={nativeBuild,passed:all.filter(r=>r.stage==='passed').length,total:all.length,results}
  await writeFile(join(output,filters.length?'partial.json':'results.json'),JSON.stringify(report,null,2)+'\n')
  console.log(report.passed+'/'+report.total+' independent previews, excluded from app totals')
})
