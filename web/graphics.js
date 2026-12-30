import { instances } from './instances.js'
import { pathPaint } from './gradients.js'
import {defineSymbol,stamp} from './canvas-symbols.js'
import {drawSymbolGlyph} from './symbols.js'

const decodeLabel=new TextDecoder()
function bounds(ctx, f, op, i) {
  const x = f[i],
    y = f[i + 1],
    w = f[i + 2],
    h = f[i + 3]
  if (op === 1) ctx.rect(x, y, w, h)
  else {
    ctx.moveTo(x + w, y + h / 2)
    ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2)
  }
}
export function tracePath(ctx,words,i=0,end=words.length,f=new Float32Array(words.buffer,words.byteOffset,words.length)){
  while (i < end) {
    const cmd = words[i++]
    switch (cmd) {
      case 1:
      case 2:
        bounds(ctx, f, cmd, i)
        i += 4
        break
      case 3:
        ctx.moveTo(f[i], f[i + 1])
        i += 2
        break
      case 4:
        ctx.lineTo(f[i], f[i + 1])
        i += 2
        break
      case 5:
        ctx.quadraticCurveTo(f[i], f[i + 1], f[i + 2], f[i + 3])
        i += 4
        break
      case 6:
        ctx.bezierCurveTo(f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4], f[i + 5])
        i += 6
        break
      case 7:
        ctx.closePath()
        break
      default:
        throw Error('Unknown vector command')
    }
  }
}

// Keep these values in the order of SwiftUI.BlendMode.allCases.
const blendModes=['source-over','multiply','screen','overlay','darken','lighten','difference','destination-out',
  'soft-light','hard-light','color-burn','color-dodge','hue','saturation','color','luminosity','exclusion','lighter','darken']
// Canvas gradients interpolate encoded sRGB values. For linear-color stops
// insert intermediate colors in linear light, with premultiplied opacity.
function linearStops(paint,start,end,a,b){
  const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4
  const encoded=x=>Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055))
  const aa=a&255,ab=b&255
  const channels=[24,16,8].map(shift=>[
    linear(((a>>>shift)&255)/255)*aa,linear(((b>>>shift)&255)/255)*ab,
  ])
  for(let k=1;k<16;k++){
    const t=k/16,alpha=aa*(1-t)+ab*t
    if(!alpha)continue
    const rgb=channels.map(([x,y])=>encoded((x*(1-t)+y*t)/alpha))
    paint.addColorStop(start+(end-start)*t,'rgba('+rgb.join(',')+','+alpha/255+')')
  }
}
export function vector(ctx, words, gradient, host) {
  const f = new Float32Array(words.buffer, words.byteOffset, words.length)
  let shading,base,stroke,previousFilter,previousBlend,clipped=false
  for (let i = 0; i < words.length; ) {
    const op = words[i]&255,cap=words[i]>>>8,
      rgba = words[i + 1],
      line = f[i + 6],
      extra = words[i + 7]
    if(i+8+extra>words.length || extra===undefined)throw Error('Invalid vector record length.')
    // Extended stroke state belongs to exactly one paint. It may precede a
    // transform and gradient record, neither of which consumes that state.
    if(op===11){
      if(extra||rgba>1)throw Error('Invalid canvas clip reset.')
      if(clipped)ctx.restore()
      base??=ctx.getTransform()
      ctx.setTransform(base)
      if(previousFilter!==undefined)ctx.filter=previousFilter
      if(previousBlend!==undefined)ctx.globalCompositeOperation=previousBlend
      clipped=!!rgba
      if(clipped)ctx.save()
      i+=8
      continue
    }
    if(op===12){
      if(!clipped||rgba>2)throw Error('Invalid canvas clip path.')
      const matrix=ctx.getTransform()
      ctx.setTransform(base)
      ctx.beginPath()
      if(rgba)bounds(ctx,f,rgba,i+2)
      i+=8
      if(extra)tracePath(ctx,words,i,i+extra,f)
      ctx.clip(cap?'evenodd':'nonzero')
      ctx.setTransform(matrix)
      i+=extra
      continue
    }
    if(op===10){
      if(extra || rgba>=blendModes.length)throw Error('Invalid canvas blend mode.')
      previousBlend??=ctx.globalCompositeOperation
      ctx.globalCompositeOperation=blendModes[rgba]
      i+=8
      continue
    }
    if(op===9){
      if(extra!==0||!Number.isFinite(f[i+1])||f[i+1]<0||f[i+1]>128)throw Error('Invalid canvas blur.')
      previousFilter??=ctx.filter
      base??=ctx.getTransform()
      const radius=f[i+1]*Math.hypot(base.a,base.b)
      ctx.filter=radius?'blur('+radius+'px)':'none'
      i+=8
      continue
    }
    if(op===8){
      stroke=i
      i+=8+extra
      continue
    }
    if(op===3){
      const x=f[i+2],y=f[i+3],z=f[i+4],w=f[i+5]
      shading=rgba>=2?ctx.createConicGradient(z,x,y):
        rgba===1?ctx.createRadialGradient(x,y,Math.max(0,z),x,y,Math.max(0,w)):ctx.createLinearGradient(x,y,z,w)
      i+=8
      const end=i+extra
      let last
      while(i+1<end){
        if(Number.isFinite(f[i])){
          const position=Math.max(0,Math.min(1,f[i]))
          if(rgba===3&&last!==undefined&&last<position&&extra<512)
            linearStops(shading,last,position,words[i-1],words[i+1])
          shading.addColorStop(position,'#'+words[i+1].toString(16).padStart(8,'0'))
          last=position
        }
        i+=2
      }
      i=end
      continue
    }
    if(op===4){
      defineSymbol(ctx,rgba,f[i+2],f[i+3],words.subarray(i+8,i+8+extra))
      i+=8+extra
      continue
    }
    if(op===5){
      stamp(ctx,rgba,f[i+2],f[i+3],f[i+4],f[i+5],line)
      i+=8
      continue
    }
    if(op===6){
      base??=ctx.getTransform()
      ctx.setTransform(base)
      ctx.transform(f[i+1],f[i+2],f[i+3],f[i+4],f[i+5],f[i+6])
      i+=8
      continue
    }
    if(op===7){
      if(extra<2 || rgba>4096 || rgba>(extra-2)*4)throw Error('Invalid canvas image record.')
      const name=decodeLabel.decode(new Uint8Array(words.buffer,words.byteOffset+(i+10)*4,rgba))
      const asset=cap===0?host?.resolveImage?.(name,host):undefined
      if(cap===1 || asset){
        const w=f[i+4]===-1?(asset?asset.image.naturalWidth/asset.ratio:17):f[i+4]
        const h=f[i+5]===-1?(asset?asset.image.naturalHeight/asset.ratio:17):f[i+5]
        const x=f[i+2]-f[i+8]*w, y=f[i+3]-f[i+9]*h
        ctx.save()
        ctx.globalAlpha=Math.min(1,Math.max(0,line))
        if(asset)ctx.drawImage(asset.image,x,y,w,h)
        else{
          ctx.fillStyle=ctx.strokeStyle=getComputedStyle(host).color
          drawSymbolGlyph(ctx,name,x+w/2,y+h/2,w,h)
        }
        ctx.restore()
      }
      i+=8+extra
      continue
    }
    ctx.beginPath()
    if (op) bounds(ctx, f, op, i + 2)
    i += 8
    const end = i + extra
    if(extra)tracePath(ctx,words,i,end,f)
    i=end
    const color = shading??('#' + rgba.toString(16).padStart(8, '0'))
    shading=undefined
    if (line > 0) {
      ctx.lineWidth = line
      ctx.lineCap = cap===1?'round':cap===2?'square':'butt'
      if(stroke!==undefined){
        ctx.save()
        ctx.lineJoin=['miter','round','bevel'][words[stroke+1]]??'miter'
        ctx.miterLimit=f[stroke+2]
        ctx.lineDashOffset=f[stroke+3]
        const sizes=f.subarray(stroke+8,stroke+8+words[stroke+7])
        ctx.setLineDash(sizes.filter(x=>Number.isFinite(x)&&x>=0))
      }
      ctx.strokeStyle = gradient ?? color
      ctx.stroke()
      if(stroke!==undefined){
        ctx.restore()
        stroke=undefined
      }
    } else {
      ctx.fillStyle = gradient ?? color
      ctx.fill()
    }
  }
  if(clipped)ctx.restore()
  if(base)ctx.setTransform(base)
  if(previousFilter!==undefined)ctx.filter=previousFilter
  if(previousBlend!==undefined)ctx.globalCompositeOperation=previousBlend
}

export function draw(el, tint) {
  if (!el.logicalWidth || !el.logicalHeight) return
  const w = el.logicalWidth,
    h = el.logicalHeight
  const ratio = Math.min(devicePixelRatio, 4096 / Math.max(w, h))
  const width = Math.max(1, Math.round(w * ratio)),
    height = Math.max(1, Math.round(h * ratio))
  let canvas = el.firstElementChild
  if (el.instanced && !el.noGPU && !el.gpu) {
    const candidate = document.createElement('canvas')
    el.gpu = instances(candidate)
    if (el.gpu) {
      canvas.replaceWith(candidate)
      canvas = candidate
      canvas.onwebglcontextlost = () => {
        if (el.firstElementChild !== candidate) return
        el.noGPU = true
        draw(el, tint)
      }
    } else el.noGPU = true
  }
  if (el.gpu && (!el.instanced || el.noGPU)) {
    el.gpu.dispose()
    el.gpu = null
    canvas.replaceWith((canvas = document.createElement('canvas')))
  }
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  if (el.gpu) return el.gpu.paint(el.drawing, w, h)
  const ctx = canvas.getContext('2d')
  ctx.setTransform(width / w, 0, 0, height / h, 0, 0)
  ctx.clearRect(0, 0, w, h)
  if (el.dataset.view === 'canvas') {
    return vector(ctx,el.drawing,pathPaint(el,ctx,w,h),el)
  }
  const [type, color, stroke,phase,dash,start=0,end=1,cap='butt'] = el.drawing.split(' ')
  const from=start*2*Math.PI,to=end*2*Math.PI
  const path = new Path2D()
  const r = Math.min(w, h) / 2
  const inset=phase!==undefined || type==='circle'||type==='ellipse'?Math.min(r,Math.max(0,+stroke/2)):0
  if (type === 'circle') path.arc(w / 2, h / 2, r-inset, from, to)
  else if (type === 'ellipse') path.ellipse(w / 2, h / 2, w / 2-inset, h / 2-inset, 0, from,to)
  else if(type.startsWith('radii:')){
    path.roundRect(inset,inset,w-2*inset,h-2*inset,type.split(':').slice(1,5).map(r=>Math.max(0,Number(r)-inset)))
  }
  else if(type.startsWith('corners:')){
    const [,mask,x,y]=type.split(':').map(Number)
    path.roundRect(inset,inset,w-2*inset,h-2*inset,[1,2,8,4].map(bit=>mask&bit?{x:Math.max(0,x-inset),y:Math.max(0,y-inset)}:0))
  }else path.roundRect(inset,inset,w-2*inset,h-2*inset,type==='capsule'?r-inset:Math.max(0,(+type||0)-inset))
  let paint = tint(color)
  if (color === 'tint') paint = getComputedStyle(el).getPropertyValue('--ink').trim() || '#0088ff'
  else if (color === 'currentColor') paint = getComputedStyle(el).color
  paint=pathPaint(el,ctx,w,h,color==='currentColor')??paint
  // A solid, full-size lower layer supplies the local background for symbol
  // cutouts and destination-out content. Gradients retain a system fallback.
  if(type==='rect' && +stroke===0) {
    const base=el.parentElement?.dataset.view==='safeArea' ? el.parentElement : el
    const stack=base.parentElement
    if(stack?.dataset.view==='z' && stack.firstElementChild===base){
      stack.style.setProperty('--surface',paint)
      stack.style.setProperty('--symbol-cut',paint)
    }
  }
  if (+stroke > 0) {
    ctx.lineCap=cap
    ctx.strokeStyle = paint
    ctx.lineWidth = +stroke
    ctx.setLineDash(dash?dash.split(',').map(Number).filter(n=>Number.isFinite(n)&&n>=0):[])
    ctx.lineDashOffset=Number(phase)||0
    ctx.stroke(path)
  } else {
    ctx.fillStyle = paint
    ctx.fill(path)
  }
}
