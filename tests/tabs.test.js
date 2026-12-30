import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { compile } from '../compiler.js'
import { playground } from './playground.js'
import { gunzipSync } from 'node:zlib'

test('Run honors the browser build mode. Restart reuses it and exports always optimize.',{timeout:120000},async t=>{
  const {page,origin,ready,see}=await playground(t)
  const response=()=>page.waitForResponse(origin+'/compile')
  const fast=response()
  await page.goto(origin+'/?example=Tide')
  await see('750 ml')
  const input=(await fast).request().postDataJSON()
  assert.equal(input.fastPreview,true)
  const quick=await (await fast).body()
  await page.click('#display')
  await page.selectOption('#buildMode','optimized')
  await page.click('#closeDisplay')
  assert.equal(await page.innerText('#status'),'Press Run')
  const full=response()
  await page.click('#run')
  await ready()
  assert.equal((await full).request().postDataJSON().fastPreview,false)
  const optimized=await (await full).body()
  assert.notDeepEqual(quick,optimized)
  const requests=[]
  page.on('request',req=>{if(req.url()===origin+'/compile')requests.push(req)})
  await page.click('#restart')
  await ready()
  await see('750 ml')
  assert.equal(requests.length,0)
  const res=await fetch(origin+'/offline',{
    method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(input),
  })
  assert.equal(res.status,200)
  const data=(await res.text()).match(/id="pocket-program"[^>]*>([^<]+)</)
  assert(data)
  assert(gunzipSync(Buffer.from(data[1],'base64')).equals(optimized))
})

test(
  'opening several previews at once keeps their state and builds independent',
  { timeout: 90000 },
  async (t) => {
    const { page, origin, see, click } = await playground(t)
    const second = await page.context().newPage()
    const third = await page.context().newPage()
    const pages = [page, second, third]
    const codes = []
    await Promise.all(
      pages.map(async (tab, i) => {
        const response = tab.waitForResponse(origin + '/compile')
        await tab.goto(origin + '/?example=' + (i === 2 ? 'Kit' : 'Tide'))
        codes[i] = (await response).status()
      }),
    )
    assert.deepEqual(codes, [200, 200, 200])
    await see('750 ml')
    await second.locator('#screen').getByText('750 ml', { exact: true }).waitFor()
    await third.locator('#screen').getByText('Out the door', { exact: true }).waitFor()
    await click('+ Add 250 ml')
    await see('1000 ml')
    assert.equal(
      await second.locator('#screen').getByText('750 ml', { exact: true }).isVisible(),
      true,
    )
  },
)

test(
  'identical concurrent programs share one buffer and a failed build can retry',
  { timeout: 90000 },
  async () => {
    const sources = [{ name: 'App.swift', source: await readFile('examples/Tide.swift', 'utf8') }]
    const [first, second] = await Promise.all([compile(sources), compile(sources)])
    assert.ok(first === second)
    const broken = [
      {
        name: 'App.swift',
        source: 'import SwiftUI\n@main struct Broken: App { let bad: Int = "wrong" }',
      },
    ]
    const errors = await Promise.allSettled([compile(broken), compile(broken)])
    for (const item of errors) {
      assert.equal(item.status, 'rejected')
      assert.match(item.reason.stderr, /App.swift:/)
    }
    assert.ok(errors[0].reason === errors[1].reason)
    await assert.rejects(
      compile(broken),
      (error) => error !== errors[0].reason && error.stderr.includes('App.swift:'),
    )
    assert.ok(first === (await compile(sources)))
  },
)
