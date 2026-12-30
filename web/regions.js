// An offline coordinate viewer. The viewport and gestures use the app's
// actual MKCoordinateRegion. No tile requests or device location are needed.
import {land} from './land-data.js'
const limit=(value,min,max)=>Math.min(max,Math.max(min,value))
const wrap=deg=>((deg+180)%360+360)%360-180
const latitude=n=>Math.abs(n).toFixed(4)+'° '+(n<0?'S':'N')
const longitude=n=>Math.abs(n).toFixed(4)+'° '+(n<0?'W':'E')
const radians=Math.PI/180
const mercator=n=>limit(Math.asinh(Math.tan(limit(n,-85.051129,85.051129)*radians))/radians,-180,180)
const inverse=n=>Math.atan(Math.sinh(limit(n,-180,180)*radians))/radians
// The requested span must fit on either axis. Use one scale for both,
// including hit testing, so a portrait screen never stretches the globe.
export function mapProjection(lat,lon,dy,dx,w,h){
  const center=mercator(lat)
  const height=Math.max(.00001,2*Math.max(mercator(lat+dy/2)-center,center-mercator(lat-dy/2)))
  const unit=Math.min(w/dx,h/height)
  return {
    unit,center,width:w/unit,height:h/unit,
    x:value=>w/2+wrap(value-lon)*unit,
    y:value=>h/2+(center-mercator(value))*unit,
    pan:(x,y)=>[inverse(center+y/unit),wrap(lon-x/unit)]
  }
}
// Decode the small, quantized Natural Earth coastline once, and only if
// a map is opened at regional scale. This data can't show local streets.
let shoreline
function drawLand(ctx,lon,{unit,center,height:dy,width:dx},w,h,color){
  if(dx<5 || dy<3)return
  if(!shoreline){
    const raw=atob(land)
    let i=0
    const read=()=>{
      let bits=0,shift=0,v
      do{
        v=raw.charCodeAt(i++)
        bits|=(v&127)<<shift
        shift+=7
      }while(v&128)
      return (bits>>>1)^-(bits&1)
    }
    shoreline=new Path2D()
    while(i<raw.length){
      let n=read(),x=read(),y=read()
      shoreline.moveTo(x/100,-mercator(y/100))
      while(--n){
        x+=read()
        y+=read()
        shoreline.lineTo(x/100,-mercator(y/100))
      }
      shoreline.closePath()
    }
  }
  ctx.save()
  ctx.fillStyle=color
  ctx.translate(w/2-lon*unit,h/2+center*unit)
  ctx.scale(unit,unit)
  const start=Math.ceil((lon-dx/2-180)/360)
  ctx.translate(start*360,0)
  for(let i=start;i<=(lon+dx/2+180)/360;i++){
    ctx.fill(shoreline,'evenodd')
    ctx.translate(360,0)
  }
  ctx.restore()
}
export function regionControl(el,id,send){
  el.setAttribute('role','group')
  const canvas=document.createElement('canvas')
  const caption=document.createElement('span')
  const controls=document.createElement('div')
  const pins=document.createElement('section')
  pins.className='map-pins'
  const callout=document.createElement('output')
  callout.hidden=true
  el.append(canvas,pins,caption,controls,callout)
  let lat,lon,dy,dx,modes,drag,projection
  let active,points=[],disabledMap=false,records=''
  function choose(point){
    if(active){
      active.button.setAttribute('aria-pressed','false')
      if(!point)send({id,phase:0,x:active.index,y:0,sx:-1})
    }
    active=point
    callout.hidden=!point
    if(point){
      point.button.setAttribute('aria-pressed','true')
      callout.textContent=point.button.getAttribute('aria-label')
      send({id,phase:0,x:point.index,y:1,sx:-1})
      if(projection)placePins()
    }
  }
  function updatePins(data){
    if(data!==records){
      const previous=active?.key
      active=undefined
      records=data
      points=[]
      const fragment=document.createDocumentFragment()
      if(data)for(const [index,key] of data.split('\n',1024).entries()){
        const [y,x,tint,title,detail]=key.split('\t')
        if(!(Math.abs(y)<=90 && Math.abs(x)<=180))continue
        const button=document.createElement('button')
        const point={index,key,x:+x,y:+y,button}
        points.push(point)
        if(previous===key&&!active)active=point
        button.type='button'
        button.setAttribute('aria-pressed',String(point===active))
        const label=[title,detail].filter(Boolean).join(' · ')||latitude(+y)+' '+longitude(+x)
        button.setAttribute('aria-label',label)
        button.title=label
        button.style.color=tint==='tint'?'var(--ink,#1679ed)':tint
        button.onclick=()=>choose(active===point?undefined:point)
        fragment.append(button)
      }
      callout.hidden=!active
      el.toggleAttribute('data-annotations',points.length>0)
      pins.replaceChildren(fragment)
    }
    for(const p of points)p.button.disabled=disabledMap
  }
  function placePins(){
    const w=el.logicalWidth,h=el.logicalHeight
    for(const p of points){
      const x=projection.x(p.x)/w,y=projection.y(p.y)/h
      const outside=x<0||x>1||y<0||y>1
      if(p.button.hidden!==outside)p.button.hidden=outside
      if(!outside){
        p.button.style.left=x*100+'%'
        p.button.style.top=y*100+'%'
      }
      if(active===p){
        callout.hidden=outside
        callout.style.top=limit(y*h+(y>.42?-58:28),24,Math.max(24,h-58))+'px'
      }
    }
  }
  function repaint(){
    if(!Number.isFinite(lat)) return
    const w=el.logicalWidth,h=el.logicalHeight
    const heading=latitude(lat)+'  '+longitude(lon)
    el.setAttribute('aria-label','Map region '+heading)
    caption.textContent=heading
    if(!w || !h) return
    projection=mapProjection(lat,lon,dy,dx,w,h)
    placePins()
    const {unit,center,width:span}=projection
    const scale=Math.min(devicePixelRatio,2048/Math.max(w,h))
    if(canvas.width!==Math.round(w*scale))canvas.width=Math.round(w*scale)
    if(canvas.height!==Math.round(h*scale))canvas.height=Math.round(h*scale)
    const ctx=canvas.getContext('2d')
    ctx.setTransform(scale,0,0,scale,0,0)
    ctx.clearRect(0,0,w+1,h+1)
    const top=h/2+(center-180)*unit,bottom=h/2+(center+180)*unit
    const style=getComputedStyle(el)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0,top,w,bottom-top)
    ctx.clip()
    ctx.strokeStyle='rgba(68,127,135,.16)'
    ctx.fillStyle=style.getPropertyValue('--map-water')
    ctx.fillRect(0,0,w,h)
    drawLand(ctx,lon,projection,w,h,style.getPropertyValue('--map-land'))
    ctx.fillStyle=style.color
    ctx.font='10px system-ui'
    ctx.beginPath()
    function step(span,points){
      const s=span/Math.max(1,points/72)
      const unit=10**Math.floor(Math.log10(s))
      return (s/unit>=5?5:s/unit>=2?2:1)*unit
    }
    const south=inverse(center-projection.height/2),north=inverse(center+projection.height/2)
    const sx=step(span,w),sy=step(Math.max(.00001,north-south),Math.min(h,360*unit))
    const baseline=Math.min(bottom+39,h-(h>480?85:10))
    const tall=h>400 && points.length
    controls.classList.toggle('above-annotations',Boolean(tall))
    for(let i=Math.ceil((lon-span/2)/sx);i*sx<lon+span/2;i++){
      const x=w/2+(i*sx-lon)*unit
      ctx.moveTo(x,0)
      ctx.lineTo(x,h)
      if(!tall || x>w*.5 && x<w-90)ctx.fillText(+wrap(i*sx).toFixed(5)+'°',x+3,Math.max(78,top+14))
    }
    for(let i=Math.ceil(south/sy);i*sy<north;i++){
      const y=projection.y(i*sy)
      ctx.moveTo(0,y)
      ctx.lineTo(w,y)
      if(y>Math.max(104,top+24) && (y<baseline-34 || y>baseline+18))ctx.fillText(+(i*sy).toFixed(5)+'°',6,y-4)
    }
    ctx.stroke()
    ctx.restore()
    ctx.fillStyle=style.color
    ctx.font='600 10px system-ui'
    ctx.fillText('OFFLINE · COORDINATES',9,baseline)
    const km=unit/(111.32*Math.max(.0001,Math.cos(lat*radians)))
    const distance=step(75/km,72)
    ctx.fillRect(10,baseline-17,distance*km,2)
    ctx.fillText(distance<1?Math.round(distance*1000)+' m':distance+' km',10,baseline-21)
  }
  function publish(){
    send({id,phase:0,x:lat,y:lon,sx:dy,sy:dx})
  }
  function zoom(factor){
    if(!(modes&2)) return
    dy=limit(dy*factor,.00001,180)
    dx=limit(dx*factor,.00001,360)
    repaint()
    publish()
  }
  for (const [name,title,factor] of [['+','Zoom in',.5],['−','Zoom out',2]]){
    const button=document.createElement('button')
    button.textContent=name
    button.setAttribute('aria-label',title)
    button.onclick=()=>zoom(factor)
    controls.append(button)
  }
  canvas.onpointerdown=e=>{
    if(!projection||!e.isPrimary||e.button||!(modes&1))return
    canvas.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,lat,lon,projection,x:e.clientX,y:e.clientY,box:canvas.getBoundingClientRect()}
  }
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    const [nextLat,nextLon]=drag.projection.pan(
      (e.clientX-drag.x)/drag.box.width*el.logicalWidth,
      (e.clientY-drag.y)/drag.box.height*el.logicalHeight)
    lat=nextLat
    lon=nextLon
    repaint()
  }
  canvas.onpointercancel=canvas.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return
    if(e.type==='pointercancel'){
      lat=drag.lat;lon=drag.lon
      repaint()
    } else publish()
    drag=null
  }
  el.repaintRegion=repaint
  el.configureRegion=(value,disabled)=>{
    const split=value.indexOf('\n')
    const args=(split<0?value:value.slice(0,split)).split(' ').map(Number)
    if(args.length!==5 || !args.every(Number.isFinite))return
    const [y,x,h,w,enabled]=args
    lat=limit(y,-90,90); lon=wrap(x)
    dy=limit(h||180,.00001,180);dx=limit(w||360,.00001,360)
    modes=disabled?0:enabled
    disabledMap=disabled
    updatePins(split<0?'':value.slice(split+1))
    controls.hidden=!(modes&2)
    canvas.style.touchAction=(modes&1)?'none':'auto'
    repaint()
  }
}
