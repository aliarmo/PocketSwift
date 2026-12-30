import assert from 'node:assert/strict'

// Decode and schedule with real browser AudioBuffers. Route all sources
// into a finite offline graph so the test never plays sound on the host.
export function observeAudio(){
  const renderer=new OfflineAudioContext(2,44100*4,44100)
  const start=performance.now()
  const notes=window.scheduledSounds=[]
  window.AudioContext=class {
    get currentTime(){return (performance.now()-start)/1000}
    get destination(){return renderer.destination}
    get state(){return 'running'}
    createGain(){return renderer.createGain()}
    createBuffer(...args){return renderer.createBuffer(...args)}
    createBufferSource(){
      const node=renderer.createBufferSource()
      const play=node.start.bind(node),stop=node.stop.bind(node)
      const record={}
      node.start=at=>{
        const channel=node.buffer.getChannelData(0)
        const peak=channel.reduce((v,sample)=>Math.max(v,Math.abs(sample)),0)
        notes.push(Object.assign(record,{at,peak,frames:channel.length,rate:node.buffer.sampleRate}))
        play(at)
      }
      node.stop=()=>{record.stopped=true;stop()}
      return node
    }
    async close(){window.audioClosed=true}
  }
}

export async function metronome({ui,role,click,page,files}){
  await page.evaluate(observeAudio)
  assert.equal(files.filter(f=>f.name.endsWith('.wav')).length,55)
  const tempo=role('spinbutton','Tempo')
  const bpm=async value=>tempo.and(ui.locator('[aria-valuenow="'+value+'"]')).waitFor()
  await bpm(60)
  await tempo.press('ArrowUp')
  await bpm(61)
  await tempo.press('ArrowDown')
  await bpm(60)
  await click('Start')
  await page.waitForFunction(()=>window.scheduledSounds.length>=3)
  await click('Stop')
  await role('button','Start').waitFor()
  const notes=await page.evaluate(()=>window.scheduledSounds)
  assert(notes.every(n=>n.stopped && n.peak>0 && n.peak<=1 && n.rate===44100))
  assert.notEqual(notes[0].frames,notes[1].frames)
  assert.equal(notes[0].frames,notes[2].frames)
  for(let i=1;i<3;i++)assert(Math.abs(notes[i].at-notes[i-1].at-.5)<.035,JSON.stringify(notes))
  await click('Sound')
  await role('button','Click Cowbell').click()
  await role('button',/^Classic Wooden/).click()
  await role('button',/^Classic Wooden.*checkmark/).waitFor()
  await page.waitForFunction(n=>window.scheduledSounds.length>n,notes.length)
  assert.notEqual(await page.evaluate(()=>window.scheduledSounds.at(-1).frames),notes[0].frames)
  await click('‹ Back')
  await role('button','Click Classic').waitFor()
  await click('Done')
  await role('button','Start').waitFor()
  await page.click('#display')
  await page.locator('#motionControls summary').click()
  await page.locator('#tiltRoll').fill('25')
  await page.locator('#tiltReset').click()
  await page.click('#closeDisplay')
  return '55 WAV resources → keyboard 60 / 61 BPM → eighth notes every 500 ms → stop → change click sound → simulate tilt'
}
