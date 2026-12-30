import test from 'node:test'
import assert from 'node:assert/strict'
import {playground} from './playground.js'

const source=String.raw`import SwiftUI
import UIKit

@main struct EditorApp: App {
    @Environment(\.scenePhase) private var phase
    @State private var saved = 0
    var body: some Scene {
        WindowGroup { Editor(saved: saved) }
            .onChange(of: phase) { previous, current in
                if previous == .active && current == .background { saved += 1 }
            }
    }
}
struct Editor: View {
    @Environment(\.accessibilityReduceTransparency) var reduced
    @State private var changes = 0
    let saved: Int
    var body: some View {
        VStack {
            Text("Saves \(saved) · Edits \(changes)")
            Button("Edit") {
                changes += 1
                AccessibilityNotification.Announcement("Change stored").post()
            }
            Canvas { context, _ in
                var diffused = context
                if !reduced { diffused.addFilter(.blur(radius: 4)) }
                diffused.fill(Path(CGRect(x: 10, y: 10, width: 24, height: 24)), with: .color(.red))
                context.fill(Path(CGRect(x: 65, y: 10, width: 24, height: 24)), with: .color(.blue))
            }.frame(width: 100, height: 44)
        }
    }
}`

test('WindowGroup observes background changes, announces edits and isolates Canvas filters',async t=>{
  const {page,origin,ready,see,ui,click}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await page.locator('#openFiles').setInputFiles({name:'Editor.swift',mimeType:'text/plain',buffer:Buffer.from(source)})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await see('Saves 0 · Edits 0')
  const canvas=ui.locator('[data-view=canvas] > canvas')
  const alphas=await canvas.evaluate(el=>{
    const context=el.getContext('2d')
    return [7,22,62,66,80].map(x=>context.getImageData(x*el.width/100,el.height/2,1,1).data[3])
  })
  const [halo,core,clear,edge,opaque]=alphas
  assert(halo>5&&halo<130&&core>230,JSON.stringify(alphas))
  assert.deepEqual([clear,edge,opaque],[0,255,255])
  await click('Edit')
  await ui.getByRole('status').filter({hasText:'Change stored'}).waitFor()
  await see('Saves 0 · Edits 1')
  // Simulate a visibility transition without minimizing the user's browser.
  const background=hidden=>page.evaluate(hidden=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden})
    document.dispatchEvent(new Event('visibilitychange'))
  },hidden)
  await background(true)
  await see('Saves 1 · Edits 1')
  await background(true)
  await background(false)
  await click('Edit')
  await see('Saves 1 · Edits 2')
  await background(true)
  await see('Saves 2 · Edits 2')
})
