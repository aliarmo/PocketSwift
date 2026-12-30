import test from 'node:test'
import assert from 'node:assert/strict'
import {applyChartPalette,chartScale,seriesFor} from '../web/plot.js'

const day=86400
const start=Date.UTC(2025,0,1)/1000
const axis={start,end:start+7*day}
const point=(time,interval=day)=>({kind:'bar',timestamp:time,interval,value:1})

test('interleaved measures at the same date draw independent lines and areas',()=>{
  const data=[0,1,2].flatMap(i=>['Expense','Income'].flatMap((measure,j)=>
    ['line','area'].map(kind=>({kind,measure,timestamp:start+i*day,value:j*10+i}))))
  const {paths}=seriesFor(data)
  assert.equal(paths.size,4)
  assert.deepEqual([...paths.values()].map(rows=>rows.map(r=>r.end)),[[0,1,2],[0,1,2],[10,11,12],[10,11,12]])
  assert.equal(seriesFor(data.map(row=>({...row,series:'explicit'}))).paths.size,2)
})

test('Calendar units keep sparse and single-day grouped bars inside their day',()=>{
  const first=start+day
  const sparse=seriesFor([{...point(first),group:'one'},{...point(first),group:'two'},point(start+5*day)])
  const {center,band,atTime}=chartScale(sparse,axis,start,15,365)
  assert.equal(band,50)
  assert.equal(center(sparse.bands.get(first)),90)
  assert.equal(center(sparse.bands.get(start+day*5)),290)
  assert.equal(atTime(start+2*day),115)
  // The same scale is used by vertical rules and date ranges.
  assert.equal(atTime(first+day*.75),102.5)
  const single=seriesFor([point(first)])
  const visible=chartScale(single,{...axis,visible:2*day},start,10,210)
  assert.equal(visible.band,100)
  assert.equal(visible.center(single.bands.get(first)),160)
  const only=seriesFor([{...point(first),kind:'line'}])
  assert.equal(chartScale(only,{},undefined,0,100).center(only.bands.get(first)),50)
})
test('Each calendar interval has its own duration across DST and partial domains',()=>{
  const shortened=23*3600
  const spring=point(start,shortened),next=point(start+shortened)
  const data=seriesFor([spring,next])
  const scale=chartScale(data,{visible:day+shortened},start,0,470)
  assert.equal(scale.size(spring),230)
  assert.ok(Math.abs(scale.size(next)-240)<.001)
  assert.equal(scale.center(data.bands.get(start)),115)
  assert.equal(scale.center(data.bands.get(start+shortened)),350)
  const empty=chartScale(seriesFor([]),{...axis,xMarks:[{value:start}]},start,0,700)
  assert.equal(empty.atTime(start+4*day),400)
})
test('Category bands preserve source order and continuous lines do not pad their end points',()=>{
  const categories=seriesFor(['z','a','b'].map(x=>({kind:'bar',value:1,x})))
  const scale=chartScale(categories,{},undefined,0,300)
  assert.deepEqual([...categories.bands.values()].map(scale.center),[50,150,250])
  const line=seriesFor([0,1,3].map(x=>({kind:'line',timestamp:start+x*day,value:x})))
  const linear=chartScale(line,{},undefined,0,300)
  assert.deepEqual([...line.bands.values()].map(linear.center),[0,100,300])
})

test('Span marks include both ends, preserve lane order and honor a wider explicit domain',()=>{
  const data=seriesFor([
    {kind:'span',abscissa:0,until:-18,yCategory:'0–9',value:0},
    {kind:'span',abscissa:0,until:22,yCategory:'0–9',value:0},
    {kind:'span',abscissa:0,until:3,yCategory:'10–19',value:0},
  ])
  assert.deepEqual([...data.lanes], [['0–9',0],['10–19',1]])
  const scale=chartScale(data,{},undefined,10,210)
  assert.deepEqual([-18,0,22].map(n=>scale.atTime(n)),[10,100,210])
  const explicit=chartScale(data,{start:-40,end:40},-40,10,210)
  assert.deepEqual([explicit.atTime(-40),explicit.atTime(0),explicit.atTime(40)],[10,110,210])
  const stack=seriesFor([64,8,6].map(value=>({kind:'horizontal',abscissa:value,value,y:''})))
  assert.deepEqual(stack.points.map(p=>[p.from,p.until]),[[0,64],[64,72],[72,78]])
  assert.equal(chartScale(stack,{start:0,end:128},0,0,256).atTime(78),156)
})

test('Stack offsets use the final sum per group and sign for normalized and centered plots',()=>{
  const series=mode=>seriesFor([6,4,-3,-9].map(value=>({kind:'area',stacking:mode,x:'a',value})))
  const extents=data=>data.points.map(p=>[p.base,p.end])
  assert.deepEqual(extents(series('center')),[[1,7],[7,11],[1,-2],[-2,-11]])
  assert.deepEqual(extents(series('normalized')),[[0,.6],[.6,1],[0,-.25],[-.25,-1]])
  assert.deepEqual(extents(series('unstacked')),[[0,6],[0,4],[0,-3],[0,-9]])
})

test('A gradient mask keeps separate paths and uses real numeric distances for irregular samples',()=>{
  const data=seriesFor([0,1].flatMap(maskIndex=>[
    {kind:'band',abscissa:1,until:12,masked:true},
    ...[1,2,12].map(abscissa=>({kind:'line',abscissa,value:3,measure:'UV',maskIndex})),
  ]))
  assert.equal(data.intervals.length,0)
  assert.equal(data.paths.size,2)
  assert.equal(data.dateAxis,false)
  const scale=chartScale(data,{},undefined,5,115)
  assert.deepEqual([...data.bands.values()].map(scale.center),[5,15,115])
})

test('Color scales interpolate sRGB stops by value, independent of row order',()=>{
  const rows=[14,0,7,3.5,14].map(scaleValue=>({scaleValue,series:String(scaleValue)}))
  applyChartPalette(rows,[
    {location:1,ink:'#ff0000ff'},
    {location:0,ink:'#00000000'},
    {location:.5,ink:'#00ff00ff'},
  ])
  assert.deepEqual(rows.map(r=>r.start),['#ff0000ff','#00000000','#00ff00ff','#00800080','#ff0000ff'])
})
