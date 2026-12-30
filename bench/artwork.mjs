// Opt-in macOS reference rendering. Only this repository's helper is run.
// Do not install, build, launch or invoke any scripts from the archive.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdir,readFile,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {loadProject} from '../offline.js'
import {archive,cache} from '../tests/repositories.js'
import {catalogKey} from '../web/project.js'

assert.equal(process.platform,'darwin','Core Graphics is required for the Apple reference images.')
const output='dist/compatibility'
const pins=JSON.parse(await readFile('tests/upstream.json','utf8'))
const pin=pins.find(p=>p.repo==='apple/sample-backyard-birds')
await mkdir(cache,{recursive:true})
const {path}=await archive(pin)
const files=(await loadProject(path)).filter(f=>f.name.endsWith('.pdf'))
assert.equal(files.length,104)
const folder=await mkdtemp(join(tmpdir(),'pocketswift-art-'))
let browser
try{
  for(const [i,file] of files.entries())
    await writeFile(join(folder,i+'.pdf'),Buffer.from(file.source,'base64'))
  await promisify(execFile)('xcrun',['swift',resolve('bench/artwork.swift'),String(files.length)],
    {cwd:folder,timeout:120000})
  const decoder=await build({entryPoints:['web/catalog-art.js'],bundle:true,write:false,
    format:'iife',globalName:'Renderer',loader:{'.wasm':'binary'}})
  browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'})
  const page=await browser.newPage()
  await page.route('**/*',route=>route.abort())
  await page.addScriptTag({content:decoder.outputFiles[0].text})
  await page.evaluate(()=>{window.decodeArtwork=window.Renderer.artworkDecoder()})
  const results=[]
  for(const [i,file] of files.entries()){
    const png=await readFile(join(folder,i+'.png'),'base64')
    const result=await page.evaluate(async({file,png})=>{
      const web=new Image(),apple=new Image()
      const start=performance.now()
      const svg=window.decodeArtwork(file)
      const milliseconds=performance.now()-start
      web.src=svg
      apple.src='data:image/png;base64,'+png
      await Promise.all([web.decode(),apple.decode()])
      const canvas=document.createElement('canvas')
      canvas.width=apple.width
      canvas.height=apple.height
      const ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'})
      function pixels(image){
        const {width,height}=canvas
        ctx.clearRect(0,0,width,height)
        ctx.drawImage(image,0,0,width,height)
        return ctx.getImageData(0,0,width,height).data
      }
      const a=pixels(web),b=pixels(apple)
      let weight=0,ink=0,paint=0,total=0,alpha=0
      for(let j=0;j<a.length;j+=4){
        const x=a[j+3]/255,y=b[j+3]/255
        weight+=Math.max(x,y)
        ink+=y
        paint+=x
        alpha+=Math.abs(x-y)
        total+=Math.abs(x-y)
        for(let channel=0;channel<3;channel++)
          total+=Math.abs(a[j+channel]*x-b[j+channel]*y)/255
      }
      if(!ink||!paint)throw Error('Blank rendering of '+file.name)
      return {width:canvas.width,height:canvas.height,milliseconds,
        rgbaPercent:100*total/(4*weight),alphaPercent:100*alpha/weight,inkRatio:paint/ink}
    },{png,file})
    results.push({asset:catalogKey(file),...result})
  }
  results.sort((a,b)=>a.rgbaPercent-b.rgbaPercent)
  const mid=Math.floor(results.length/2)
  const summary={
    repo:pin.repo,commit:pin.commit,chrome:browser.version(),count:results.length,
    reference:'Core Graphics, sRGB, media box, up to 3x or 512 px on the longer edge',
    metric:'Sum of absolute differences in premultiplied sRGB and alpha divided by four times the sum of per-pixel maximum alpha, in percent',
    medianPercent:(results[mid-1].rgbaPercent+results[mid].rgbaPercent)/2,
    worstPercent:results.at(-1).rgbaPercent,worstAsset:results.at(-1).asset,
    decodeMs:results.reduce((sum,r)=>sum+r.milliseconds,0)
  }
  await mkdir(output,{recursive:true})
  await writeFile(join(output,'artwork.json'),JSON.stringify({...summary,results},null,2)+'\n')
  console.log(summary)
  assert(summary.medianPercent<1,'Median normalized RGBA error exceeded the catalog regression threshold')
  assert(summary.worstPercent<5,'A catalog image exceeded the per-image regression threshold')
}finally{
  await browser?.close()
  await rm(folder,{recursive:true,force:true})
}
