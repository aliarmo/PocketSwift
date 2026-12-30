import {host,upload} from './host.js'

// A stop is an RGBA literal or the current tint, followed by an optional
// normalized offset. Accept the older evenly spaced representation too.
export function gradientStops(tokens) {
  return tokens.map((token,i) => {
    const [color,fraction]=token.split('@')
    const position=Number.isFinite(+fraction)?Math.min(1,Math.max(0,+fraction)):i/Math.max(1,tokens.length-1)
    return {color:color==='tint'?'var(--ink, #0088ff)':/^#[a-f0-9]{8}$/i.test(color)?color:'transparent',position}
  })
}
export function cssGradient(angle,...tokens){
  const stops=gradientStops(tokens)
  if(!stops.length)return 'none'
  if(stops.length===1)stops.push({...stops[0],position:1})
  return 'linear-gradient('+Number(angle)+'rad,'+stops.map(({color,position})=>color+' '+position*100+'%').join(',')+')'
}
export function fillGradient(el,paint,tokens){
  for(const {color,position} of gradientStops(tokens)){
    paint.addColorStop(position,color.startsWith('var(')?getComputedStyle(el).getPropertyValue('--ink').trim()||'#0088ff':color)
  }
  return paint
}
let rasterizer
const meshes=new WeakMap()
function meshPaint(el,ctx,w,h,fields){
  const [cols,rows,background,smooth]=fields
  if(!(cols>=2&&cols<=64&&rows>=2&&rows<=64&&fields.length===4+3*cols*rows&&w>0&&h>0))
    return 'transparent'
  const tint=fields.includes('tint')?getComputedStyle(el).getPropertyValue('--ink').trim():''
  const cache=meshes.get(el)
  if(cache?.fields===fields&&cache.w===w&&cache.h===h&&cache.tint===tint)return cache.pattern
  const data=[]
  function color(value){
    const literal=value==='tint'?tint||'#0088ff':value
    const n=/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(literal)
      ? parseInt(literal.slice(1)+(literal.length===7?'ff':''),16):0
    data.push(n>>>24,n>>>16&255,n>>>8&255,n&255)
  }
  color(background)
  for(let i=4;i<fields.length;i+=3){
    data.push(+fields[i],+fields[i+1])
    color(fields[i+2])
  }
  // Mesh colors vary slowly. A single sample per point is sufficient even
  // on a Retina screen. Bound both the working set and per-frame pixel cost.
  const scale=Math.min(1,512/Math.max(w,h))
  const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale))
  rasterizer??=host()
  upload(rasterizer,data)
  const ptr=rasterizer.mesh_gradient(+cols,+rows,width,height,+smooth)
  if(!ptr)return 'transparent'
  const pixels=new Uint8ClampedArray(rasterizer.memory.buffer,ptr,4*width*height)
  const canvas=cache?.canvas??document.createElement('canvas')
  if(canvas.width!==width)canvas.width=width
  if(canvas.height!==height)canvas.height=height
  canvas.getContext('2d').putImageData(new ImageData(pixels,width,height),0,0)
  const pattern=ctx.createPattern(canvas,'no-repeat')
  pattern.setTransform(new DOMMatrix().scale(w/width,h/height))
  meshes.set(el,{fields,w,h,tint,pattern,canvas})
  return pattern
}
export const paintsPath=kind=>kind==='pathGradient'||kind==='angularGradient'||kind==='radialGradient'||kind==='meshGradient'
export function pathPaint(el,ctx,w,h,inherit=false){
  let parent=el.parentElement
  if(inherit&&!parent?.gradient){
    // A shape can be wrapped in a shadow, frame or alignment guide before
    // foregroundStyle is applied. Stop at a nearer, explicit solid color.
    const scope=parent?.closest('[data-view=color],[data-effect=inkGradient]')
    if(scope?.inkGradient)return linearPaint(el,ctx,w,h,scope.inkGradient)
  }
  if(!parent?.gradient)return
  const kind=parent.dataset.effect
  if(kind==='meshGradient')return meshPaint(el,ctx,w,h,parent.gradient)
  if(kind==='angularGradient'){
    const [x,y,angle,...tokens]=parent.gradient
    if([+x,+y,+angle].every(Number.isFinite))
      return fillGradient(el,ctx.createConicGradient(+angle,+x*w,+y*h),tokens)
  }else if(kind==='radialGradient'){
    const [x,y,start,end,...tokens]=parent.gradient
    if([+x,+y,+start,+end].every(Number.isFinite))
      return fillGradient(el,ctx.createRadialGradient(x*w,y*h,Math.max(0,+start),x*w,y*h,Math.max(0,+end)),tokens)
  }else if(kind==='pathGradient')return linearPaint(el,ctx,w,h,parent.gradient)
}
function linearPaint(el,ctx,w,h,[angle,...tokens]){
  if(!Number.isFinite(+angle))return
  const dx=Math.sin(angle)*w/2,dy=-Math.cos(angle)*h/2
  return fillGradient(el,ctx.createLinearGradient(w/2-dx,h/2-dy,w/2+dx,h/2+dy),tokens)
}
let id=0
export function symbolGradient(svg,value){
  const [angle,...tokens]=value
  const dx=Math.sin(angle)*.5,dy=-Math.cos(angle)*.5
  const namespace='http://www.w3.org/2000/svg'
  const name='symbol-gradient-'+(++id)
  const gradient=document.createElementNS(namespace,'linearGradient')
  gradient.id=name
  const coords={x1:.5-dx,y1:.5-dy,x2:.5+dx,y2:.5+dy}
  for(const [attr,number] of Object.entries(coords))gradient.setAttribute(attr,number)
  for(const {color,position} of gradientStops(tokens)){
    const stop=document.createElementNS(namespace,'stop')
    stop.setAttribute('offset',position)
    stop.style.stopColor=color
    gradient.append(stop)
  }
  const defs=document.createElementNS(namespace,'defs')
  defs.append(gradient)
  svg.prepend(defs)
  const url='url(#'+name+')'
  svg.setAttribute('stroke',url)
  for(const path of svg.querySelectorAll('[fill=currentColor]'))path.setAttribute('fill',url)
}
