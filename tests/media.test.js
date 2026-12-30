import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {zipSync,unzipSync,strToU8} from 'fflate'
import {importProject,xcodeArchive} from '../web/files.js'
import {browserInputs,validate} from '../web/project.js'
import {containerType,bundleMedia} from '../web/media.js'
import {dropProject,playground} from './playground.js'

const name='Solar eclipse.webm'
const fixtures=JSON.parse(await readFile('docs/Transit.responses.json','utf8'))
const source=fixtures.responses['https://preview.example/eclipse.webm'].base64
const movie=Buffer.from(source,'base64')
const app=String.raw`import SwiftUI
import AVKit
import Foundation

struct Screen:View {
  let url=Bundle.main.url(forResource:"Solar eclipse",withExtension:"webm")!
  @State private var player:AVPlayer?
  @State private var report=""
  @State private var showPlayer=true
  var body:some View {
    VStack {
      if showPlayer {
        VideoPlayer(player:player).frame(height:210)
      }
      Text(report)
      Button("Seek"){
        player?.seek(to:CMTime(seconds:3.5,preferredTimescale:600))
      }
      Button("Replay"){player?.play()}
      Button("Pause"){player?.pause()}
      Button("Time"){
        if let player=player,let item=player.currentItem,item.status == .readyToPlay {
          report="Playback \(Int(player.currentTime().seconds)) / \(Int(item.duration.seconds))"
        }
      }
      Button("Remove"){showPlayer=false}
    }.onAppear {
      let queue=DispatchQueue(label:"app.cache",attributes:.concurrent)
      var count=0
      queue.async(flags:.barrier){count=(try? Data(contentsOf:url).count) ?? 0}
      report=queue.sync{"Bytes \(count)"}
      player=AVPlayer(url:url)
    }
  }
}
@main struct AppEntry:App {var body:some Scene {WindowGroup{Screen()}}}
`
const payload=zipSync({'App.swift':strToU8(app),[name]:movie})
const local='file:///Pocket.bundle/Solar%20eclipse.webm'

test('Binary bundle resources survive export and stay out of browser compilation',async()=>{
  const files=await importProject([new File([payload],'Test.zip')])
  assert.equal(files.find(f=>f.name===name)?.source,source)
  assert.equal(containerType(movie),'video/webm')
  assert.deepEqual(Buffer.from(bundleMedia(local,files)),movie)
  assert.equal(bundleMedia('file:///etc/Solar%20eclipse.webm',files),undefined)
  assert.equal(bundleMedia('file:///Pocket.bundle/sub/Solar%20eclipse.webm',files),undefined)
  assert.equal(bundleMedia('https://preview.example/eclipse.webm',files),undefined)
  const exported=xcodeArchive(files,await readFile('web/project.pbxproj','utf8'))
  assert.deepEqual(Buffer.from(unzipSync(exported)['Pocket/'+name]),movie)
  const roundTrip=await importProject([new File([exported],'Pocket.zip')])
  assert.deepEqual(Buffer.from(bundleMedia(local,roundTrip)),movie)
  const inputs=browserInputs(files)
  assert.deepEqual(inputs.find(f=>f.name===name),{name,artworkReference:true})
  assert.throws(()=>validate(inputs))
  validate(inputs,{artworkReferences:true})
  const playlist=Buffer.from('#EXTM3U\nhttps://example.invalid/media').toString('base64')
  assert.throws(()=>validate([{name:'App.swift',source:app},{name,source:playlist}]),/supported audio or video/)
})

test('AVKit decodes a bundled video, runs a queue barrier, seeks and releases the object URL',{timeout:90000},async t=>{
  const {page,origin,click,see,ui,ready}=await playground(t)
  await page.addInitScript(()=>{
    const revoke=URL.revokeObjectURL.bind(URL)
    window.released=[]
    URL.revokeObjectURL=url=>{window.released.push(url);revoke(url)}
  })
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Local.zip',mimeType:'application/zip',buffer:Buffer.from(payload)})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.selectOption('#files',name)
  await page.waitForFunction(()=>document.querySelector('#resource video')?.videoWidth>0)
  await page.selectOption('#files','App.swift')
  assert.equal(await page.locator('#resource video').count(),0)
  const sent=page.waitForRequest(origin+'/compile')
  await page.click('#run')
  assert((await sent).postDataBuffer().length<10000)
  await ready()
  page.setDefaultTimeout(6000)
  await see('Bytes '+movie.length)
  const video=ui.locator('video')
  await page.waitForFunction(()=>document.querySelector('#screen video')?.duration===9)
  const url=await video.evaluate(v=>v.currentSrc)
  await click('Seek')
  await page.waitForFunction(()=>Math.abs(document.querySelector('#screen video').currentTime-3.5)<.01)
  await click('Time')
  await see('Playback 3 / 9')
  await click('Replay')
  await page.waitForFunction(()=>document.querySelector('#screen video').currentTime>3.7)
  await click('Pause')
  await page.waitForFunction(()=>document.querySelector('#screen video').paused)
  await click('Remove')
  await video.waitFor({state:'detached'})
  assert(await page.evaluate(url=>window.released.includes(url),url))
  assert.equal(await page.locator('dialog.preview-request').count(),0)
})
