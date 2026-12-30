import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {deflateSync} from 'node:zlib'
import {strToU8,strFromU8,zipSync,unzipSync} from 'fflate'
import {importProject,xcodeArchive} from '../web/files.js'
import {imageIndex} from '../web/assets.js'
import {imageURL} from '../web/project.js'
import {languages,readCatalog} from '../web/locales.js'
import {playground,dropProject} from './playground.js'

function stream(text,dict=''){
  const raw=deflateSync(Buffer.from(text,'latin1'))
  return '<< '+dict+' /Length '+raw.length+' /Filter /FlateDecode >>\nstream\n'+raw.toString('latin1')+'\nendstream'
}
function pdf(operators,{box='0 0 32 32',more=[],page='',root='',pages='/Kids [3 0 R] /Count 1',trailer=''}={}){
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R '+root+' >>',
    '<< /Type /Pages '+pages+' /MediaBox ['+box+'] >>',
    '<< /Type /Page /Parent 2 0 R /Contents 4 0 R '+page+' >>',
    stream(operators),...more
  ]
  let bytes='%PDF-1.4\n',xref='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'
  for(const [i,body] of objects.entries()){
    xref+=String(bytes.length).padStart(10,'0')+' 00000 n \n'
    bytes+=(i+1)+' 0 obj\n'+body+'\nendobj\n'
  }
  const end='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R '+trailer+' >>\nstartxref\n'+bytes.length+'\n%%EOF'
  return Buffer.from(bytes+xref+end,'latin1')
}
const artwork=await WebAssembly.compile(await readFile('dist/artwork.wasm'))
const engine=new WebAssembly.Instance(artwork).exports
function render(data){
  const address=engine.reserve_file(data.length)
  assert(address)
  new Uint8Array(engine.memory.buffer,address,data.length).set(data)
  const length=engine.vector_svg()
  return length?Buffer.from(engine.memory.buffer,engine.extracted_bytes(),length).toString('utf8'):null
}
const tile='1 1 1 rg 0 0 32 32 re f'
test('The catalog renderer is a standalone module and never passes object strings to SVG',async()=>{
  assert.deepEqual(WebAssembly.Module.imports(artwork),[])
  assert.equal(engine.extract_text,undefined)
  const doc=await WebAssembly.compile(await readFile('dist/pdf.wasm'))
  assert.equal(WebAssembly.Module.exports(doc).some(e=>e.name==='vector_svg'),false)
  const source=pdf('q 0 0 29 29 re W n /Opacity gs /Item Do Q 1 0 0 RG 2 w 1 2 m 5 9 l S',{
    root:'/OpenAction 6 0 R',
    page:'/Resources << /XObject << /Item 5 0 R >> /ExtGState << /Opacity << /ca 0.5 >> >> >>',
    more:[stream(tile,'/Type /XObject /Subtype /Form /BBox [0 0 32 32] /Matrix [1 0 0 1 4 0]'),
      '<< /S /JavaScript /JS (https://example.com/</svg><script>) >>']
  })
  const svg=render(source)
  assert.match(svg,/^<svg .*width="32" height="32"/)
  assert.match(svg,/clipPath/)
  assert.match(svg,/matrix\(1 0 0 1 4 0\)/)
  assert.match(svg,/fill="#ffffff" fill-opacity="0.5"/)
  assert.match(svg,/stroke="#ff0000"/)
  assert.doesNotMatch(svg,/example\.com|javascript|script|onload|foreignObject/i)
})
test('The catalog renderer bounds graphics and rejects unsupported documents without poisoning its next read',()=>{
  const invalid=[
    pdf(tile,{page:'/Rotate 90'}), pdf(tile,{box:'0 0 0 32'}),pdf(tile,{box:'0 0 17000 32'}),
    pdf(tile,{pages:'/Kids [3 0 R 3 0 R] /Count 2'}),pdf(tile,{trailer:'/Encrypt 5 0 R'}),
    pdf('q '.repeat(33)+tile+' Q'.repeat(33)),pdf('1 0 0 1 0 0 cm '.repeat(70)+tile),
    pdf('NaN 1 2 rg '+tile),pdf('1e99 1 2 rg '+tile),pdf('q '+tile),
    pdf('BT (</svg><script>) Tj ET'),pdf('0 0 m '.repeat(50000)+'S'),
    pdf('/F Do',{page:'/Resources << /XObject << /F 5 0 R >> >>',
      more:[stream('/F Do','/Subtype /Form /BBox [0 0 10 10] /Resources << /XObject << /F 5 0 R >> >>')]})
  ]
  for(const [index,input] of invalid.entries())assert.equal(render(input),null,'Invalid graphic '+index)
  assert.match(render(pdf(tile)),/<path/)
})

const unit=value=>({stringUnit:{state:'translated',value}})
const catalog=label=>JSON.stringify({version:'1.0',sourceLanguage:'en',strings:{
  Same:{localizations:{en:unit(label),fr:unit(label+' FR')}}
}})
const source=String.raw`import SwiftUI
@main struct Demo: App {var body: some Scene { WindowGroup { Content() } }}
struct Content:View {
  @State var flipped=false
  var body:some View {
    VStack {
      Text(String(localized:"Same",table:"Labels"))
      Text(String(localized:"Same",table:"Places"))
      Image("Design/Tile").resizable().scaledToFit()
        .colorMultiply(flipped ? .blue : .red)
        .frame(width:60,height:60)
      Button("Switch") { flipped.toggle() }
    }
  }
}`
const path='Assets.xcassets/Design/'
const project=Buffer.from(zipSync({
  'App.swift':strToU8(source),
  'Not an asset.pdf':pdf(tile),
  'Labels.xcstrings':strToU8(catalog('Label')),
  'Places.xcstrings':strToU8(catalog('Place')),
  'InfoPlist.xcstrings':strToU8(catalog('Unused')),
  [path+'Contents.json']:strToU8('{"properties":{"provides-namespace":true}}'),
  [path+'Tile.imageset/Contents.json']:strToU8('{"images":[{"idiom":"universal","filename":"source.pdf"}]}'),
  [path+'Tile.imageset/source.pdf']:pdf(tile)
}))
const input=()=>new File([project],'Sample.zip')
test('PDF catalog namespaces and named string tables survive an Xcode export without changing the source',async()=>{
  const files=await importProject([input()])
  assert.deepEqual(files.map(f=>f.name).sort(),['App.swift','Labels.xcstrings','Places.xcstrings','Tile.pdf'])
  const asset=files.find(f=>f.name==='Tile.pdf')
  assert.equal(asset.namespace,'Design')
  assert.throws(()=>imageURL(asset),/PDF artwork decoder/)
  let calls=0
  const index=imageIndex(files,2,()=>{calls++;return 'decoded'})
  assert.equal(calls,0)
  assert.equal(index.get('Design/Tile').url,'decoded')
  assert.equal(index.get('Design/Tile.pdf').url,'decoded')
  assert.equal(calls,1)
  const locale=languages(files).table('fr-CA')
  assert(locale.includes('\x1dLabels\x1dSame\0Label FR'))
  assert(locale.includes('\x1dPlaces\x1dSame\0Place FR'))
  const reserved=JSON.parse(catalog('Example'))
  reserved.strings['\x1dPlaces\x1dSame']=reserved.strings.Same
  assert.throws(()=>readCatalog(JSON.stringify(reserved)))
  const output=xcodeArchive(files,await readFile('web/project.pbxproj','utf8'))
  const entries=Object.entries(unzipSync(output))
  assert.deepEqual(Buffer.from(entries.find(([name])=>name.endsWith('Tile.imageset/Tile.pdf'))[1]),pdf(tile))
  const metadata=entries.find(([name])=>name.endsWith('Tile.imageset/Contents.json'))
  assert.equal(JSON.parse(strFromU8(metadata[1])).images[0].scale,undefined)
  const back=await importProject([new File([output],'RoundTrip.zip')])
  for(const file of files)assert.equal(back.find(f=>f.name===file.name).source,file.source)
})

test('PDF assets render tinted layers on screen and in a saved frame', {timeout:100000},async t=>{
  const {page,origin,ui,ready,see,click}=await playground(t)
  await page.goto(origin)
  await ready()
  await dropProject(page,{name:'Catalog.zip',mimeType:'application/zip',buffer:project})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run'||!document.querySelector('#error').hidden)
  assert.equal(await page.isVisible('#error'),false,await page.innerText('#error'))
  await page.click('#run')
  await ready()
  await see('Label')
  await see('Place')
  const asset=ui.locator('[data-view=asset]')
  await asset.locator('img').evaluate(e=>e.decode())
  const channel=async (png,red)=>page.evaluate(async({base64,red})=>{
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
    const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
    const {width,height}=image
    const ctx=new OffscreenCanvas(width,height).getContext('2d')
    ctx.drawImage(image,0,0)
    image.close()
    const pixels=ctx.getImageData(0,0,width,height).data
    let saturated=0
    for(let i=0;i<pixels.length;i+=4){
      const r=pixels[i],b=pixels[i+2]
      if(red?r>220&&b<100:b>220&&r<100)saturated++
    }
    return {saturated,total:width*height}
  },{base64:png.toString('base64'),red})
  const before=await channel(await asset.screenshot(),true)
  assert(before.saturated>before.total*.8,JSON.stringify(before))
  await click('Switch')
  await page.waitForFunction(()=>document.querySelector('#screen [data-effect="multiply"]')?.dataset.mode?.startsWith('#00'))
  const after=await channel(await asset.screenshot(),false)
  assert(after.saturated>after.total*.8,JSON.stringify(after))
  assert.equal(await ui.locator('feColorMatrix').count(),1)
  await page.click('#display')
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#capture')])
  const saved=await channel(await readFile(await download.path()),false)
  assert(saved.saturated>10000,'Tinted artwork missing from saved frame '+JSON.stringify(saved))
})
