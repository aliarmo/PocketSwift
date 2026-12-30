import binary from '../dist/pdf.wasm'

// The Swift overlay only calls begin when an application requests PDF data.
// Reuse a compiled module, but release the output heap once Swift copies it.
export function pdfRenderer(memory){
  let wasm,pdf,length,reader,extracted
  function instance(){
    wasm??=new WebAssembly.Module(binary)
    return new WebAssembly.Instance(wasm).exports
  }
  return {
    // Use an isolated instance. A nested decode must not clobber the PDF
    // being written or the pending page extraction.
    inflate(address,bytes,output,capacity){
      if(bytes<=0||capacity<=0||bytes>16*1024*1024||capacity>16*1024*1024)return 0
      const decoder=instance(),input=decoder.reserve_file(bytes)
      if(!input)return 0
      new Uint8Array(decoder.memory.buffer,input,bytes).set(new Uint8Array(memory(),address,bytes))
      const n=decoder.inflate_raw(capacity)
      if(n)new Uint8Array(memory(),output,n).set(new Uint8Array(decoder.memory.buffer,decoder.extracted_bytes(),n))
      return n
    },
    extract(address,bytes,positions){
      reader=instance()
      const start=reader.reserve_file(bytes)
      if(!start){reader=undefined;return 0}
      new Uint8Array(reader.memory.buffer,start,bytes).set(new Uint8Array(memory(),address,bytes))
      extracted=positions?reader.extract_positions():reader.extract_text()
      if(!extracted)reader=undefined
      return extracted
    },
    copyExtracted(address,bytes){
      if(!reader||bytes!==extracted)return
      new Uint8Array(memory(),address,bytes).set(new Uint8Array(reader.memory.buffer,reader.extracted_bytes(),bytes))
      reader=undefined
    },
    begin(width,height){
      pdf=instance()
      pdf.begin(width,height)
    },
    page(){pdf?.page()},
    line(...args){pdf?.line(...args)},
    text(address,bytes,...args){
      if(!pdf)return
      const data=pdf.reserve_text(bytes)
      if(!data)return
      new Uint8Array(pdf.memory.buffer,data,bytes).set(new Uint8Array(memory(),address,bytes))
      pdf.text(...args)
    },
    finish(){
      length=pdf?.finish()??0
      if(!length)pdf=undefined
      return length
    },
    copy(address,size){
      if(!pdf || size!==length)return
      new Uint8Array(memory(),address,size).set(new Uint8Array(pdf.memory.buffer,pdf.bytes(),size))
      pdf=undefined
    }
  }
}
