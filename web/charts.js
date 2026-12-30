import {tracePath} from './graphics.js'
import {surfaceChart} from './surface.js'
import {seriesFor,traceSeries,chartScale,applyChartPalette} from './plot.js'

const numeric = new Intl.NumberFormat(undefined,{maximumFractionDigits:3,notation:'compact'})
function interval(span,ticks) {
  const step=span/Math.max(1,ticks)
  const base=10**Math.floor(Math.log10(step))
  return [1,2,2.5,5,10].find(n=>n*base>=step)*base||step
}
function color(text,accent){
  return /^#[a-f\d]{8}$/i.test(text)?text:accent
}
function plotArea(ctx,style,accent,legend,labels,w,h){
  const {legend:side,spacing=6,alignment}=legend
  if(!side||!labels.size)return {l:0,t:0,w,h}
  const vertical=side==='trailing'||side==='leading'
  const width=vertical?Math.min(w*.42,124):w
  const height=vertical?h:18
  const gap=Math.max(0,spacing)
  const rows=[...labels]
  const step=Math.min(21,h/rows.length)
  const widths=rows.map(([name])=>Math.min(width,ctx.measureText(name).width+24))
  if(!vertical){
    const total=widths.reduce((sum,n)=>sum+n,0)
    if(total>w){
      const space=Math.max(1,w-16*rows.length)
      const scale=space/Math.max(1,total-16*rows.length)
      widths.forEach((n,i)=>{widths[i]=16+Math.max(0,n-16)*scale})
    }
  }
  const span=widths.reduce((a,b)=>a+b,0)
  let x=side==='trailing'?w-width:vertical||alignment==='leading'?0:
        Math.max(0,(w-span)/(alignment==='trailing'?1:2))
  let y=vertical?(h-rows.length*step+step)/2:side==='top'?9:h-9
  ctx.textBaseline='middle'
  ctx.textAlign='left'
  for(const [i,[name,ink]] of rows.entries()){
    if(x+13>w||y+4>h)break
    ctx.fillStyle=color(ink,accent)
    ctx.beginPath();ctx.arc(x+5,y,3.8,0,2*Math.PI);ctx.fill()
    ctx.fillStyle=style.color
    ctx.fillText(name,x+14,y,Math.max(1,Math.min(w-x,vertical?width:widths[i])-16))
    if(vertical)y+=Math.max(step,12)
    else x+=widths[i]
  }
  return {l:side==='leading'?width+gap:0,t:side==='top'?height+gap:0,
    w:vertical?w-width-gap:w,h:vertical?h:h-height-gap}
}

function sectors(ctx,data,area,paint,boxes,options,style) {
  const {l,t,w,h}=area
  const cx=l+w/2, cy=t+h/2
  const total=data.reduce((sum,p)=>sum+Math.max(0,p.value),0)
  const turn=Math.PI*2,r=Math.min(w,h)*.48
  let angle=-turn/4
  if(!total||!Number.isFinite(total)||r<=0)return
  const labels=[]
  if(options.holeColor&&data[0].hole>0){
    ctx.beginPath()
    ctx.arc(cx,cy,r*Math.min(1,data[0].hole),0,turn)
    ctx.fillStyle=color(options.holeColor,'transparent')
    ctx.fill()
  }
  function caption(text,x,y,size,ink,limit){
    if(!size||limit<10)return
    ctx.font='500 '+Math.min(48,Math.max(size,6))+'px system-ui'
    ctx.fillStyle=color(ink,style.color)
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillText(text,x,y,limit)
  }
  for (const row of data) {
    if(row.value<=0)continue
    const end=angle+turn*row.value/total
    const gap=Math.max(0,Math.min(row.gap/r,(end-angle)/2))
    const start=angle+gap,finish=end-gap
    const outer=r*Math.min(1,Math.max(0,row.outer??1))
    const hole=Math.min(outer,r*Math.max(0,row.hole))
    ctx.beginPath()
    ctx.arc(cx,cy,outer,start,finish)
    ctx.arc(cx,cy,hole,finish,start,true)
    ctx.closePath()
    ctx.globalAlpha=row.opacity??1
    ctx.fillStyle=paint(row,t,t+h);ctx.fill()
    if(options.valueSize||options.entrySize){
      const mid=(angle+end)/2,distance=(hole+outer)/2
      const x=cx+Math.cos(mid)*distance,y=cy+Math.sin(mid)*distance
      const limit=Math.min(outer-hole+12,distance*(finish-start))
      if(limit>=22)labels.push({x,y,limit,row})
    }
    boxes.push({point:row,value:(angle+end+turn/2)*total/(2*turn),contains(x,y){
      const d=Math.hypot(x-cx,y-cy)
      const a=(Math.atan2(y-cy,x-cx)+turn*1.25)%turn-turn/4
      return a>=start && a<=finish && d>=hole && d<=outer
    }})
    angle=end
  }
  ctx.globalAlpha=1
  for(const {x,y,limit,row} of labels){
    const value=options.percent?numeric.format(row.value*100/total)+'%':numeric.format(row.value)
    caption(value,x,y-(options.entrySize||0)*.55,options.valueSize,options.valueInk,limit)
    caption(row.x,x,y+(options.valueSize||0)*.55,options.entrySize,options.entryInk,limit)
  }
  if(options.centerText)caption(options.centerText,cx,cy,14,null,r*data[0].hole*1.75)
}

function cartesian(ctx,dataset,series,area,style,paint,boxes,origin,layers,measure){
  const place=(index,x,y,width,above=false)=>{
    const el=layers?.children[index]
    if(!el)return
    const gap=above ? Math.max(0,Number(el.dataset.mode)||0) : 0
    el.style.left=x+'px'
    el.style.top=(y-gap)+'px'
    el.style.width=width+'px'
    el.style.visibility='visible'
  }
  let {l,t,w,h}=area
  const {bands,groups,points,paths,rules,intervals,lanes}=series
  // Reserve title gutters before computing ticks, hitboxes or layer positions.
  function title(value,fallback){
    if(!value?.text)return
    const edge=value.edge==='automatic'?fallback:value.edge
    const vertical=edge==='leading'||edge==='trailing'
    const first=edge==='leading'||edge==='top'
    const extent=vertical?w:h,span=vertical?h:w
    const size=Math.min(extent/4,14+Math.max(0,value.gap))
    if(size<10||span<4)return
    const start=vertical?t:l,offset=(first?7:extent-7)+(vertical?l:t)
    const align=value.alignment.toLowerCase()
    const low=align.includes(vertical?'top':'leading'),high=align.includes(vertical?'bottom':'trailing')
    const anchor=start+(low?0:high?span:span/2)
    const reverse=vertical&&first
    ctx.save()
    ctx.fillStyle=style.color
    ctx.globalAlpha=.75
    ctx.textBaseline='middle'
    ctx.textAlign=low===high?'center':low!==reverse?'left':'right'
    ctx.translate(vertical?offset:anchor,vertical?anchor:offset)
    if(vertical)ctx.rotate((reverse?-1:1)*Math.PI/2)
    ctx.fillText(value.text,0,0,span)
    ctx.restore()
    if(vertical){w-=size;if(first)l+=size}
    else{h-=size;if(first)t+=size}
  }
  title(dataset.xTitle,dataset.xTop?'top':'bottom')
  title(dataset.yTitle,dataset.left?'leading':'trailing')
  const min=lanes.size?0:dataset.lower??series.min,max=lanes.size|| (dataset.upper??series.max)
  const span=max===min?1:max-min
  if(!Number.isFinite(span)||span<=0)return
  const step=interval(span,Math.min(20,dataset.ticks||Math.min(8,Math.ceil(h/52))))
  const lo=lanes.size?0:dataset.lower??Math.floor(min/step)*step
  const hi=lanes.size||(dataset.upper??Math.ceil((min+span)/step)*step)
  if(!Number.isFinite(lo)||!Number.isFinite(hi)||!(hi>lo)||!(step>0))return
  const defaultFont=ctx.font
  const axisFont=style=>{
    const points={caption2:11,caption:12,footnote:13,subheadline:15,callout:16,body:17,headline:17}
    const size=points[style]??Number(style)
    return Number.isFinite(size)?'500 '+Math.min(40,Math.max(6,size))+'px system-ui':defaultFont
  }
  ctx.font=axisFont(dataset.yFont)
  const marks=lanes.size?Array.from(lanes,([label,index])=>({value:index+.5,label,grid:false})):dataset.marks
  const width=marks?marks.reduce((max,mark)=>Math.max(max,ctx.measureText(mark.label).width),0)
    :Math.max(ctx.measureText(numeric.format(lo)).width,ctx.measureText(numeric.format(hi)).width)
  const oneDimensional=points[0]?.row.kind==='horizontal'
  const pad=dataset.yLabels?Math.min(w*.24,width+12):oneDimensional?0:4
  const x0=l+(dataset.left?pad:oneDimensional?0:4),x1=l+(dataset.left?w-3:w-pad)
  let header=oneDimensional?0:points.some(p=>p.row.note!=null)||rules.some(p=>p.note!=null)?32:
    dataset.xTop||dataset.oppositeMarks?.length||points.some(p=>p.row.oppositeCaption)?25:points.some(p=>p.row.annotation)?18:9
  // A vertical rule is one line wide, but its annotation can contain an
  // entire Swift stack. Measure these few callouts at their intrinsic width.
  const noteWidths=new Map()
  for(const rule of rules){
    if(!rule.verticalRule||rule.note==null)continue
    const note=layers?.children[rule.note]
    if(!note)continue
    note.style.width='max-content'
    note.style.maxWidth=Math.max(1,x1-x0)+'px'
    noteWidths.set(rule.note,note.offsetWidth)
    header=Math.max(header,Math.min(h*.5,note.offsetHeight+(Number(note.dataset.mode)||0)+2))
  }
  const footer=dataset.xTop?6:dataset.xLayers?Math.min(h*.4,76):dataset.xLabels?25:oneDimensional?0:6
  const y0=t+Math.max(0,header+(dataset.yEndPadding??0)),y1=t+h-Math.max(0,footer+(dataset.yStartPadding??0))
  if(y1<=y0||x0>=x1)return
  const {band,atTime,center,size:bandSize,start,finish}=chartScale(series,dataset,origin,x0,x1)
  const x=dot=>center(dot.band)
  const [bottomValue,topValue]=dataset.reversed?[hi,lo]:[lo,hi]
  const y=v=>y1-(v-bottomValue)/(topValue-bottomValue)*(y1-y0)
  measure?.([x0,y0,x1-x0,y1-y0,start,finish,bottomValue,topValue])
  const clamp=v=>Math.max(y0,Math.min(y1,v))
  const outline=()=>{
    ctx.beginPath()
    ctx.roundRect(x0,y0,x1-x0,y1-y0,Math.max(0,dataset.plotRadius??0))
  }
  if(dataset.plotSurface){
    outline()
    ctx.fillStyle=color(dataset.plotSurface,style.color)
    ctx.fill()
  }
  const line=(a,b,c,d,alpha,ink,dash)=>{
    ctx.globalAlpha=ink?1:alpha
    if(dash)ctx.setLineDash(dash.filter(n=>n>=0))
    ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d)
    ctx.strokeStyle=color(ink,style.color);ctx.stroke();ctx.globalAlpha=1
    if(dash)ctx.setLineDash([])
  }
  ctx.textBaseline='middle'
  ctx.textAlign=dataset.left?'right':'left'
  if(dataset.yLabels){
    const first=Math.ceil(lo/step)
    for(let i=0;i<(marks?.length??33);i++){
      const tick=marks?marks[i].value:(first+i)*step
      if(tick>hi+step*1e-6)break
      const mark=marks?.[i]
      const pos=y(tick+(mark?.center??0))
      if(pos<y0-.01||pos>y1+.01)continue
      if(mark?.grid??(dataset.lines||!tick))line(x0,y(tick),x1,y(tick),tick?.11:.26,mark?.gridInk,mark?.dash)
      ctx.fillStyle=color(mark?.ink,style.color)
      ctx.globalAlpha=.63
      ctx.fillText(marks?marks[i].label:numeric.format(tick),dataset.left?x0-7:x1+7,pos,Math.max(1,pad-7))
      ctx.globalAlpha=1
    }
    for(const mark of dataset.insetMarks??[]){
      const pos=y(mark.value)
      if(pos<y0||pos>y1)continue
      ctx.textAlign=dataset.left?'right':'left'
      ctx.fillStyle=color(mark.ink,style.color)
      ctx.globalAlpha=.65
      ctx.fillText(mark.label,dataset.left?x1-5:x0+5,Math.min(y1-6,pos+8),Math.max(1,(x1-x0)*.44))
      ctx.globalAlpha=1
    }
  }
  ctx.textAlign='center'
  ctx.font=axisFont(dataset.xFont)
  let stride=Math.max(1,dataset.xStride||1,Math.ceil(34/band))
  if(dataset.xLabels){
    // Use compact automatic dates only in the plot. Keep the full localized
    // date in the accessibility list and any explicit AxisMarks unchanged.
    let compactDate,rightEdge=-Infinity
    if(series.dateAxis && (dataset.automaticDateAxis||dataset.oppositeMarks||points.some(p=>p.row.oppositeCaption)) && bands.size>1 && Math.max(Math.abs(series.first),Math.abs(series.last))<=8.64e12){
      const days=(series.last-series.first)/86400
      const format=days<1?{hour:'numeric',minute:'2-digit'}:days<45?{day:'numeric',month:'short'}:
        days<366?{month:'short'}:{month:'short',year:'2-digit'}
      const formatter=new Intl.DateTimeFormat(undefined,format)
      compactDate=time=>formatter.format(time*1000)
      const target=ctx.measureText(compactDate(series.first)).width+14
      stride=Math.max(stride,Math.ceil(target/band))
    }
    const tick=(px,text,space,layer,row)=>{
      if(px<x0-.1||px>x1+.1)return
      if(dataset.columns)line(px,y0,px,y1,.10)
      if(layer!=null){place(layer,px,dataset.xTop?t:y1+3,space);return}
      ctx.fillStyle=color(row?.axisInk,style.color)
      ctx.globalAlpha=.7
      ctx.fillText(text,px+(row?.axisDX??0),(dataset.xTop?y0-12:y1+14)+(row?.axisDY??0),Math.max(2,space-3))
      ctx.globalAlpha=1
    }
    let xMarks=dataset.xMarks
    if(!xMarks&&lanes.size&&compactDate&&finish>start){
      // Label the entire timeline, including gaps between events. A late
      // shift can still finish hours after the last recorded start.
      const seconds=finish-start
      const n=Math.max(2,Math.floor((x1-x0)/64))
      const step=seconds<86400*2?([1,2,3,4,6,8,12,24].find(h=>3600*h>=seconds/n)??24)*3600:
        Math.max(1,Math.ceil(seconds/(86400*n)))*86400
      const format=new Intl.DateTimeFormat(undefined,seconds<86400*2?{hour:'numeric'}:{day:'numeric',month:'short'})
      xMarks=[]
      for(let i=0;i<=n+1&&start+step*i<=finish;i++){
        const value=start+step*i
        xMarks.push({value,label:format.format(value*1000),grid:true})
      }
    }
    if(xMarks?.length){
      const ticks=(marks,top)=>{
        let right=-Infinity
        for(const m of marks){
          const edge=atTime(m.value)
          if(m.grid&&edge>=x0&&edge<=x1)line(edge,y0,edge,y1,.10,m.gridInk,m.dash)
          const px=atTime(m.value,m.center)+(m.dx??0)
          if(!m.label||px<x0-.1||px>x1+.1)continue
          const width=Math.min(x1-x0,ctx.measureText(m.label).width)
          const x=Math.max(x0+width/2,Math.min(x1-width/2,px))
          if(x-width/2<right+4)continue
          ctx.fillStyle=color(m.ink,style.color)
          ctx.globalAlpha=m.ink?1:.7
          ctx.fillText(m.label,x,(top?y0-12:y1+14)+(m.dy??0),Math.max(1,width))
          ctx.globalAlpha=1
          right=x+width/2
        }
      }
      ticks(xMarks,dataset.xTop)
      if(dataset.oppositeMarks)ticks(dataset.oppositeMarks,true)
    }else for(const b of bands.values()){
      if(b.row.oppositeCaption && center(b)>=x0 && center(b)<=x1){
        ctx.fillStyle=style.color
        const half=Math.min(32,ctx.measureText(b.row.oppositeCaption).width/2)
        ctx.fillText(b.row.oppositeCaption,Math.max(x0+half,Math.min(center(b),x1-half)),y0-12,64)
      }
      if(b.index%stride)continue
      const label=b.row.caption??(compactDate&&Number.isFinite(b.row.timestamp)?compactDate(b.row.timestamp):b.row.x)
      let px=center(b)
      if(compactDate){
        const half=Math.min((x1-x0)/2,ctx.measureText(label).width/2)
        if(px<x0-.1||px>x1+.1)continue
        px=Math.max(x0+half,px)
        if(px-half<rightEdge+6)continue
        if(px+half>x1)px=Math.max(rightEdge+6+half,x1-half)
        if(px+half>x1+.1)continue
        rightEdge=px+half
      }
      tick(px,label,band*stride,b.row.xLayer,b.row)
    }
  }
  ctx.font=defaultFont
  ctx.save()
  ctx.beginPath();ctx.rect(x0,y0-3,x1-x0,y1-y0+6);ctx.clip()
  const areaOutline=dots=>{
    const base=dots[0].base
    if(dots.every(dot=>dot.base===base)){
      ctx.lineTo(x(dots.at(-1)),y(base));ctx.lineTo(x(dots[0]),y(base))
    }else{
      for(let i=dots.length-1;i>=0;--i)ctx.lineTo(x(dots[i]),y(dots[i].base))
    }
    ctx.closePath()
  }
  const maskAlpha=row=>/^#[a-f\d]{8}$/i.test(row.start)?parseInt(row.start.slice(-2),16)/255:1
  const maskBounds=mask=>[atTime(mask.timestamp??mask.abscissa),atTime(mask.until)].sort((a,b)=>a-b)
  for(const dots of paths.values()){
    const {row}=dots[0]
    const mask=dataset.data[row.maskIndex]
    if(mask){
      const [a,b]=maskBounds(mask)
      ctx.save()
      ctx.beginPath();ctx.rect(a,y0,b-a,y1-y0);ctx.clip()
    }
    ctx.beginPath()
    traceSeries(ctx,dots,x,y)
    ctx.globalAlpha=row.opacity??1
    if(mask)ctx.globalAlpha*=maskAlpha(row)*(mask.opacity??1)
    ctx.lineWidth=Math.max(.1,row.stroke??2)
    ctx.setLineDash(row.dash?.filter(d=>d>=0)??[])
    ctx.strokeStyle=ctx.fillStyle=paint(mask??row,y0,y1)
    if(row.kind==='area'){
      areaOutline(dots)
      if(!mask&&!row.end)ctx.globalAlpha*=.22
      ctx.fill()
    }else ctx.stroke()
    if(mask)ctx.restore()
  }
  for(const stripe of intervals){
    if((stripe.timestamp??stripe.abscissa)==null||stripe.until==null)continue
    const start=atTime(stripe.timestamp??stripe.abscissa),end=atTime(stripe.until)
    ctx.save()
    ctx.globalAlpha=stripe.opacity??.2
    ctx.fillStyle=paint(stripe,y0,y1)
    ctx.fillRect(start,y0,end-start,y1-y0)
    ctx.restore()
  }
  ctx.restore()
  function rule(row){
    const pos=row.verticalRule?atTime(row.timestamp??row.abscissa??row.x,(row.interval??0)/2)+(row.dx??0):y(row.value)
    if(!Number.isFinite(pos)||(row.verticalRule?pos<x0||pos>x1:pos<y0||pos>y1))return
    const a=row.verticalRule?pos:row.timestamp!=null?Math.max(x0,atTime(row.timestamp)):x0
    const b=row.verticalRule?pos:row.until!=null?Math.min(x1,atTime(row.until)):x1
    if(a>b)return
    ctx.save()
    ctx.lineWidth=Math.max(.1,row.stroke??1)
    ctx.setLineDash(row.dash?.filter(d=>d>=0)??[])
    ctx.strokeStyle=ctx.fillStyle=paint(row,y0,y1)
    ctx.globalAlpha=row.opacity??1
    ctx.beginPath();ctx.moveTo(a,row.verticalRule?y0:pos);ctx.lineTo(b,row.verticalRule?y1:pos);ctx.stroke()
    const noteY=row.verticalRule?y0:pos
    if(row.note!=null){
      const width=noteWidths.get(row.note)||Math.min(x1-x0,Math.max(60,b-a))
      place(row.note,Math.max(x0+width/2,Math.min(x1-width/2,(a+b)/2)),noteY,width,true)
    }else if(row.annotation){ctx.textAlign='left';ctx.fillText(row.annotation,a+4,noteY-8,x1-x0)}
    ctx.restore()
  }
  for(const row of rules)if(row.layer<0)rule(row)
  if(dataset.plotRadius){ctx.save();outline();ctx.clip()}
  const symbols=new Map()
  for (const dot of points){
    const {row}=dot
    if(dot.from!=null&&dot.until!=null){
      const a=atTime(dot.from),b=atTime(dot.until)
      const left=Math.max(x0,Math.min(a,b)),right=Math.min(x1,Math.max(a,b))
      if(!(right>left))continue
      const step=(y1-y0)/Math.max(1,lanes.size)
      const height=Math.max(0,Math.min(step,row.barHeight??step*(row.barRatio??(lanes.size===1?1:.78))))
      const mid=y((dot.lane??0)+.5)
      const u=dot.lane==null?clamp(y(dot.end)):mid-height/2
      const v=dot.lane==null?clamp(y(dot.base)):mid+height/2
      const top=Math.min(u,v),bottom=Math.max(u,v)
      if(bottom<=top)continue
      ctx.fillStyle=paint(row,top,bottom)
      ctx.globalAlpha=row.opacity??1
      ctx.beginPath()
      ctx.roundRect(left,top,right-left,bottom-top,Math.max(0,row.radius??0))
      ctx.fill()
      if(row.note!=null)place(row.note,(left+right)/2,top,right-left,true)
      if(boxes.length<1500)boxes.push({point:row,value:dataset.dateSelection?row.timestamp:undefined,
        contains:(x,y)=>x>=left&&x<=right&&y>=top&&y<=bottom})
      continue
    }
    const size=bandSize(row)/(row.group!=null?groups.size:1)
    const px=x(dot)+(row.group!=null?(groups.get(row.group)+.5-groups.size/2)*size:0)
    if(px<x0||px>x1)continue
    const top=clamp(y(dot.end)+(row.endOffset??0)),bottom=clamp(y(dot.base)+(row.baseOffset??0))
    const mask=dataset.data[row.maskIndex]
    if(mask){
      const [a,b]=maskBounds(mask)
      if(px<a||px>b)continue
    }
    ctx.fillStyle=mask?paint(mask,y0,y1):paint(row,top,bottom)
    ctx.globalAlpha=row.opacity??1
    if(mask)ctx.globalAlpha*=maskAlpha(row)*(mask.opacity??1)
    if(row.kind==='bar'||row.kind==='rectangle'){
      const w=Math.max(.5,row.width??size*(row.widthRatio??.72))
      ctx.beginPath()
      ctx.roundRect(px-w/2,Math.min(top,bottom),w,Math.abs(bottom-top),
        Math.max(0,row.radius??Math.min(4,size*.09)))
      ctx.fill()
    }else if(row.marker!=null&&dot.end>=lo&&dot.end<=hi){
      place(row.marker,px,top,Math.max(size,24))
    }else if((row.kind==='point'||row.symbol!=null)&&dot.end>=lo&&dot.end<=hi){
      if(row.symbol!=null&&!symbols.has(row.symbol))symbols.set(row.symbol,symbols.size)
      const shape=({'@circle':0,'@square':1,'@triangle':2,'@diamond':3})[row.symbol]??(symbols.get(row.symbol)??0)%3
      const r=Math.sqrt(Math.max(0,row.size??28)/Math.PI)
      ctx.beginPath()
      if(row.vector?.length){
        ctx.save()
        ctx.translate(px-r,top-r)
        ctx.scale(2*r,2*r)
        tracePath(ctx,new Uint32Array(row.vector))
        ctx.restore()
      }else if(shape===0)ctx.arc(px,top,r,0,2*Math.PI)
      else if(shape===1)ctx.rect(px-r,top-r,2*r,2*r)
      else if(shape===2){ctx.moveTo(px,top-r);ctx.lineTo(px+r,top+r);ctx.lineTo(px-r,top+r);ctx.closePath()}
      else if(shape===3){ctx.moveTo(px,top-r);ctx.lineTo(px+r,top);ctx.lineTo(px,top+r);ctx.lineTo(px-r,top);ctx.closePath()}
      if(row.ring>0){ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=row.ring;ctx.stroke()}
      else ctx.fill()
    }
    if(row.note!=null)place(row.note,px,Math.min(top,bottom),Math.max(size,40),true)
    else if(row.annotation){
      ctx.fillStyle=style.color
      ctx.fillText(row.annotation,px,Math.min(top,bottom)-9,Math.max(1,size-1))
    }
    if(boxes.length<1500&&row.kind!=='area')boxes.push({point:row,value:dataset.dateSelection?row.timestamp:undefined,
      contains:(a,b)=>Math.abs(px-a)<=size/2&&(dataset.dateSelection?b>=y0&&b<=y1:
        row.kind==='bar'?b>=Math.min(top,bottom)&&b<=Math.max(top,bottom):Math.abs(b-top)<10)})
  }
  if(dataset.plotRadius)ctx.restore()
  if(dataset.plotBorder){
    const [thickness,ink]=dataset.plotBorder.split(' ')
    ctx.save()
    outline()
    ctx.lineWidth=Math.max(.1,Number(thickness))
    ctx.strokeStyle=color(ink,style.color)
    ctx.stroke()
    ctx.restore()
  }
  for(const row of rules)if(!(row.layer<0))rule(row)
  return x1-x0
}
// Layout in logical points on data/size changes. The accessible list keeps
// labels available to AT without placing one DOM element over every mark.
export function chart(el,value) {
  const dataset=JSON.parse(value)
  if(dataset.surface!=null)return surfaceChart(el,dataset)
  el.removeAttribute('aria-keyshortcuts')
  const {data}=dataset
  if(!Array.isArray(data)||data.some(row=>!Number.isFinite(row.value)))throw Error('Invalid chart data')
  const label=p=>[p.label||(p.series&&p.series!==p.x?[p.series,p.x].join(', '):p.x),p.readout||p.measure+' '+p.y].join(', ')
  el.setAttribute('role','figure')
  el.toggleAttribute('data-one-dimensional',data[0]?.kind==='horizontal')
  const ax=dataset.accessible
  el.setAttribute('aria-label',ax?.title||(data.length?data[0].measure+' chart':'Empty chart'))
  if(ax?.details)el.setAttribute('aria-description',ax.details)
  else el.removeAttribute('aria-description')
  const canvas=document.createElement('canvas')
  canvas.setAttribute('aria-hidden','true')
  const items=document.createElement('ol')
  let count=0
  if(ax){
    count=ax.total
    for(const text of ax.rows){
      const item=document.createElement('li')
      item.textContent=text
      items.append(item)
    }
  }else{
    for(const row of data){
      if(row.hidden||++count>500)continue
      const item=document.createElement('li')
      if(row.identifier)item.dataset.identifier=row.identifier
      item.textContent=label(row)
      items.append(item)
    }
  }
  if(count>500){
    const more=document.createElement('li')
    more.textContent=(count-500)+' more data points'
    items.append(more)
  }
  el.replaceChildren(canvas,items)
  applyChartPalette(data,dataset.continuous)
  const series=seriesFor(data,dataset.includesZero)
  if(!dataset.measurePlot)el.plotMetrics=null
  let boxes=[],width,drag,scrolled=false
  const canPan=dataset.visible>0&&dataset.end-dataset.start>dataset.visible
  const key=[dataset.start,dataset.end,dataset.initial,dataset.visible].join(',')
  if(el.chartDomain!==key){
    el.chartOrigin=dataset.initial??dataset.start
    el.chartDomain=key
  }
  const clamp=v=>canPan?Math.max(dataset.start,Math.min(dataset.end-dataset.visible,v)):v
  el.chartOrigin=clamp(el.chartOrigin)
  function target(e){
    const bounds=canvas.getBoundingClientRect()
    const x=(e.clientX-bounds.left)*el.logicalWidth/bounds.width
    const y=(e.clientY-bounds.top)*el.logicalHeight/bounds.height
    return boxes.find(b=>b.contains(x,y))
  }
  el.style.touchAction=canPan?'pan-y':''
  el.style.cursor=canPan?'grab':dataset.interactive?'pointer':''
  if(canPan||dataset.interactive)el.tabIndex=0
  else el.removeAttribute('tabindex')
  el.onpointerdown=canPan?e=>{
    scrolled=false
    if(e.isPrimary&&!e.button&&width)drag={x:e.clientX,y:e.clientY,origin:el.chartOrigin,id:e.pointerId,
      scale:el.logicalWidth/canvas.getBoundingClientRect().width}
  }:null
  el.onpointermove=e=>{
    if(drag?.id===e.pointerId){
      const dx=e.clientX-drag.x
      if(!drag.active){
        if(Math.abs(e.clientY-drag.y)>Math.max(7,Math.abs(dx))){drag=null;return}
        if(Math.abs(dx)<6)return
        el.setPointerCapture(e.pointerId)
        drag.active=true
      }
      el.chartOrigin=clamp(drag.origin-dx*drag.scale/width*dataset.visible)
      el.repaintChart()
    }else{
      const mark=target(e)
      el.title=mark?label(mark.point):''
    }
  }
  el.onpointercancel=el.onpointerup=()=>{
    scrolled=!!drag?.active
    if(scrolled&&dataset.alignTo>0){
      const base=dataset.initial??dataset.start
      el.chartOrigin=clamp(base+Math.round((el.chartOrigin-base)/dataset.alignTo)*dataset.alignTo)
      el.repaintChart()
    }
    drag=null
  }
  el.onclick=dataset.interactive?e=>{if(!scrolled)el.selectChart(target(e)?.value??-1)}:null
  el.onkeydown=e=>{
    if(e.key==='Escape'&&dataset.interactive){el.selectChart(-1);return}
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return
    const delta=e.key==='ArrowLeft'?-1:1
    if(canPan){
      el.chartOrigin=clamp(el.chartOrigin+delta*dataset.visible/7)
      el.repaintChart()
    }else if(dataset.interactive&&boxes.length){
      const i=el.chartChoice=((el.chartChoice??(delta===1?-1:0))+delta+boxes.length)%boxes.length
      el.selectChart(boxes[i].value)
      el.title=label(boxes[i].point)
    }else return
    e.preventDefault()
    e.stopPropagation()
  }
  el.repaintChart=()=>{
    const w=el.logicalWidth,h=el.logicalHeight
    if(!w||!h)return
    const scale=Math.min(devicePixelRatio,4096/Math.max(w,h))
    const pixelWidth=Math.round(w*scale),pixelHeight=Math.round(h*scale)
    if(canvas.width!==pixelWidth)canvas.width=pixelWidth
    if(canvas.height!==pixelHeight)canvas.height=pixelHeight
    const ctx=canvas.getContext('2d')
    ctx.setTransform(scale,0,0,scale,0,0)
    ctx.clearRect(0,0,w,h)
    if (!data.length)return
    const style=getComputedStyle(el)
    const accent=style.getPropertyValue('--ink').trim()||'#0088ff'
    ctx.lineWidth=1
    ctx.setLineDash([])
    ctx.globalAlpha=1
    ctx.font='500 11px system-ui'
    boxes=[]
    function paint(row,top,bottom){
      const start=color(row.start,accent)
      if(!row.end)return start
      const g=ctx.createLinearGradient(0,top,0,bottom)
      if(row.stops?.length){
        for(const stop of row.stops)g.addColorStop(Math.max(0,Math.min(1,stop.location)),color(stop.ink,accent))
      }else{
        g.addColorStop(0,start)
        g.addColorStop(1,color(row.end,accent))
      }
      return g
    }
    const area=plotArea(ctx,style,accent,dataset,series.labels,w,h)
    if(data[0].kind==='sector')sectors(ctx,data,area,paint,boxes,dataset,style)
    else {
      const layers=el.nextElementSibling?.firstElementChild
      const above=layers?.dataset.effect==='chartLayers'?layers:null
      if(above)for(const child of above.children)child.style.visibility='hidden'
      width=cartesian(ctx,dataset,series,area,style,paint,boxes,el.chartOrigin,above,dataset.measurePlot?el.measureChart:null)
    }
  }
  if(dataset.xLayers || data.some(row=>row.note!=null||row.marker!=null)){
    // The label views land later in the same scene transaction.
    queueMicrotask(()=>el.repaintChart?.())
  } else el.repaintChart()
}
