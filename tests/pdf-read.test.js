import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {deflateSync,constants} from 'node:zlib'

import {pdf} from './statements.js'
import {playground} from './playground.js'

test('Rust PDF module reads zlib statements from independent encoders and rejects oversized decoded streams',async()=>{
  const {instance:{exports:pdfReader}}=await WebAssembly.instantiate(await readFile('dist/pdf.wasm'))
  function read(data){
    const p=pdfReader.reserve_file(data.length)
    assert(p)
    new Uint8Array(pdfReader.memory.buffer,p,data.length).set(data)
    const bytes=pdfReader.extract_text()
    return bytes?Buffer.from(pdfReader.memory.buffer,pdfReader.extracted_bytes(),bytes).toString('utf8'):null
  }
  const lines=Array.from({length:700},(_,i)=>'Day '+(i%31+1)+' / Item '+i+' / '+(i*7.37).toFixed(2))
  const stream=lines.map(line=>'BT 1 0 0 1 40 440 Tm ('+line+') Tj T* ET').join('\n')
  for(const settings of [{level:0},{level:1},{level:9},{strategy:constants.Z_FIXED},{strategy:constants.Z_HUFFMAN_ONLY}]){
    const data=deflateSync(stream,settings)
    assert.equal(read(pdf(data)),lines.join('\n')+'\0')
    data[data.length-1]^=1
    assert.equal(read(pdf(data)),null)
  }
  const large=deflateSync(Buffer.alloc(8*1024*1024+1,32))
  assert.equal(read(pdf(large)),null)
  assert.equal(read(pdf(deflateSync('BT (Valid) Tj ET'))),'Valid\0')
})

test('Swift PDFKit selection preserves UTF-16 ranges, page boxes, text matrices and advances',{timeout:100000},async t=>{
  const {page,ui,origin,see,ready}=await playground(t)
  const stream=`q 2 0 0 2 10 20 cm BT /F1 10 Tf 13 TL 1 0 0 1 15 40 Tm
    <FEFF51658D26D83DDCDD> Tj T* [(Item) -360 (25.00)] TJ ET Q
    BT /F1 12 Tf 0 1 -1 0 120 320 Tm (Vertical) Tj ET`
  const data=pdf(deflateSync(stream),'/FlateDecode','/MediaBox [-10 12 390 612]','/CropBox [20 50 350 525]')
  await page.goto(origin)
  await see('750 ml')
  await page.fill('#source',`import SwiftUI
import PDFKit
import Foundation
@main struct Read:App {
  var body:some Scene {WindowGroup {Text(validate())}}
  func validate()->String{
    let data=Data(base64Encoded:"${data.toString('base64')}")!
    guard let page=PDFDocument(data:data)?.page(at:0) else{return "invalid doc"}
    guard
      page.string=="入账📝\\nItem 25.00\\nVertical",
      page.numberOfCharacters==24,
      page.bounds(for:.mediaBox)==CGRect(x:-10,y:12,width:400,height:600),
      page.bounds(for:.cropBox).height==475 else{return String(describing:page.string)+String(page.numberOfCharacters)+String(describing:page.bounds(for:.mediaBox))}
    guard let memo=page.selection(for:NSRange(location:2,length:2)),
      memo.string=="📝",memo.bounds(for:page).minX==80,
      page.characterBounds(at:0).minY==96,
      page.characterBounds(at:5).minY==70,
      page.characterBounds(at:10).minX>page.characterBounds(at:8).maxX,
      page.characterBounds(at:16).minY==320,
      page.characterBounds(at:22).minY>page.characterBounds(at:16).minY,
      page.selection(for:NSRange(location:1,length:Int.max))==nil else{return [0,2,5,8,10,16,22].map{String(describing:page.characterBounds(at:$0))}.joined(separator:" | ")}
    return "Positioned 24 UTF-16 units"
  }
}`)
  await page.click('#run')
  await ready()
  assert.equal((await ui.innerText()).trim(),'Positioned 24 UTF-16 units')
})
