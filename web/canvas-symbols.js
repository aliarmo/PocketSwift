// An unmodified Canvas symbol is rasterized once at its Swift natural size.
// Compare its complete drawing description rather than just its tag. A palette
// or model change can alter any existing symbol without changing its identity.
import { drawSymbolGlyph } from './symbols.js'

const decoder=new TextDecoder()
const caches=new WeakMap()
const maxPixels=4*1024*1024
const paint=rgba=>'#'+rgba.toString(16).padStart(8,'0')
const same=(a,b)=>{
  if(a.length!==b.length)return false
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false
  return true
}
function newSurface(width,height){
  const surface=document.createElement('canvas')
  surface.width=width
  surface.height=height
  return surface
}
function drawDefinition(surface,words,scale){
  const f=new Float32Array(words.buffer,words.byteOffset,words.length)
  const output=surface.getContext('2d')
  let layer,ctx=output,blur=0
  const flush=()=>{
    if(!blur)return
    output.save()
    output.resetTransform()
    output.filter='blur('+blur*scale+'px)'
    output.drawImage(layer,0,0)
    output.restore()
  }
  for(let i=0;i+9<=words.length;){
    const kind=words[i],color=paint(words[i+1])
    const x=f[i+2],y=f[i+3],w=f[i+4],h=f[i+5],r=f[i+6],line=f[i+8]
    const radius=Math.max(0,Math.min(96,f[i+7]))
    if(radius!==blur){
      flush()
      blur=radius
      if(blur){
        layer??=newSurface(surface.width,surface.height)
        ctx=layer.getContext('2d')
        ctx.resetTransform()
        ctx.clearRect(0,0,layer.width,layer.height)
      }else ctx=output
    }
    i+=9
    ctx.setTransform(scale,0,0,scale,0,0)
    ctx.fillStyle=ctx.strokeStyle=color
    if(kind===4||kind===5){
      const bytes=words[i++]
      if(!Number.isInteger(bytes)||bytes>(words.length-i)*4)throw Error('Invalid symbol text.')
      const name=decoder.decode(new Uint8Array(words.buffer,words.byteOffset+i*4,bytes))
      i+=Math.ceil(bytes/4)
      if(kind===4){
        ctx.font=(Math.abs(line)||400)+' '+Math.max(1,r)+'px '+(line<0?'ui-monospace, monospace':'-apple-system, system-ui, sans-serif')
        ctx.textAlign='center'
        ctx.textBaseline='middle'
        if(w>0)ctx.fillText(name,x,y,w)
      }else drawSymbolGlyph(ctx,name,x,y,w,h)
      continue
    }
    if(!(w>0 && h>0))continue
    ctx.beginPath()
    if(kind===1)ctx.roundRect(x-w/2,y-h/2,w,h,Math.max(0,r))
    else if(kind===2)ctx.ellipse(x,y,w/2,h/2,0,0,Math.PI*2)
    else if(kind===3)ctx.arc(x,y,Math.min(w,h)/2,0,Math.PI*2)
    if(line>0){ctx.lineWidth=line;ctx.stroke()}
    else ctx.fill()
  }
  flush()
}

export function defineSymbol(ctx,id,w,h,words){
  if(!(w>0 && h>0) || !Number.isFinite(w+h))return
  let cache=caches.get(ctx)
  if(!cache)caches.set(ctx,cache={pixels:0,map:new Map()})
  const scale=Math.min(2,Math.max(1,ctx.getTransform().a),1024/Math.max(w,h))
  const width=Math.ceil(w*scale),height=Math.ceil(h*scale)
  let entry=cache.map.get(id)
  if(entry && entry.w===w && entry.h===h && entry.scale===scale && same(words,entry.words)){
    cache.map.delete(id)
    cache.map.set(id,entry)
    return
  }
  function evict(key){
    const {surface}=cache.map.get(key)
    cache.pixels-=surface.width*surface.height
    cache.map.delete(key)
    surface.width=0
  }
  if(entry)evict(id)
  while(cache.pixels+width*height>maxPixels || cache.map.size>=128)evict(cache.map.keys().next().value)
  const surface=newSurface(width,height)
  drawDefinition(surface,words,scale)
  cache.pixels+=width*height
  // Retain no view into a much larger frame buffer.
  cache.map.set(id,{w,h,scale,surface,words:words.slice()})
}
export function stamp(ctx,id,x,y,w,h,opacity){
  const entry=caches.get(ctx)?.map.get(id)
  if(!entry || !(opacity>0))return
  const previous=ctx.globalAlpha
  ctx.globalAlpha=previous*Math.min(1,opacity)
  ctx.drawImage(entry.surface,x,y,w,h)
  ctx.globalAlpha=previous
}
