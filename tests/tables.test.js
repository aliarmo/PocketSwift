import test from 'node:test'
import assert from 'node:assert/strict'
import {zipSync,strToU8} from 'fflate'
import {playground,dropProject} from './playground.js'

const swift=String.raw`import SwiftUI
import Foundation

enum Panel: Hashable {case sales, colors}
struct Item: Identifiable {let id:Int; let title:String; let amount:Int}
struct ContentView: View {
  @State var selection=Set<Int>()
  @State var order=[KeyPathComparator(\Item.amount)]
  @State var panel:Panel? = .sales
  let values=[Item(id:1,title:"Copper",amount:22),Item(id:2,title:"Lime",amount:5)]
  var body:some View {
    NavigationSplitView {
      List(selection:$panel) {
        NavigationLink(value:Panel.sales) { Label("Sales",systemImage:"chart.bar") }
        NavigationLink(value:Panel.colors) { Label("Colors",systemImage:"paintbrush") }
      }
    } detail: {
      if panel == .sales {
        VStack {
          Grid {
            GridRow {
              Text("A").gridCellAnchor(.leading)
              Gauge(value:0.25) {EmptyView()}.labelsHidden()
              Text("25%")
            }
            GridRow {
              Text("Extended").gridCellAnchor(.leading)
              Gauge(value:0.75) {EmptyView()}
              Text("75%")
            }
          }
          Text("Selected "+String(selection.count))
          Table(selection:$selection,sortOrder:$order) {
            TableColumn("Item",value:\.title)
            TableColumn("Amount",value:\.amount) {row in Text(String(row.amount))}.width(100)
          } rows: {
            Section { ForEach(values.sorted(using:order)) {item in TableRow(item)} }
          }
        }
      } else {
        Table(values) { TableColumn("Name",value:\.title) }
      }
    }
  }
}
`

test('Split view selection, grid measurements and table bindings survive sorting and device changes',async t=>{
  const {page,origin,ready,ui,see}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  const buffer=Buffer.from(zipSync({'App/ContentView.swift':strToU8(swift)}))
  await dropProject(page,{name:'Sales.zip',mimeType:'application/zip',buffer})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  const click=name=>ui.getByText(name,{exact:true}).click()
  await click('Sales')
  await see('Selected 0')
  const rows=ui.locator('[data-effect=tableRow]')
  async function checkOrder(first,second) {
    await rows.first().getByText(first,{exact:true}).waitFor()
    assert.equal(await rows.count(),2)
    await rows.last().getByText(second,{exact:true}).waitFor()
  }
  await checkOrder('Lime','Copper')
  const gauges=await ui.locator('[data-effect=matrix] progress').evaluateAll(nodes=>nodes.map(el=>{
    const {x,width}=el.getBoundingClientRect()
    return [el.value,x,width]
  }))
  assert.deepEqual(gauges.map(([value])=>value),[0.25,0.75])
  assert.ok(gauges[0][2]>10 && Math.abs(gauges[0][1]-gauges[1][1])<1)
  const toggle=id=>ui.getByRole('button',{name:'Select '+id,exact:true}).click()
  await toggle(1)
  await see('Selected 1')
  await click('Amount')
  await checkOrder('Copper','Lime')
  assert.equal(await rows.first().getAttribute('data-mode'),'selected')
  await toggle(2)
  await see('Selected 2')
  await click('Amount')
  await checkOrder('Lime','Copper')
  await toggle(1)
  await see('Selected 1')
  await click('Back')
  await click('Colors')
  await see('Name')
  await checkOrder('Copper','Lime')
  await page.selectOption('#device','iPad')
  await see('Sales')
  await see('Name')
  await click('Sales')
  await see('Selected 1')
  await checkOrder('Lime','Copper')
  await see('Colors')
})
