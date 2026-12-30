import assert from 'node:assert/strict'

// An empty canvas can still have a perfectly valid accessibility tree.
function coverage(canvas){
  const {width,height}=canvas
  const {data}=canvas.getContext('2d').getImageData(0,0,width,height)
  let color=0,red=0,green=0,blue=0,center=0
  for(let i=0;i<data.length;i+=4){
    const r=data[i],g=data[i+1],b=data[i+2]
    if(data[i+3]<20||Math.max(r,g,b)-Math.min(r,g,b)<42)continue
    color++
    if(r>g+80)red++
    if(g>r+60)green++
    if(b>r+130&&b>g+65){blue++;center+=i/4%width}
  }
  return {width,height,color,red,green,blueX:center/(blue*width||1)}
}

export async function chartBook({page,ui,role,click,radio,see}){
  const snapshots=ui.locator('[data-effect=renderedImage]')
  const chart=ui.locator('[data-view=chart]:visible').first()
  const canvas=chart.locator('canvas')
  const gesture=ui.locator('[data-view=gesture]:visible').first()
  const annotation=ui.locator('[data-view=geometry]:visible [data-view=text]')
  const open=async name=>{
    await role('button',name).first().click()
    await role('button',/Back/).waitFor()
    await canvas.waitFor()
    // Wait for the new chart's host measurement and navigation translation
    // before converting logical plot positions into physical mouse points.
    await paint()
    await chart.evaluate(async el=>{
      const animations=[]
      for(let p=el;p;p=p.parentElement){
        animations.push(...p.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)))
      }
      await Promise.allSettled(animations.map(a=>a.finished))
    })
  }
  const back=async()=>{
    await role('button',/Back/).first().click()
    await role('button','Filter').waitFor()
  }
  const point=async(el,x,y=.4)=>{
    const b=await el.boundingBox()
    return {x:b.x+b.width*x,y:b.y+b.height*y}
  }
  const tap=async(el,x,y)=>{
    const p=await point(el,x,y)
    await page.mouse.click(p.x,p.y)
  }
  const drag=async(start,end)=>{
    const a=await point(gesture,start),b=await point(gesture,end)
    await page.mouse.move(a.x,a.y)
    await page.mouse.down()
    await page.mouse.move(b.x,b.y,{steps:7})
    await page.mouse.up()
  }
  const paint=()=>ui.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  const pixels=async()=>{await paint();return canvas.evaluate(coverage)}
  await role('heading','Charts').waitFor()
  await snapshots.nth(24).waitFor({state:'attached'})
  assert.equal(await snapshots.count(),25)
  const images=snapshots.locator('[data-view=chart] canvas')
  assert.equal(await images.count(),26)
  await paint()
  for(let i=0;i<26;i++){
    const ink=await images.nth(i).evaluate(coverage)
    assert(ink.color>100,'No colored marks in chart '+i)
  }

  await open(/^iPhone Storage/)
  assert.equal(await chart.evaluate(e=>e.offsetHeight),50)
  const used=await pixels()
  await role('switch','Show Chart Legend').click()
  await ui.locator('[role=switch][aria-checked=false]').first().waitFor()
  assert((await pixels()).color>used.color*1.3,'The plot must reclaim the hidden legend area')
  await back()
  await open(/^Screen Time/)
  const monday=await pixels()
  assert(monday.blueX>0&&monday.blueX<.2)
  await tap(canvas,.6,.5)
  let selected
  for(let i=0;i<20;i++){
    selected=await pixels()
    if(selected.blueX>.45&&selected.blueX<.75)break
  }
  assert(selected.blueX>.45&&selected.blueX<.75,JSON.stringify({monday,selected}))
  await back()

  await click('Filter')
  await radio('Bar')
  await role('menu','Filter').waitFor({state:'hidden'})
  assert.equal(await snapshots.count(),7)
  await open(/^Time Sheet/)
  await tap(chart,.19,.77)
  const note=ui.locator('[data-effect=chartNote]').first()
  await note.getByText('Duration: 1h 28m').waitFor()
  assert.match(await note.innerText(),/Clocked in .*8:00.*Clocked out .*9:28/s)
  const frame=await ui.boundingBox(),box=await note.boundingBox()
  assert(box.width>140&&box.x>=frame.x&&box.x+box.width<=frame.x+frame.width&&box.y>frame.y+80)
  await back()
  await click('Filter')
  assert.equal(await role('radio','Bar').getAttribute('aria-checked'),'true')
  await radio('Show all')
  await role('button',/^Candle Stick/).waitFor()
  assert.equal(await snapshots.count(),25)

  await open(/^Customizable Heat Map/)
  const cells=chart.locator('li')
  assert.equal(await cells.count(),100)
  const heat=await pixels()
  assert(heat.green>500&&heat.red>500)
  await role('button','+').first().click()
  await see('Rows: 11')
  assert.equal(await cells.count(),110)
  await back()

  await open(/^Line Chart with Lollipop/)
  await drag(.24,.66)
  await annotation.nth(1).waitFor()
  const [date,value]=await annotation.allTextContents()
  const daily=await chart.locator('li').filter({hasText:date}).first().innerText()
  assert(daily.includes(value+' sold'),daily)
  await role('switch','Lollipop').click()
  await annotation.first().waitFor({state:'hidden'})
  await back()

  await open(/^Candle Stick Chart/)
  assert.equal(await chart.getAttribute('aria-label'),'Apple Stock Price')
  const prices=async()=>{
    await annotation.nth(8).waitFor()
    const [date,o,open,c,close,h,high,l,low]=await annotation.allTextContents()
    assert.deepEqual([o,c,h,l],['O:','C:','H:','L:'])
    const data=await chart.locator('li').filter({hasText:date}).first().innerText()
    for(const [name,price] of Object.entries({Opening:open,Closing:close,High:high,Low:low})){
      assert(data.includes(name+': '+price),data)
    }
    const surface=ui.locator('[data-effect=material][data-mode=thick]:visible').first()
    await surface.waitFor()
    assert.notEqual(await surface.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)')
    return date
  }
  await tap(gesture,.41)
  const first=await prices()
  await drag(.41,.78)
  await ui.getByText(first,{exact:true}).first().waitFor({state:'hidden'})
  assert.notEqual(await prices(),first)
  await tap(gesture,.78)
  await annotation.first().waitFor({state:'hidden'})
  await back()
  await open(/^Line with changing gradient/)
  assert.equal(await chart.getAttribute('aria-label'),'UV Index')
  assert.equal(await chart.locator('li').count(),24)
  const ink=await pixels()
  assert(ink.green>500&&ink.red>500&&ink.color>5000,'Missing gradient-mask paths')
  return '25 snapshots · 26 plotted canvases → storage legend → weekday → category filter → 1h 28m shift → 110 cells → price selection → masked UV curve'
}
