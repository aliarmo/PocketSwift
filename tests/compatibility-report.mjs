import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {unzipSync} from 'fflate'
import {playground} from './playground.js'

const json=async name=>JSON.parse(await readFile('tests/'+name+'.json','utf8'))
const app=await json('upstream'), browser=await json('browser-projects'), components=await json('components')
const previews=components.reduce((n,p)=>n+Object.keys(p.previews).length,0)
const file='dist/PocketSwift-Compatibility.html'

test('The portable report and local gallery agree with all three verification suites',{timeout:90000},async t=>{
  const bytes=await readFile(file)
  const zip=unzipSync(await readFile('dist/PocketSwift-Compatibility.zip'))
  assert.deepEqual(Object.keys(zip),['index.html'])
  assert.deepEqual(Buffer.from(zip['index.html']),bytes)
  assert.deepEqual(await readFile('dist/compatibility/index.html'),bytes)
  const {origin,page,ready}=await playground(t)
  const remote=[]
  page.on('request',req=>{
    const url=new URL(req.url())
    if(url.origin!==origin&&!['file:','data:','blob:'].includes(url.protocol))remote.push(req.url())
  })
  const cards=page.locator('.card')
  const size=async n=>assert.equal(await cards.count(),n)
  const detail=page.locator('#detail')
  const overflow=async()=>{
    const clipped=await page.evaluate(()=>[
      ...document.querySelectorAll('html,.mast,#groups,.labels,dialog[open],dialog[open] .copy')
    ].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id||el.className||el.tagName))
    assert.deepEqual([...new Set(clipped)],[])
  }
  await page.goto(pathToFileURL(file).href+'?lang=en')
  await size(app.length)
  assert.match(await page.innerText('#summary'),new RegExp(new Set(app.map(p=>p.repo)).size+' public'))
  const texts=app.find(p=>p.repo==='nothingsh/TextEditor')
  await page.locator('#query').fill('nothingsh texteditor')
  await size(1)
  await cards.click()
  await detail.locator('details summary').click()
  assert((await detail.innerText()).includes(texts.sha256))
  assert.equal(await detail.locator('a').first().getAttribute('href'),'http://127.0.0.1:4173/?repo='+texts.repo+'/commit/'+texts.commit)
  await page.keyboard.press('Escape')
  assert.equal(await detail.isVisible(),false)
  await page.fill('#query','thisprojectdoesnotexist')
  await size(0)
  await page.click('#reset')
  await size(app.length)
  await page.selectOption('#scope','packages')
  await size(app.filter(p=>p.dependencies?.length).length)
  await page.selectOption('#scope','large')
  await size(app.filter(p=>p.swift>=30).length)
  await page.selectOption('#sort','swift')
  assert.match(await cards.first().innerText(),new RegExp(Math.max(...app.map(p=>p.swift))+' Swift'))
  await page.selectOption('#scope','all')
  for(const width of [1360,390,320]){
    await page.setViewportSize({width,height:820})
    for(const lang of ['en','zh-CN']){
      if(await page.locator('html').getAttribute('lang')!==lang)await page.click('#language')
      for(const [group,count] of [['target',app.length],['browser',browser.length],['component',previews]]){
        await page.click('[data-group="'+group+'"]')
        await size(count)
        await overflow()
        assert.equal(await cards.evaluateAll(list=>list.every(el=>el.querySelector('img').src.startsWith('data:image/png;base64,'))),true)
        await cards.first().click()
        await detail.locator('img').evaluate(img=>img.decode())
        await overflow()
        const copy=await detail.innerText()
        if(group==='browser')assert.match(copy,lang==='en'?/Apple SDK limitation/:/Apple SDK 限制/)
        if(group==='component')assert.match(copy,/#Preview/)
        assert(!copy.match(/\b(undefined|null|NaN)\b/))
        await detail.locator('.close').click()
      }
    }
  }
  await page.click('#about')
  assert((await detail.innerText()).includes('npm run report:compatibility'))
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:1380,height:960})
  await page.goto(origin)
  await ready()
  await page.click('#import')
  assert(await page.isVisible('#compatibilityReport'))
  const path=await page.getAttribute('#compatibilityReport','href')
  const response=await page.goto(origin+path+'?lang=zh')
  assert.equal(response.status(),200)
  assert.match(response.headers()['content-security-policy'],/script-src 'sha256-/)
  await size(app.length)
  await page.fill('#query','多语言列表')
  await page.locator('.card[aria-label^="nothingsh/TextEditor"]').click()
  assert((await detail.innerText()).includes('多语言列表'))
  assert.equal(await detail.locator('a').first().getAttribute('href'),origin+'/?repo='+texts.repo+'/commit/'+texts.commit)
  assert.deepEqual(remote,[])
})
