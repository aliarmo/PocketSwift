// Prepare geometry once per data change. Panning and resize reuse these
// typed bands, stack offsets, extents and paths.
const xValue=row=>row.timestamp??row.abscissa??row.x
export function seriesFor(data, includesZero = true) {
  const bands=new Map(),groups=new Map(),stacks=new Map(),paths=new Map(),lanes=new Map()
  const points=[],rules=[],intervals=[],labels=new Map()
  let min=includesZero?0:Infinity,max=includesZero?0:-Infinity
  let spanMin=Infinity,spanMax=-Infinity,horizontal=0,dateAxis=false
  for(const row of data){
    if(row.series!=null&&row.maskIndex==null)labels.set(row.series,row.start)
    if(row.kind==='sector')continue
    if(row.kind==='band'){
      if(!row.masked)intervals.push(row)
      continue
    }
    if(row.kind==='rule'){
      rules.push(row)
      if(!row.verticalRule){min=Math.min(min,row.value);max=Math.max(max,row.value)}
      continue
    }
    const category=xValue(row)
    if(row.timestamp!=null)dateAxis=true
    if(!bands.has(category))bands.set(category,{index:bands.size,row})
    if(row.group!=null&&!groups.has(row.group))groups.set(row.group,groups.size)
    const dot={row,band:bands.get(category),base:row.base??0,end:row.value}
    if(row.kind==='span'||row.kind==='horizontal'){
      const lane=row.yCategory??row.y
      if(!lanes.has(lane))lanes.set(lane,lanes.size)
      dot.lane=lanes.get(lane)
      dot.from=row.kind==='horizontal'?horizontal:category
      dot.until=row.kind==='horizontal'?(horizontal+=row.value):row.until
    }else if(row.kind==='cell'){
      dot.from=category
      dot.until=row.until
    }
    if(Number.isFinite(dot.from)&&Number.isFinite(dot.until)){
      spanMin=Math.min(spanMin,dot.from,dot.until)
      spanMax=Math.max(spanMax,dot.from,dot.until)
    }
    if((row.kind==='bar'||row.kind==='area'&&row.stacking)&&row.base==null&&row.stacking!=='unstacked'){
      let stack=stacks.get(category)
      if(!stack)stacks.set(category,stack=new Map())
      const key=row.kind+'\0'+(row.group??'')
      let sums=stack.get(key)
      if(!sums)stack.set(key,sums=[0,0])
      const sign=row.value<0?0:1
      dot.base=sums[sign]
      dot.end=sums[sign]+=row.value
      if(row.stacking==='center'||row.stacking==='normalized')dot.totals=sums
    }
    if(row.kind==='line'||row.kind==='area'){
      // Two LineMarks in the same ForEach can have different Y measures
      // but no explicit series. Never connect those values at the same X.
      const key=row.kind+'\0'+(row.maskIndex??'')+'\0'+(row.groupKey??row.series??row.measure??'')
      if(!paths.has(key))paths.set(key,[])
      paths.get(key).push(dot)
    }
    points.push(dot)
  }
  // Center/normalize using the final sum at each X. Include the bases of
  // range marks without forcing ordinary line charts to start at zero.
  for(const dot of points){
    if(dot.totals){
      const [low,high]=dot.totals
      if(dot.row.stacking==='center'){
        const offset=(low+high)/2
        dot.base-=offset
        dot.end-=offset
      }else{
        const span=(dot.end<0?-low:high)||1
        dot.base/=span
        dot.end/=span
      }
    }
    if(dot.row.base!=null||dot.totals){
      min=Math.min(min,dot.base);max=Math.max(max,dot.base)
    }
    min=Math.min(min,dot.end);max=Math.max(max,dot.end)
  }
  if(points.some(p=>p.row.layer))points.sort((a,b)=>(a.row.layer??0)-(b.row.layer??0))
  if(min>max)min=max=0
  else if(!includesZero&&min===max){
    const pad=Math.abs(min)*.05||1
    min-=pad;max+=pad
  }
  const times=[...bands.keys()]
  let first,last,unit
  if(times.length&&times.every(Number.isFinite)){
    times.sort((a,b)=>a-b)
    first=times[0]
    last=times.at(-1)
    for(const band of bands.values()){
      const span=band.row.interval
      if(span>0 && Number.isFinite(span))unit=Math.min(unit??Infinity,span)
    }
    if(!unit&&times.length>1){
      unit=last-first
      for(let i=1;i<times.length;i++)unit=Math.min(unit,times[i]-times[i-1])
    }
    for(const [i,key] of times.entries())bands.get(key).index=i
  }
  return {bands,groups,paths,points,rules,labels,lanes,intervals,first,last,unit,min,max,spanMin,spanMax,dateAxis}
}

// The exact scale returned to ChartProxy also drives drawing, selection,
// hit testing and overlays. Use real date intervals across DST boundaries.
export function chartScale(series,dataset,origin,x0,x1){
  const {bands,points,first,last,unit,spanMin,spanMax}=series
  const width=x1-x0
  const duration=dataset.visible||dataset.end-dataset.start
  const explicit=duration>0&&Number.isFinite(origin)&&(first!=null||dataset.xMarks?.length>0)
  let start,finish
  if(explicit){start=origin;finish=start+duration}
  else if(spanMax>spanMin){start=spanMin;finish=spanMax}
  else if(last>first){
    const bar=points.some(p=>p.row.kind==='bar'||p.row.kind==='rectangle')
    const head=bands.get(first).row,tail=bands.get(last).row
    const padding=bar?unit/2:0
    start=first-(head.interval?0:padding)
    finish=last+(tail.interval??padding)
  }else if(first!=null){
    const interval=bands.get(first).row.interval
    start=first-(interval?0:.5)
    finish=first+(interval??.5)
  }
  const continuous=finish>start
  const count=Math.max(1,bands.size)
  const band=continuous?width*Math.min(1,(unit??(finish-start))/(finish-start)):width/count
  const atTime=(time,offset=0)=>continuous?x0+((time-start+offset)/(finish-start))*width:
    x0+((bands.get(time)?.index??0)+.5)*band
  const center=b=>continuous?atTime(xValue(b.row),(b.row.interval??0)/2):x0+(b.index+.5)*band
  const size=row=>continuous&&row.interval>0?width*Math.min(1,row.interval/(finish-start)):band
  return {band,atTime,center,size,start:start??0,finish:finish??count}
}

export function traceSeries(ctx,dots,x,y) {
  if(!dots.length)return
  let lastX=x(dots[0]),lastY=y(dots[0].end)
  ctx.moveTo(lastX,lastY)
  for(let i=1;i<dots.length;i++){
    const dot=dots[i],px=x(dot),py=y(dot.end)
    switch(dot.row.curve){
      case 'catmullRom':
      case 'cardinal':{
        const prev=dots[Math.max(0,i-2)],next=dots[Math.min(i+1,dots.length-1)]
        ctx.bezierCurveTo(lastX+(px-x(prev))/6,lastY+(py-y(prev.end))/6,
          px-(x(next)-lastX)/6,py-(y(next.end)-lastY)/6,px,py)
        break
      }
      case 'monotone':{
        const mid=(lastX+px)/2
        ctx.bezierCurveTo(mid,lastY,mid,py,px,py)
        break
      }
      case 'stepStart':ctx.lineTo(lastX,py);ctx.lineTo(px,py);break
      case 'stepEnd':ctx.lineTo(px,lastY);ctx.lineTo(px,py);break
      case 'stepCenter':{
        const mid=(lastX+px)/2
        ctx.lineTo(mid,lastY);ctx.lineTo(mid,py);ctx.lineTo(px,py)
        break
      }
      default:ctx.lineTo(px,py)
    }
    lastX=px;lastY=py
  }
}

// Swift emits resolved sRGB stops once. Interpolate the numeric domain
// independently of insertion order. Discrete series use first-seen order.
export function applyChartPalette(rows,stops){
  if(!stops?.length)return
  const palette=stops.map(({ink,location})=>({
    t:location,rgba:/^#[0-9a-f]{8}$/i.test(ink)?ink.slice(1).match(/../g).map(v=>parseInt(v,16)):null
  })).filter(p=>p.rgba&&Number.isFinite(p.t)).sort((a,b)=>a.t-b.t)
  if(!palette.length)return
  let lower=Infinity,upper=-Infinity
  const categories=new Map()
  for(const row of rows){
    if(Number.isFinite(row.scaleValue)){
      lower=Math.min(lower,row.scaleValue);upper=Math.max(upper,row.scaleValue)
    }else if(row.series!=null&&!categories.has(row.series))categories.set(row.series,categories.size)
  }
  const cache=new Map()
  for(const row of rows){
    if(row.series==null)continue
    const t=Number.isFinite(row.scaleValue)?(row.scaleValue-lower)/(upper-lower||1):
      categories.get(row.series)/Math.max(1,categories.size-1)
    if(!cache.has(t)){
      let low=0,high=palette.length-1
      while(high-low>1){
        const mid=(low+high)>>>1
        if(palette[mid].t<=t)low=mid
        else high=mid
      }
      const a=palette[low],b=palette[high],k=Math.max(0,Math.min(1,(t-a.t)/(b.t-a.t||1)))
      cache.set(t,'#'+a.rgba.map((v,i)=>Math.round(v+(b.rgba[i]-v)*k).toString(16).padStart(2,'0')).join(''))
    }
    row.start=cache.get(t)
  }
}
