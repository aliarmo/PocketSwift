import test from 'node:test'
import assert from 'node:assert/strict'
import {zipSync,strToU8} from 'fflate'
import {playground,dropProject} from './playground.js'

const red='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
const blue='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC'
const swift=String.raw`import SwiftUI

struct Band: Layout {
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Void) -> CGSize {
    CGSize(width:proposal.width ?? 200, height:70)
  }
  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Void) {
    var x=0.0
    for view in subviews {
      let size=view.sizeThatFits(.unspecified)
      // Re-propose the measured size, as a wrapping layout would. This must
      // not lock a child to its bootstrap size before the browser measures it.
      view.place(at: CGPoint(x:x,y:0),anchor:.topLeading,proposal:ProposedViewSize(size))
      x += size.width + 10
    }
  }
}
struct Diagonal: Layout {
  struct Cache { var half:Double }
  func makeCache(subviews: Subviews) -> Cache { Cache(half:0) }
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
    let width = proposal.width ?? 120
    cache.half=width/2
    return CGSize(width:width,height:64)
  }
  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) {
    for i in subviews.indices {
      subviews[i].place(at:CGPoint(x:cache.half + Double(i*20),y:bounds.midY),
        anchor:.center,proposal:ProposedViewSize(width:16,height:32))
    }
  }
}
struct ContentView: View {
  @State private var wide=false
  var thumbnail: some View {
    let renderer=ImageRenderer(content: Image("red").resizable())
    renderer.proposedSize=ProposedViewSize(width:20,height:20)
    renderer.scale=2
    return Image(renderer.cgImage!, scale:2, label:Text("Red preview")).resizable()
  }
  var body:some View {
    VStack {
      Band {
        Text("First").frame(width:wide ? 112 : 66,height:40)
        Text("Second").frame(width:74,height:40)
      }.frame(width:240, height:70)
      Diagonal {
        ForEach(0..<2) { _ in Color.red }
      }.frame(width:wide ? 240 : 160,height:64)
      Canvas { context, size in
        context.drawLayer { layer in
          layer.translateBy(x:40,y:20)
          layer.rotate(by:.degrees(90))
          layer.scaleBy(x:2,y:1)
          layer.draw(Image("red"),in:CGRect(x:0,y:0,width:15,height:10))
        }
        context.draw(Image("blue"),in:CGRect(x:80,y:10,width:20,height:20))
      }.frame(width:120,height:60)
      thumbnail.frame(width:42,height:42)
      Button("Resize"){wide.toggle()}
    }
  }
}`

test('Custom layouts receive real child measurements, preserve anchors and update on resize. Canvas isolates transforms.',{timeout:90000},async t=>{
  const {page,origin,ready,ui,click,see}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  const buffer=Buffer.from(zipSync({
    'App/ContentView.swift':strToU8(swift),
    'App/red.png':Buffer.from(red,'base64'),
    'App/blue.png':Buffer.from(blue,'base64'),
  }))
  await dropProject(page,{name:'Layout.zip',mimeType:'application/zip',buffer})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await see('Second')
  const positions=async(wide)=>{
    await page.waitForFunction(wide=>{
      const slots=document.querySelectorAll('#screen [data-effect=slotLayout]')
      return slots.length===4 && Math.abs(parseFloat(slots[1].style.left)-(wide?122:76))<1 &&
        Math.abs(parseFloat(slots[2].style.left)-(wide?120:80))<1
    },wide,{timeout:4000})
    const rects=await ui.locator('[data-effect=slotLayout]').evaluateAll(slots=>slots.map(el=>{
      const box=el.getBoundingClientRect()
      const parent=el.parentElement.getBoundingClientRect()
      const scale=parent.width/el.parentElement.offsetWidth
      return [box.x-parent.x,box.y-parent.y,box.width,box.height].map(v=>Math.round(v/scale))
    }))
    assert.deepEqual(rects,[[0,0,wide?112:66,40],[wide?122:76,0,74,40],
      [wide?112:72,16,16,32],[wide?132:92,16,16,32]])
  }
  await positions(false)
  await click('Resize')
  await positions(true)
  const preview=ui.getByRole('img',{name:'Red preview'})
  await preview.waitFor()
  await page.waitForFunction(()=>{
    const canvas=document.querySelector('#screen [data-view=canvas] > canvas')
    const context=canvas.getContext('2d')
    const color=(x,y)=>Array.from(context.getImageData(x*canvas.width/120,y*canvas.height/60,1,1).data).join()
    return color(35,40)==='255,0,0,255' && color(90,20)==='0,0,255,255' && color(1,1)==='0,0,0,0'
  },null,{timeout:4000})
  assert.equal(await preview.locator('img').evaluate(el=>el.naturalWidth),1)
})

test('Fitted drawings share a fixed height like SwiftUI and keep their size when scrolling',{timeout:60000},async t=>{
  const {page,ui,origin,ready}=await playground(t)
  await page.goto(origin)
  await ready()
  await page.fill('#source',String.raw`import SwiftUI
@main struct Demo:App{var body:some Scene{WindowGroup{Screen()}}}
struct Box:View{
  let id:String
  var body:some View{
    ZStack{Rectangle().fill(.red);Circle().stroke(.black)}.aspectRatio(1,contentMode:.fit)
      .accessibilityElement(children:.ignore).accessibilityLabel(id)
  }
}
struct Screen:View{
  @State private var height=300.0
  func cell(_ id:String)->some View{
    Button{}label:{VStack(spacing:4){Box(id:id).frame(maxWidth:.infinity,maxHeight:.infinity);Color.gray.frame(width:60,height:16)}}.buttonStyle(.plain)
  }
  var body:some View{
    ScrollView{
      VStack(spacing:8){
        Button("Taller"){height=600}
        HStack(spacing:14){
          VStack(spacing:10){cell("a1");cell("a2")}.frame(maxWidth:.infinity)
          VStack(spacing:10){cell("b1");cell("b2");cell("b3")}.frame(maxWidth:.infinity)
        }.frame(height:height)
        VStack(spacing:6){Box(id:"c");Color.gray.frame(width:60,height:16)}.frame(width:200,height:100)
        ZStack{Box(id:"d").padding(10)}.frame(width:200,height:80)
        Box(id:"free")
      }.frame(width:320)
    }
  }
}`)
  await page.click('#run')
  await ui.getByRole('button',{name:'Taller'}).waitFor()
  await ready()
  // Reference sizes measured with Apple's SwiftUI.
  const sizes=expected=>page.waitForFunction(expected=>Object.entries(expected).every(([id,size])=>{
    const box=document.querySelector('#screen [aria-label="'+id+'"] [data-effect=fit] > *')
    return Math.abs(box.offsetWidth-size)<=1&&Math.abs(box.offsetHeight-size)<=1
  }),expected)
  await sizes({a1:125,a2:125,b1:73,b2:73,b3:73,c:78,d:60,free:320})
  await ui.getByRole('button',{name:'Taller'}).click()
  await sizes({a1:153,b1:153,b3:153,c:78})
})

test('Page backgrounds, scrolling and list rows reach the same edges as iOS',{timeout:60000},async t=>{
  const {page,ui,origin,ready}=await playground(t)
  await page.goto(origin)
  await ready()
  await page.fill('#source',String.raw`import SwiftUI
@main struct Demo:App{var body:some Scene{WindowGroup{Screen()}}}
struct Screen:View{
  @State private var query=""
  var body:some View{
    TabView{
      NavigationStack{
        List{
          Section{Color.red.frame(height:80).accessibilityElement().accessibilityLabel("card")
            .listRowInsets(EdgeInsets()).listRowBackground(Color.clear).listRowSeparator(.hidden)}
          Section("Rows"){HStack{Text("Leading");Text("row")};Button("Action"){}}
          ForEach(0..<12,id:\.self){Text("Item \($0)")}
        }.listStyle(.insetGrouped).navigationTitle("Grouped")
      }.tabItem{Label("One",systemImage:"star")}
      NavigationStack{
        ScrollView{VStack{ForEach(0..<30,id:\.self){Text("Line \($0)")}}.frame(maxWidth:.infinity)}
          .background(Color(red:0,green:0,blue:1).ignoresSafeArea())
          .navigationTitle("Blue").searchable(text:$query)
      }.tabItem{Label("Two",systemImage:"heart")}
      ScrollView{Text("Third")}
        .safeAreaInset(edge:.bottom){Text("Bar").frame(maxWidth:.infinity).background(Color.red)}
        .tabItem{Label("Three",systemImage:"star")}
    }
  }
}`)
  await page.click('#run')
  await ui.getByText('Leading',{exact:true}).waitFor()
  await ready()
  // Colors at logical points of the drawn screen.
  const colors=async points=>{
    const box=await page.locator('#screen').boundingBox()
    const width=await page.locator('#screen').evaluate(el=>el.offsetWidth)
    const image=(await page.screenshot({clip:box})).toString('base64')
    return page.evaluate(async({image,points,width})=>{
      const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(image),c=>c.charCodeAt(0))]))
      const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),context=canvas.getContext('2d')
      context.drawImage(bitmap,0,0)
      return points.map(([x,y])=>[...context.getImageData(x*bitmap.width/width,(y<0?canvas.height*width/bitmap.width+y:y)*bitmap.width/width,1,1).data].slice(0,3))
    },{image,points,width})
  }
  // Status bar, navigation bar and the strip beside the tab bar.
  const strips=[[60,56],[200,85],[12,-60]]
  for(const color of await colors(strips))assert.deepEqual(color,[242,242,247])
  const rows=await page.evaluate(()=>{
    const screen=document.querySelector('#screen').getBoundingClientRect()
    const section=[...document.querySelectorAll('#screen [data-view=section]')].filter(el=>el.offsetWidth)
    const scale=screen.width/document.querySelector('#screen').offsetWidth
    const left=el=>Math.round((el.getBoundingClientRect().left-screen.left)/scale)
    const card=document.querySelector('#screen [aria-label=card]').getBoundingClientRect()
    const text=name=>[...document.querySelectorAll('#screen [data-view=text]')].find(el=>el.textContent===name)
    return {inset:left(section[0]),card:[Math.round((card.left-screen.left)/scale),Math.round(card.width/scale-section[0].offsetWidth)],
      leading:left(text('Leading')),gap:(section[1].getBoundingClientRect().top-section[0].getBoundingClientRect().bottom)/scale,
      list:document.querySelector('#screen [data-view=list]').getBoundingClientRect().bottom-screen.bottom}
  })
  assert.equal(rows.inset,14)
  assert.deepEqual(rows.card,[14,0])
  assert.equal(rows.leading,30)
  assert.ok(rows.gap>50&&rows.gap<65,'gap '+rows.gap)
  assert.ok(Math.abs(rows.list)<1,'content scrolls under the tab bar')
  // The last row still stops above the tab bar.
  const clear=await page.evaluate(()=>{
    const list=document.querySelector('#screen [data-view=list]')
    list.scrollTop=list.scrollHeight
    const last=[...list.querySelectorAll('[data-view=text]')].at(-1).getBoundingClientRect()
    return document.querySelector('#screen [data-view=tabBar]').getBoundingClientRect().top-last.bottom
  })
  assert.ok(clear>=0,'last row '+clear)
  await ui.getByRole('tab',{name:'Two'}).click()
  await ui.getByText('Line 1',{exact:true}).waitFor()
  for(const color of await colors(strips))assert.deepEqual(color,[0,0,255])
  // A background must not cover the search field.
  const field=await page.locator('#screen [data-effect=search]').last().evaluate(el=>{
    const r=el.getBoundingClientRect(),s=document.querySelector('#screen').getBoundingClientRect()
    const scale=s.width/document.querySelector('#screen').offsetWidth
    return [(r.right-s.left)/scale-20,(r.top-s.top+r.height/2)/scale]
  })
  const [fill]=await colors([field])
  assert.notDeepEqual(fill,[0,0,255])
  // The background of a bottom bar reaches the screen edge behind the tab bar.
  await ui.getByRole('tab',{name:'Three'}).click()
  await ui.getByText('Third',{exact:true}).waitFor()
  const pill=await page.locator('#screen [data-view=tabBar]').evaluate(el=>{
    const r=el.getBoundingClientRect(),screen=document.querySelector('#screen'),s=screen.getBoundingClientRect(),scale=s.width/screen.offsetWidth
    return [(r.left-s.left+r.width/2)/scale,(r.top-s.top)/scale+2]
  })
  const [strip,bar]=await colors([[12,-60],pill])
  assert.ok(strip[0]>200&&strip[1]<100,'strip '+strip)
  assert.ok(Math.min(...bar)>200,'tab bar '+bar)
})
