import test from 'node:test'
import assert from 'node:assert/strict'
import {zipSync,strToU8} from 'fflate'
import {parseRepository,repositoryURL,commitURL} from '../web/repository.js'
import {repositorySource,packageSource,verifiedSources} from '../package-source.js'
import {createHash} from 'node:crypto'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {loadProject} from '../offline.js'
import {playground} from './playground.js'

const repo='octocat/Quick-Play'
const revision='ab39'.repeat(10)
const other='bb00'.repeat(10)
const link='https://github.com/'+repo
const app='import SwiftUI\nstruct ContentView: View { var body: some View { Text("From GitHub") } }'
const zip=Buffer.from(zipSync({[repo.split('/')[1]+'-'+revision+'/ContentView.swift']:strToU8(app)}))
const bytes=Buffer.concat([zip,Buffer.from(revision)])
bytes.writeUInt16LE(40,zip.length-2)

test('Only the catalog owner, revision and exact ZIP digest can reuse an offline source',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pocket-sources-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const file=join(root,revision+'.zip')
  const sha256=createHash('sha256').update(bytes).digest('hex')
  const dependency={repo:'owner/kit',commit:revision,sha256}
  const verified=verifiedSources([{repo,commit:revision,sha256,dependencies:[dependency]}],root)
  await writeFile(file,bytes)
  let hits=0,requests=0
  const options={verified,onCacheHit:()=>hits++,transport:async()=>{
    requests++
    return new Response(bytes)
  }}
  const url=commitURL(repo,revision)
  assert.deepEqual((await repositorySource(url,options)).data,bytes)
  assert.deepEqual(await packageSource({repo:dependency.repo,revision},options),bytes)
  assert.deepEqual([hits,requests],[2,0])
  await repositorySource(link,options)
  await repositorySource(link+'/tree/main',options)
  await repositorySource(commitURL('another/owner',revision),options)
  await assert.rejects(packageSource({repo,revision},{...options,bytes:zip.length-1}),/32 MiB/)
  assert.equal(hits,2)
  const changed=Buffer.from(bytes)
  changed[6]^=1
  await writeFile(file,changed)
  assert.deepEqual((await repositorySource(url,options)).data,bytes)
  await rm(file)
  await repositorySource(url,options)
  assert.deepEqual([hits,requests],[2,6])
})

test('Repository inputs select a single anonymous GitHub archive',async()=>{
  for(const source of [repo,link,link+'.git',link+'/',link+'.git/', '  '+repo+' ']){
    assert.deepEqual(parseRepository(source),{repo,ref:'HEAD',commit:false})
    assert.equal(repositoryURL(source),'https://codeload.github.com/'+repo+'/zip/HEAD')
  }
  assert.equal(repositoryURL(link+'/tree/release-3.0'),'https://codeload.github.com/'+repo+'/zip/release-3.0')
  assert.equal(commitURL(repo,revision),link+'/commit/'+revision)
  assert.deepEqual(parseRepository(repo+'/commit/'+revision.toUpperCase()),{repo,ref:revision,commit:true})
  for(const source of [null,{},'',link+'?q=1',link+'#top',link+'/tree/.',link+'/tree/..',link+'/tree/a/b',
    link+'/commit/main',link+'/commit/aabbaabb',link+'/tree/branch.lock',link+'/tree/%2e%2e',
    link+'/tree/name%2Fother','https://example.com/'+repo,'https://github.com.example.com/'+repo,
    'http://github.com/'+repo,'https://user@github.com/'+repo,'https://github.com:443/'+repo,
    'https://github.com/a/../'+repo,'user/.git','user/..','user/repo.git.git','../project',repo+'\\other',
    'file:///project','//github.com/'+repo,'user/first second','https://127.0.0.1:4173/a/b']){
    assert.throws(()=>parseRepository(source))
    await assert.rejects(repositorySource(source,{transport:()=>assert.fail('Unexpected request')}),/HTTPS GitHub|full 40-character/)
  }
  // A relative path may be the name of a real project. It is never a URL in the CLI.
  await assert.rejects(loadProject('missing-user/missing-project'),{code:'ENOENT'})
})

test('Archive comment identifies the exact downloaded tree and must match a requested commit',async()=>{
  const transport=async(url,options)=>{
    assert.equal(url,repositoryURL(repo))
    assert.equal(options.redirect,'error')
    assert.equal(options.credentials,'omit')
    assert.deepEqual(options.headers,{Accept:'application/zip'})
    return new Response(bytes)
  }
  assert.deepEqual(await repositorySource(repo,{transport}),{repo,revision,data:bytes})
  const reply=body=>async()=>new Response(body)
  const pinned=commitURL(repo,revision)
  const project=await repositorySource(pinned,{transport:reply(bytes)})
  assert.equal(project.revision,revision)
  await assert.rejects(repositorySource(commitURL(repo,other),{transport:reply(bytes)}),/different source revision/)
  await assert.rejects(repositorySource(repo,{transport:reply(zip)}),/complete Git revision/)
  await assert.rejects(repositorySource(repo,{transport:reply(bytes.subarray(0,-1))}),/complete Git revision/)
  await assert.rejects(repositorySource(repo,{transport:reply(bytes),bytes:bytes.length-1}),/64 MiB/)
  await assert.rejects(repositorySource(repo,{transport:async()=>Response.redirect(link)}),/Could not download/)
})

test('GitHub links only prefill. Imports can be cancelled, preserve drafts, and require Run', {timeout:110000},async t=>{
  const {page,origin,ready,see}=await playground(t)
  const url=commitURL(repo,revision)
  const requests=[]
  let release
  const blocked=new Promise(resolve=>{release=resolve})
  const editor=page.locator('#source')
  const field=page.locator('#repositoryURL')
  const enter=page.locator('#downloadRepository')
  const modal=page.locator('#openProject')
  await page.route('**/repository-source',async route=>{
    const request=route.request()
    requests.push([request.method(),request.postDataJSON().input])
    if(requests.length===1)await blocked
    try{
      await route.fulfill({contentType:'application/zip',body:bytes,
        headers:{'X-PocketSwift-Revision':requests.length===2?other:revision}})
    }catch(error){if(!request.failure())throw error}
  })
  await page.goto(origin+'/?repo='+encodeURIComponent(url))
  await modal.waitFor()
  assert.equal(await field.inputValue(),url)
  assert.equal(requests.length,0)
  const previous=await editor.inputValue()
  const catalog=page.getByRole('combobox',{name:'Tested SwiftUI projects'})
  const movie=catalog.locator('option').filter({hasText:'MovieDB'}).first()
  const example=await movie.getAttribute('value')
  assert.match(example,/^https:\/\/github\.com\/alfianlosari\/SwiftUI-MovieDB\/commit\/[a-f0-9]{40}$/)
  await catalog.selectOption(example)
  assert.equal(await field.inputValue(),example)
  assert.match(await page.innerText('#repositoryStatus'),/search for Orbit/)
  assert.equal(requests.length,0)
  await field.fill('https://github.com.example.org/owner/archive')
  assert.equal(await catalog.inputValue(),'')
  await field.press('Enter')
  assert.match(await page.innerText('#repositoryStatus'),/HTTPS GitHub/)
  assert.equal(requests.length,0)
  await field.fill(url)
  const sent=page.waitForRequest(origin+'/repository-source')
  await enter.click()
  await sent
  assert(await enter.isDisabled())
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
  release()
  await page.click('#import')
  await enter.click()
  await page.locator('#repositoryStatus[data-error]').waitFor()
  assert.match(await page.innerText('#repositoryStatus'),/does not match/)
  assert.equal(await editor.inputValue(),previous)
  assert.equal(await page.inputValue('#example'),'Tide')
  await field.press('Enter')
  await page.waitForFunction(()=>document.getElementById('status').textContent==='Press Run')
  assert.equal(await editor.inputValue(),app)
  assert.equal(await page.innerText('#example option:checked'),repo+' · '+revision.slice(0,7))
  assert.equal(await page.getAttribute('#sourceRevision','href'),url)
  assert.deepEqual(requests,Array.from({length:3},()=>['POST',url]))
  await page.click('#run')
  await ready()
  await see('From GitHub')
  await page.selectOption('#example','Tide')
  await ready()
  assert.equal(await editor.inputValue(),previous)
  assert.equal(await page.getAttribute('#sourceRevision','href'),null)
  await page.selectOption('#example','Project 1')
  await ready()
  await see('From GitHub')
  assert.equal(await page.getAttribute('#sourceRevision','href'),url)
  assert.equal(requests.length,3)

  // Reject foreign origins, implicit form submissions and oversized input at
  // the HTTP boundary before attempting to resolve a repository.
  const endpoint=origin+'/repository-source'
  const post=(body,headers={})=>fetch(endpoint,{method:'POST',
    headers:{'Content-Type':'application/json',Origin:origin,...headers},body})
  assert.equal((await post('{}',{Origin:'https://other.example'})).status,403)
  assert.equal((await post('{}',{'Content-Type':'text/plain'})).status,403)
  assert.equal((await post('x'.repeat(513))).status,413)
  assert.equal((await post('{"input":"https://example.com/a/b"}')).status,400)
})
