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
