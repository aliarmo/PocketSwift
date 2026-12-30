// Decode a bounded shape-only composition. All inputs are data. No assets,
// fonts, expressions, scripts, external references or HTML are evaluated.
const finite=(x,fallback=0)=>Number.isFinite(x)?Math.min(1e6,Math.max(-1e6,x)):fallback
const unit=x=>Math.min(1,Math.max(0,finite(x)))
const component=(x,i=0,fallback)=>finite(Array.isArray(x)?x[i]??x[0]:x,fallback)
const bezier=(a,b,c,d,t)=>{
  const u=1-t
  return u*u*u*a+3*u*t*(u*b+t*c)+t*t*t*d
}
function ease(t,a,i){
  if(!a.i||!a.o)return t
  const x1=unit(component(a.o.x,i)),x2=unit(component(a.i.x,i,1))
  const y1=component(a.o.y,i),y2=component(a.i.y,i,1)
  let left=0,right=1
  for(let step=0;step<13;step++){
    const mid=(left+right)/2
    if(bezier(0,x1,x2,1,mid)<t)left=mid
    else right=mid
  }
  return bezier(0,y1,y2,1,(left+right)/2)
}
// Tracks generally advance sequentially. Binary search also handles a seek,
// reversed playback and the last key lacking its own starting value.
function property(track,fallback){
  const k=track?.k
  if(!track?.a||!Array.isArray(k)||!k.length)return ()=>k??fallback
  if(k.length>4096)throw Error('Too many vector keyframes.')
  return frame=>{
    let lo=0,hi=k.length
    while(lo+1<hi){
      const mid=(lo+hi)>>1
      if(finite(k[mid].t)<=frame)lo=mid
      else hi=mid
    }
    const a=k[lo],b=k[lo+1]
    const start=a.s??k[lo-1]?.e??k[lo-1]?.s??fallback
    const end=a.e??b?.s
    if(!b||a.h===1||!Array.isArray(start)||!Array.isArray(end)||a.t>=frame)return start
    const time=unit((frame-a.t)/(b.t-a.t))
    const result=[]
    for(let i=0;i<Math.min(start.length,4);i++){
      const u=finite(start[i]),v=finite(end[i])
      const t=ease(time,a,i)
      result.push(a.to&&a.ti?bezier(u,u+finite(a.to[i]),v+finite(a.ti[i]),v,t):u+(v-u)*t)
    }
    return result
  }
}
const scalar=(track,fallback=0)=>{
  const value=property(track,fallback)
  return frame=>component(value(frame),0,fallback)
}
function transform(ks={}){
  const position=property(ks.p,[0,0]),anchor=property(ks.a,[0,0]),scale=property(ks.s,[100,100])
  const rotation=scalar(ks.r),opacity=scalar(ks.o,100)
  return (ctx,frame,parent=false)=>{
    const p=position(frame),a=anchor(frame),s=scale(frame)
    ctx.translate(component(p),component(p,1))
    ctx.rotate(rotation(frame)*Math.PI/180)
    ctx.scale(component(s)/100,component(s,1)/100)
    ctx.translate(-component(a),-component(a,1))
    if(!parent)ctx.globalAlpha*=unit(opacity(frame)/100)
  }
}
function geometry(item){
  if(item.ty==='el'||item.ty==='rc'){
    const location=property(item.p,[0,0]),size=property(item.s,[0,0]),corner=scalar(item.r)
    return (ctx,t)=>{
      const p=location(t),s=size(t),cx=component(p),cy=component(p,1)
      const x=Math.abs(component(s))/2,y=Math.abs(component(s,1))/2
      if(item.ty==='el'){
        ctx.moveTo(cx+x,cy)
        ctx.ellipse(cx,cy,x,y,0,0,Math.PI*2,item.d===3)
      }else ctx.roundRect(cx-x,cy-y,x*2,y*2,Math.max(0,corner(t)))
    }
  }
  if(item.ty!=='sh'||item.ks?.a)return
  const path=item.ks?.k
  const points=path?.v
  if(!Array.isArray(points)||!points.length||points.length>2048)return
  return ctx=>{
    ctx.moveTo(finite(points[0][0]),finite(points[0][1]))
    for(let i=1;i<points.length+Number(!!path.c);i++){
      const j=i%points.length,a=points[i-1],b=points[j]
      const o=path.o?.[i-1],v=path.i?.[j]
      const x=finite(b[0]),y=finite(b[1])
      ctx.bezierCurveTo(finite(a[0])+finite(o?.[0]),finite(a[1])+finite(o?.[1]),x+finite(v?.[0]),y+finite(v?.[1]),x,y)
    }
    if(path.c)ctx.closePath()
  }
}
function paint(item){
  const color=property(item.c,[0,0,0]),opacity=scalar(item.o,100),width=scalar(item.w)
  return (ctx,t)=>{
    const c=color(t),a=ctx.globalAlpha
    ctx.globalAlpha=a*unit(opacity(t)/100)
    const rgb=[0,1,2].map(i=>Math.round(255*unit(c[i]))).join(',')
    if(item.ty==='st'){
      ctx.lineCap=['butt','butt','round','square'][item.lc]??'butt'
      ctx.lineJoin=['miter','miter','round','bevel'][item.lj]??'miter'
      ctx.strokeStyle='rgb('+rgb+')'
      if(width(t)>0){ctx.lineWidth=width(t);ctx.stroke()}
    }else{
      ctx.fillStyle='rgb('+rgb+')'
      ctx.fill(item.r===2?'evenodd':'nonzero')
    }
    ctx.globalAlpha=a
  }
}
export function composition(text){
  if(typeof text!=='string'||text.length>1024*1024)throw Error('Invalid vector animation.')
  const {layers,w,h,ip=0,op,fr}=JSON.parse(text)
  if(!Array.isArray(layers)||layers.length>128||![w,h,ip,op,fr].every(Number.isFinite)||
    w<=0||h<=0||w>16384||h>16384||!(op>ip)||op-ip>86400||fr<=0||fr>240)
    throw Error('Unsupported vector composition.')
  let count=0,vertices=0
  function group(items,depth=0){
    if(!Array.isArray(items)||depth>16||(count+=items.length)>2048)throw Error('Too many vector shapes.')
    const visible=items.filter(item=>!item.hd)
    const apply=transform(visible.find(item=>item.ty==='tr'))
    const paths=[],styles=[],groups=[]
    for(const shape of visible){
      if(shape.ty==='gr')groups.push(group(shape.it,depth+1))
      else if(shape.ty==='st'||shape.ty==='fl')styles.push(paint(shape))
      else{
        if((vertices+=shape.ks?.k?.v?.length??0)>8192)throw Error('Too many vector points.')
        const path=geometry(shape)
        if(path)paths.push(path)
      }
    }
    groups.reverse()
    styles.reverse()
    return (ctx,t)=>{
      ctx.save()
      apply(ctx,t)
      for(const draw of groups)draw(ctx,t)
      if(paths.length){
        ctx.beginPath()
        for(const draw of paths)draw(ctx,t)
        for(const style of styles)style(ctx,t)
      }
      ctx.restore()
    }
  }
  const parents=new Map(layers.map(l=>[l.ind,{layer:l,apply:transform(l.ks)}]))
  const draws=layers.filter(l=>l.ty===4&&!l.hd&&!l.ddd&&!l.hasMask).reverse().map(layer=>{
    const chain=[]
    for(let l=layer;l;l=parents.get(l.parent)?.layer){
      if(chain.length>32||chain.includes(l))throw Error('Cyclic vector transform.')
      chain.unshift(l)
      if(l.parent==null)break
    }
    const place=chain.map(l=>({l,apply:parents.get(l.ind).apply}))
    const shapes=group(layer.shapes)
    return (ctx,t)=>{
      if(t<(layer.ip??ip)||t>=(layer.op??op))return
      ctx.save()
      for(const {l,apply} of place)apply(ctx,t-finite(l.st),l!==layer)
      shapes(ctx,t-finite(layer.st))
      ctx.restore()
    }
  })
  if(!draws.length)throw Error('No supported shape layers.')
  return {w,h,ip,op,fr,render(ctx,t){for(const draw of draws)draw(ctx,t)}}
}

export function vectorAnimation(el,value,files,reduceMotion){
  const [,mode,speedText,progressText,contentMode,...parts]=value.split(' ')
  const name=parts.join(' ')
  const source=files.find(f=>!f.module&&f.name===name&&f.name.endsWith('.json'))?.source
  let animation
  try{animation=composition(source)}catch{return}
  const canvas=document.createElement('canvas')
  canvas.setAttribute('aria-hidden','true')
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  el.replaceChildren(canvas)
  const {w,h,ip,op,fr}=animation
  const speed=Math.max(-8,Math.min(8,finite(Number(speedText),1)))
  const progress=unit(Number(progressText))
  let handle,last,visible=false,elapsed=0,previous,stopped=false
  function draw(now){
    handle=undefined
    if(stopped||!el.isConnected||!visible)return
    const playing=mode!=='paused'&&speed!==0&&!reduceMotion(el)
    if(previous!=null&&playing)elapsed+=Math.min(125,Math.max(0,now-previous))
    previous=now
    let position=progress+elapsed*speed*fr/(1000*(op-ip))
    if(mode==='loop')position-=Math.floor(position)
    if(mode==='autoReverse')position=1-Math.abs(1-(position-2*Math.floor(position/2)))
    const frame=ip+Math.min(Math.floor(unit(position)*(op-ip)),op-ip-.0001)
    if(last!==frame){
      const width=el.clientWidth,height=el.clientHeight
      if(!width||!height)return
      const ratio=Math.min(devicePixelRatio,2048/Math.max(width,height))
      const x=Math.max(1,Math.round(width*ratio)),y=Math.max(1,Math.round(height*ratio))
      if(canvas.width!==x)canvas.width=x
      if(canvas.height!==y)canvas.height=y
      const factor=contentMode==='scaleAspectFill'?Math.max(x/w,y/h):contentMode==='center'?ratio:Math.min(x/w,y/h)
      const sx=contentMode==='scaleToFill'?x/w:factor,sy=contentMode==='scaleToFill'?y/h:factor
      ctx.resetTransform()
      ctx.clearRect(0,0,x,y)
      ctx.setTransform(sx,0,0,sy,(x-w*sx)/2,(y-h*sy)/2)
      try{animation.render(ctx,frame)}catch{stop();return}
      last=frame
    }
    if(playing&&(mode!=='playOnce'||(speed>0?position<1:position>0)))request()
  }
  function request(){
    if(handle==null&&!stopped&&visible)handle=requestAnimationFrame(draw)
  }
  const visibility=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting
    previous=undefined
    request()
  })
  const resize=new ResizeObserver(()=>{last=undefined;request()})
  const motion=new MutationObserver(()=>{previous=undefined;request()})
  function stop(){
    stopped=true
    cancelAnimationFrame(handle)
    resize.disconnect()
    visibility.disconnect()
    motion.disconnect()
    canvas.remove()
  }
  resize.observe(el)
  visibility.observe(el)
  queueMicrotask(()=>{
    const screen=el.closest('#screen')
    if(!stopped&&screen)motion.observe(screen,{attributeFilter:['data-reduce-motion']})
  })
  return stop
}
