// A structured clone of a selected File is a handle, not its contents.
// Read it only on loadTransferable from the app's dedicated Worker.
export function photoBridge(memory,wasm=WebAssembly,scene) {
  const files = new Map()
  let total = 0,
    token = 0,
    newBytes = 0
  const produced = []
  const mib = 1024 ** 2
  const suspend=typeof wasm.Suspending==='function'&&typeof wasm.promising==='function'
  let encoded
  let bitmap
  function beginBitmap(width,height){
    bitmap=width>0&&height>0&&width<=16384&&height<=16384&&width*height<=16*mib?
      {width,height,commands:[],bytes:0,images:new Map()}:undefined
  }
  function fillBitmap(x,y,w,h,r,g,b,a){
    if(!bitmap||![x,y,w,h,r,g,b,a].every(Number.isFinite))return
    const color=[r,g,b].map(c=>Math.round(255*Math.min(1,Math.max(c,0))))
    bitmap.commands.push({rect:[x,y,w,h],fill:'rgba('+color.join(',')+','+Math.min(1,Math.max(a,0))+')'})
  }
  function drawBitmap(key,ptr,size,x,y,w,h){
    if(!bitmap||![x,y,w,h].every(Number.isFinite))return
    if(!bitmap.images.has(key)){
      const blob=ptr&&size>0?new Blob([new Uint8Array(memory(),ptr,size)]):files.get(key)
      if(!blob||bitmap.bytes+blob.size>64*mib){bitmap=undefined;return}
      bitmap.bytes+=blob.size
      bitmap.images.set(key,blob)
    }
    bitmap.commands.push({rect:[x,y,w,h],key})
  }
  async function finishBitmap(){
    const job=bitmap
    bitmap=encoded=undefined
    if(!job)return 0
    try{
      const canvas=new OffscreenCanvas(job.width,job.height)
      const ctx=canvas.getContext('2d')
      let pixels=0
      for(const cmd of job.commands){
        if(cmd.fill){
          ctx.fillStyle=cmd.fill
          ctx.fillRect(...cmd.rect)
        }else{
          const image=await createImageBitmap(job.images.get(cmd.key))
          try{
            pixels+=image.width*image.height
            if(image.width>16384||image.height>16384||pixels>64*mib)return 0
            ctx.drawImage(image,...cmd.rect)
          }finally{image.close()}
        }
      }
      const blob=await canvas.convertToBlob({type:'image/png'})
      if(blob.size>32*mib)return 0
      encoded=new Uint8Array(await blob.arrayBuffer())
      return encoded.length
    }catch{return 0}
  }
  // Barcode pixels never leave the worker. Feed a bounded number of scan
  // lines to the Rust reader, starting at the image center in both axes.
  async function barcode(id,ptr,length,formats,output){
    if(!output||length<0||length>32*mib||!scene)return -1
    if(!formats)return 0
    const file=ptr&&length?new Blob([new Uint8Array(memory(),ptr,length)]):files.get(id)
    if(!file)return -1
    let image
    try{
      image=await createImageBitmap(file)
      if(!image.width||!image.height||image.width*image.height>16*mib)return -1
      const ratio=Math.min(1,4096/Math.max(image.width,image.height))
      const w=Math.max(1,Math.round(image.width*ratio)),h=Math.max(1,Math.round(image.height*ratio))
      const canvas=new OffscreenCanvas(w,h)
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      ctx.drawImage(image,0,0,w,h)
      const rust=scene()
      for(let pass=0;pass<21;pass++){
        const f=(10+(pass%2?1:-1)*Math.ceil(pass/2)+.5)/21
        for(const cross of [false,true]){
          const size=cross?h:w
          const address=rust.barcode_pixels(size)
          if(!address)continue
          const line=cross?ctx.getImageData(Math.floor(w*f),0,1,h):ctx.getImageData(0,Math.floor(h*f),w,1)
          new Uint8Array(rust.memory.buffer,address,size*4).set(line.data)
          const kind=rust.barcode_scan(formats)
          if(kind){
            new Uint8Array(memory(),output,13).set(new Uint8Array(rust.memory.buffer,rust.barcode_digits(),13))
            return kind
          }
        }
      }
      return 0
    }catch{return -1}
    finally{image?.close()}
  }
  function encode(id,ptr,length,quality,maxDimension=0){
    encoded=undefined
    if(!Number.isFinite(quality)||length<0||length>32*mib||maxDimension<0||maxDimension>16384)return 0
    const file=ptr&&length?new Blob([new Uint8Array(memory(),ptr,length)]):files.get(id)
    if(!file)return 0
    const jpeg=quality>=0
    // No async stack switching on this browser. Return only a file already
    // in the requested format, never mislabel PNG bytes as JPEG.
    if(!suspend){
      if(maxDimension)return 0
      const bytes=new Uint8Array(new FileReaderSync().readAsArrayBuffer(file))
      if(jpeg ? bytes[0]!==255||bytes[1]!==216 : bytes[0]!==137||bytes[1]!==80||bytes[2]!==78||bytes[3]!==71)return 0
      encoded=bytes
      return bytes.length
    }
    return transcode(file,jpeg?'image/jpeg':'image/png',quality,maxDimension)
  }
  async function transcode(file,type,quality,maxDimension){
    let image
    try{
      image=await createImageBitmap(file)
      if(image.width>16384||image.height>16384||image.width*image.height>16*1024*1024)return 0
      const ratio=maxDimension?Math.min(1,maxDimension/Math.max(image.width,image.height)):1
      const width=Math.max(1,Math.round(image.width*ratio)),height=Math.max(1,Math.round(image.height*ratio))
      const canvas=new OffscreenCanvas(width,height)
      const ctx=canvas.getContext('2d',{alpha:type!=='image/jpeg'})
      ctx.drawImage(image,0,0,width,height)
      const blob=await canvas.convertToBlob({type,quality})
      if(blob.type!==type||blob.size>32*mib)return 0
      encoded=new Uint8Array(await blob.arrayBuffer())
      return encoded.length
    }catch{return 0}
    finally{image?.close()}
  }
  return {
    select(id, file) {
      if (file.size > 32 * mib) return
      files.set(id, file)
      total += file.size
      while (files.size > 32 || total > 64 * mib) {
        const [key, old] = files.entries().next().value
        total -= old.size
        files.delete(key)
      }
    },
    imports: {
      beginBitmap,fillBitmap,drawBitmap,
      finishBitmap:suspend?new wasm.Suspending(finishBitmap):()=>{bitmap=undefined;return 0},
      encode:suspend?new wasm.Suspending(encode):encode,
      barcode:suspend?new wasm.Suspending(barcode):()=>-1,
      copyEncoded(ptr,length){
        const bytes=encoded
        encoded=undefined
        if(!ptr||!bytes||length!==bytes.length)return 0
        new Uint8Array(memory(),ptr,length).set(bytes)
        return length
      },
      read(id, ptr, size) {
        const file = files.get(id)
        if (!file) return 0
        if (!ptr) return file.size
        if (size !== file.size) return 0
        const bytes = new FileReaderSync().readAsArrayBuffer(file)
        new Uint8Array(memory(), ptr, size).set(new Uint8Array(bytes))
        return size
      },
      image(ptr, size) {
        if (
          !ptr ||
          size <= 0 ||
          size > 32 * mib ||
          newBytes + size > 64 * mib ||
          produced.length >= 32
        )
          return 0
        const bytes = new Uint8Array(memory(), ptr, size).slice()
        newBytes += size
        produced.push({ id: --token, bytes })
        return token
      },
    },
    drain() {
      if (!produced.length) return
      newBytes = 0
      return produced.splice(0)
    },
  }
}
