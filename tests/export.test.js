import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8 } from 'fflate'
import { loadProject } from '../offline.js'

test('CLI response sets work immediately in offline and Play exports, with or without JSPI', {timeout:120000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pocket-responses-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const main=join(dir,'App.swift'),pack=join(dir,'data.json')
  const address='https://news.example/summary?q=one'
  await writeFile(main,`import SwiftUI
@main struct Reader:App {var body:some Scene{WindowGroup{MainView()}}}
struct MainView:View{
  @State var status="Waiting"
  var url:URL { URL(string:"${address}")! }
  var body:some View{
    VStack{
      Text(status)
      Button("Read again"){
        do{status="Sync "+String(decoding:try Data(contentsOf:url),as:UTF8.self)}
        catch{status="Sync failed"}
      }
    }.task{
      do{let (data,_)=try await URLSession.shared.data(from:url)
         status="Async "+String(decoding:data,as:UTF8.self)}
      catch{status="Async failed"}
    }
  }
}`)
  const text='Harbor </script><script>throw Error(42)</script>'
  await writeFile(pack,JSON.stringify({version:1,responses:{[address]:{text}}}))
  const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'})
  t.after(()=>browser.close())
  for (const play of [false,true]){
    const html=join(dir,play?'Play.html':'Offline.html')
    await promisify(execFile)(process.execPath,['offline.js',main,html,'--responses',pack,...play?['--play']:[]],
      {env:{...process.env,ORIGIN:''}})
    const page=await browser.newPage({offline:true,locale:'en-US'})
    page.setDefaultTimeout(8000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.url())})
    if(play)await page.addInitScript(()=>{delete WebAssembly.Suspending;delete WebAssembly.promising})
    await page.goto(pathToFileURL(html).href)
    const screen=page.locator('#screen')
    await screen.getByText('Async '+text).waitFor()
    await page.getByText(/Local data/).first().waitFor()
    await screen.getByRole('button',{name:'Read again'}).click()
    await screen.getByText('Sync '+text).waitFor()
    await page.click('#restart')
    await screen.getByText('Async '+text).waitFor()
    assert.equal(await page.locator('dialog.preview-request').count(),0)
    assert.deepEqual(errors,[])
    await page.close()
  }
})

test(
  'serverless CLI exports a working offline app, licenses, Xcode target and WASI module',
  { timeout: 120000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'pocket-cli-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const html = join(dir, 'ContentView.html')
    await promisify(execFile)(
      process.execPath,
      ['offline.js', 'tests/fixtures/ContentView.swift', html, '--zip', '--xcode', '--wasm'],
      { env: { ...process.env, ORIGIN: '' } },
    )
    const bundle = unzipSync(await readFile(join(dir, 'ContentView-Offline.zip')))
    assert.match(strFromU8(bundle['licenses.txt']), /Swift/)
    assert.equal(strFromU8(bundle['index.html']), await readFile(html, 'utf8'))
    const target = await loadProject(join(dir, 'ContentView.zip'))
    assert.deepEqual(
      target.map((f) => f.name),
      ['PocketLauncher.swift', 'ContentView.swift'],
    )
    const app = await WebAssembly.compile(await readFile(join(dir, 'ContentView.wasm')))
    assert.ok(WebAssembly.Module.exports(app).some((e) => e.name === 'boot'))
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    )
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(pathToFileURL(html).href)
    await page.getByText('Hello, Taylor!').waitFor()
    await page.click('#display')
    await page.check('#profile')
    await page.click('#closeDisplay')
    await page.getByRole('button', { name: 'Taps · 0' }).click()
    await page.getByText('Taps · 1').waitFor()
    await page.waitForFunction(() =>
      document.querySelector('#performanceReadout').textContent.includes('ms/commit'),
    )
    assert.match(
      await page.innerText('#performanceReadout'),
      /Swift [\d.]+ · Rust [\d.]+ · DOM [\d.]+ ms · [\d]+ B\/patch/,
    )
    await page.click('#restart')
    await page.getByText('Taps · 0').waitFor()
    assert.deepEqual(errors, [])
  },
)

test(
  'offline WASI calendars follow the browser across midnight and DST boundaries',
  { timeout: 120000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'pocket-calendar-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const html = join(dir, 'Calendar.html')
    await promisify(execFile)(
      process.execPath,
      ['offline.js', 'tests/fixtures/TimeZone.swift', html],
      { env: { ...process.env, ORIGIN: '' } },
    )
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    )
    t.after(() => browser.close())
    for (const [timezoneId, day, hour] of [
      ['America/Los_Angeles', '2024-12-31', 20],
      ['Asia/Shanghai', '2025-01-01', 12],
      ['Pacific/Kiritimati', '2025-01-01', 18],
    ]) {
      const page = await browser.newPage({ offline: true, timezoneId })
      page.setDefaultTimeout(8000)
      await page.goto(pathToFileURL(html).href)
      const field = page.locator('input[type=date]')
      await page.getByText(timezoneId, { exact: true }).waitFor()
      assert.equal(await field.inputValue(), day)
      await page.getByText('Day ' + Number(day.slice(-2)), { exact: true }).waitFor()
      await page.getByText('Hour ' + hour, { exact: true }).waitFor()
      await page.getByText(day+' '+String(hour).padStart(2,'0')+':30 · 2025-01-01 04:30',{exact:true}).waitFor()
      await field.fill('2025-07-03')
      await page.getByText('Day 3', { exact: true }).waitFor()
      assert.ok(await page.getByText('Hour ' + hour, { exact: true }).isVisible())
      await page.close()
    }
  },
)
