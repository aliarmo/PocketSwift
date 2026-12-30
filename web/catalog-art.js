import binary from '../dist/artwork.wasm'
import {encodeImage} from './assets.js'
import {imageURL} from './project.js'

// Convert only catalog PDFs that an app (or the source inspector) displays.
// Never pass a raw PDF to a browser plug-in. This instance has no host imports.
let converter
const cache=new WeakMap()
const overBudget=()=>{throw Error('The selected PDF artwork exceeds 32 MiB of expanded graphics.')}
function convert(file,remaining){
  const hit=cache.get(file)
  if(hit?.source===file.source){
    if(hit.length>remaining)overBudget()
    return hit
  }
  converter??=new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(file.source):
    Uint8Array.from(atob(file.source),ch=>ch.charCodeAt(0))
  const data=converter.reserve_file(bytes.length)
  if(!data)return
  new Uint8Array(converter.memory.buffer,data,bytes.length).set(bytes)
  const length=converter.vector_svg()
  if(!length)return
  if(length>remaining)overBudget()
  const svg=new Uint8Array(converter.memory.buffer,converter.extracted_bytes(),length)
  const entry={url:'data:image/svg+xml;base64,'+encodeImage(svg),length,source:file.source}
  cache.set(file,entry)
  return entry
}
export function artworkDecoder(){
  let remaining=32*1024*1024
  return file=>{
    if(!/\.pdf$/i.test(file.name))return imageURL(file)
    const item=convert(file,remaining)
    if(!item)throw Error('Cannot preview this catalog PDF. Use static, single-page vector artwork or a PNG. '+file.name)
    remaining-=item.length
    return item.url
  }
}
export function inspectArtwork(image,file,onError){
  image.alt=file.name
  try{image.src=artworkDecoder()(file)}
  catch(error){
    image.removeAttribute('src')
    image.alt=error.message
    onError?.(error.message)
  }
}
