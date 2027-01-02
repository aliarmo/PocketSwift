// A player accepts container bytes, never a URL to hand to the browser.
// In particular, HTML pages and network playlists must not be followed.
const types={
  wav:'audio/wav',mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',
  mp4:'video/mp4',mov:'video/quicktime',m4v:'video/mp4',webm:'video/webm',
}
export function mediaType(name){
  const extension=name.slice(name.lastIndexOf('.')+1).toLowerCase()
  if(name.includes('.')&&Object.hasOwn(types,extension))return types[extension]
}
export const mediaFile=name=>!!mediaType(name)
export const modelFile=name=>/\.usdz$/i.test(name)
// Bundle files kept as base64.
export const binaryFile=name=>mediaFile(name)||modelFile(name)
export function inspectMedia(image,file){
  const bytes=mediaBytes(file.source)
  const label=file.name+' · '+Math.ceil(bytes.length/1024)+' KiB'
  if(modelFile(file.name)){
    image.removeAttribute('src')
    image.alt=label
    return ''
  }
  const type=containerType(bytes,mediaType(file.name))
  const player=document.createElement(type?.startsWith('video/')?'video':'audio')
  const src=URL.createObjectURL(new Blob([bytes],{type}))
  image.hidden=true
  image.removeAttribute('src')
  player.controls=true
  player.preload='metadata'
  player.playsInline=true
  player.disableRemotePlayback=true
  player.style.cssText='max-width:100%;max-height:82%;border-radius:6px'
  player.setAttribute('aria-label',file.name)
  image.after(player)
  player.src=src
  image.clearMedia=()=>{
    player.pause()
    player.removeAttribute('src')
    player.load()
    player.remove()
    URL.revokeObjectURL(src)
    image.clearMedia=undefined
    image.hidden=false
  }
  return label
}
export function containerType(bytes,hint=''){
  if(!bytes || bytes.length<12)return
  const at=(start,word)=>[...word].every((c,i)=>bytes[start+i]===c.charCodeAt(0))
  if(at(0,'RIFF')&&at(8,'WAVE'))return types.wav
  if(at(4,'ftyp')){
    if(at(8,'M4A ')||at(8,'M4B '))return types.m4a
    if(at(8,'qt  '))return types.mov
    return hint===types.m4a?hint:types.mp4
  }
  if(bytes[0]===26 && bytes[1]===69 && bytes[2]===223 && bytes[3]===163)return types.webm
  if(at(0,'ID3'))return types.mp3
  if(bytes[0]===255 && (bytes[1]&224)===224)return (bytes[1]&6)===0?types.aac:types.mp3
}
export function mediaBytes(text){
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text)
  const buffer=atob(text),bytes=new Uint8Array(buffer.length)
  for(let i=0;i<bytes.length;i++)bytes[i]=buffer.charCodeAt(i)
  return bytes
}
export function bundleMedia(address,files){
  let url
  try{url=new URL(address)}catch{return}
  if(url.protocol!=='file:' || url.host || url.search || url.hash)return
  const match=/^\/Pocket(?:\.([A-Za-z][A-Za-z0-9_]*))?\.bundle\/([^/]+)$/.exec(url.pathname)
  if(!match)return
  let name
  try{name=decodeURIComponent(match[2])}catch{return}
  if(name.includes('/')||!mediaFile(name))return
  const file=files.find(file=>file.name===name&&file.module===match[1])
  if(file?.source)return mediaBytes(file.source)
}
