import {host,upload} from './host.js'
import {fillGradient} from './gradients.js'

// Share the scratch framebuffer. A drag never reallocates the grid or calls
// the Swift sample function. Only the final pose is written to the binding.
let engine
const degrees=180/Math.PI
const numeric=new Intl.NumberFormat(undefined,{maximumFractionDigits:2,notation:'compact'})
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v))
function inputs(el,heights,gradient){
  const result=new Float32Array(heights.length+1024)
  for(let i=0;i<heights.length;i++)result[i]=heights[i]===-32768?NaN:heights[i]/10000
  const canvas=document.createElement('canvas')
  canvas.width=256
  canvas.height=1
  const ctx=canvas.getContext('2d')
  const tokens=gradient.split(' ').slice(0,256)
  const ramp=ctx.createLinearGradient(0,0,256,0)
  if(tokens.length===1)tokens.push(tokens[0])
  ctx.fillStyle=fillGradient(el,ramp,tokens)
  ctx.fillRect(0,0,256,1)
  result.set(ctx.getImageData(0,0,256,1).data,heights.length)
  return result
}

export function surfaceChart(el,data){
  const {surface:n,heights,labels,domain,pose,normal,gradient}=data
  if(!Number.isInteger(n)||n<2||n>129||!Array.isArray(heights)||heights.length!==n*n||
     !heights.every(Number.isFinite)||!Array.isArray(labels)||labels.length!==3||
     !Array.isArray(domain)||domain.length!==6||!domain.every(Number.isFinite)||
     !Array.isArray(pose)||pose.length!==2||!pose.every(Number.isFinite)||typeof gradient!=='string')
    throw Error('Invalid chart surface')
  let [azimuth,elevation]=pose
  const canvas=document.createElement('canvas')
  const buffer=document.createElement('canvas')
  const values=inputs(el,heights,gradient)
  const ctx=canvas.getContext('2d')
  canvas.setAttribute('aria-hidden','true')
  el.replaceChildren(canvas)
  el.tabIndex=0
  el.setAttribute('role','figure')
  el.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown ArrowLeft ArrowRight Home')
  el.setAttribute('aria-label','3D surface: '+labels.map((title,i)=>title+' '+numeric.format(domain[i*2])+' to '+numeric.format(domain[i*2+1])).join(', '))
  el.removeAttribute('data-one-dimensional')
  el.style.touchAction='none'
  el.style.cursor='grab'
  el.onclick=null
  let pending,drag
  const repaint=el.repaintChart=()=>{
    const w=el.logicalWidth,h=el.logicalHeight
    if(!w||!h)return
    const ratio=Math.min(devicePixelRatio,2,2048/w,2048/h)
    const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio))
    if(canvas.width!==width)canvas.width=width
    if(canvas.height!==height)canvas.height=height
    const pixels=Math.min(width,height,864)
    if(buffer.width!==pixels)buffer.width=pixels
    if(buffer.height!==pixels)buffer.height=pixels
    engine??=host()
    upload(engine,values)
    const ptr=engine.surface_plot(n,pixels,azimuth,elevation,normal)
    if(!ptr)throw Error('Surface exceeds the chart rendering budget')
    const bytes=new Uint8ClampedArray(engine.memory.buffer,ptr,pixels*pixels*4)
    buffer.getContext('2d').putImageData(new ImageData(bytes,pixels,pixels),0,0)
    ctx.setTransform(width/w,0,0,height/h,0,0)
    ctx.clearRect(0,0,w,h)
    const ca=Math.cos(azimuth),sa=Math.sin(azimuth),ce=Math.cos(elevation),se=Math.sin(elevation)
    const length=Math.min(w,h),scale=length*.276
    const project=(x,y,z)=>[w/2+scale*(x*ca-z*sa),h/2+scale*((x*sa+z*ca)*se-y*ce)]
    const X=sa>=0?-1:1,Z=ca>=0?-1:1,Y=se>=0?-1:1
    const line=(a,b)=>{ctx.moveTo(...project(...a));ctx.lineTo(...project(...b))}
    ctx.strokeStyle=ctx.fillStyle=getComputedStyle(el).color
    ctx.globalAlpha=.13
    ctx.lineWidth=.75
    ctx.beginPath()
    for(let i=-2;i<=2;i++){
      const v=i/2
      line([-1,Y,v],[1,Y,v]);line([v,Y,-1],[v,Y,1])
      line([-1,v,Z],[1,v,Z]);line([v,-1,Z],[v,1,Z])
      line([X,-1,v],[X,1,v]);line([X,v,-1],[X,v,1])
    }
    ctx.stroke()
    ctx.globalAlpha=1
    ctx.drawImage(buffer,(w-length)/2,(h-length)/2,length,length)
    ctx.font='500 11px system-ui'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    const label=(position,text)=>{
      const [x,y]=project(...position)
      const maxWidth=Math.max(1,w*.35)
      const margin=Math.min(ctx.measureText(text).width,maxWidth)/2+2
      ctx.fillText(text,clamp(x,margin,w-margin),clamp(y,8,h-8),maxWidth)
    }
    label([0,Y*1.23,-Z*1.15],labels[0])
    label([X*1.2,0,-Z*1.2],labels[1])
    label([-X*1.15,Y*1.23,0],labels[2])
    if(length>190){
      ctx.globalAlpha=.72
      ctx.font='10px system-ui'
      for(const i of [-1,1]){
        label([i,Y*1.09,-Z*1.06],numeric.format(domain[i===1?1:0]))
        label([X*1.06,i,-Z*1.07],numeric.format(domain[i===1?3:2]))
        if(i===Z)label([-X*1.06,Y*1.08,i],numeric.format(domain[i===1?5:4]))
      }
      ctx.globalAlpha=1
    }
    el.setAttribute('aria-description','Drag or use arrow keys to rotate. Azimuth '+Math.round(azimuth*degrees)+'°, elevation '+Math.round(elevation*degrees)+'°.')
  }
  function update(az,elv,commit){
    azimuth=Math.atan2(Math.sin(az),Math.cos(az))
    elevation=clamp(elv,-Math.PI*.49,Math.PI*.49)
    pending??=requestAnimationFrame(()=>{
      pending=undefined
      if(el.isConnected&&el.repaintChart===repaint)repaint()
    })
    if(commit)el.setChartPose(azimuth,elevation)
  }
  el.onpointerdown=e=>{
    if(e.button||!e.isPrimary)return
    el.setPointerCapture(e.pointerId)
    el.style.cursor='grabbing'
    drag={azimuth,elevation,x:e.clientX,y:e.clientY,id:e.pointerId}
  }
  el.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return
    update(drag.azimuth+(e.clientX-drag.x)*.012,drag.elevation+(e.clientY-drag.y)*.01,false)
  }
  el.onpointerup=el.onpointercancel=e=>{
    if(e.pointerId!==drag?.id)return
    el.style.cursor='grab'
    if(e.type==='pointercancel')update(drag.azimuth,drag.elevation,false)
    else if(drag.azimuth!==azimuth||drag.elevation!==elevation)update(azimuth,elevation,true)
    drag=null
  }
  el.onkeydown=e=>{
    const step=e.shiftKey?Math.PI/6:Math.PI/36
    if(e.key==='Home')update(35/degrees,27/degrees,true)
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight')update(azimuth+(e.key==='ArrowRight'?step:-step),elevation,true)
    else if(e.key==='ArrowUp'||e.key==='ArrowDown')update(azimuth,elevation+(e.key==='ArrowUp'?step:-step),true)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  repaint()
}
