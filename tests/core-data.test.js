import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {zipSync,strToU8} from 'fflate'
import {playground,dropProject} from './playground.js'
import {importProject,xcodeArchive} from '../web/files.js'
import {readDataModel,legacyIdentityFiles} from '../web/data-model.js'
import {targetInfo,infoPlist} from '../web/info.js'
import {adaptManaged,managedSchema,managedTypes} from '../managed.js'

test('Managed object lookup includes descendants across files in any order',()=>{
  const types=managedTypes([
    {masked:'public final class Photo: Media {}\nclass Other: NSObject {}'},
    {masked:'class Record: CoreData.NSManagedObject {}'},
    {masked:'class Foreign: Record {}',module:'Foreign'},
    {masked:'class Media: Record {}'},
  ])
  assert.deepEqual(types,['Record','Media','Photo'])
  assert.match(adaptManaged('public class Photo: Media {}',types),/^ +class Photo/)
  assert.match(adaptManaged('public class Other: NSObject {}',types),/^public class Other/)
})

const store=`<?xml version="1.0" encoding="UTF-8"?>
<model type="com.apple.IDECoreDataModeler.DataModel" documentVersion="1.0" sourceLanguage="Swift">
  <entity name="Board" representedClassName="Board" codeGenerationType="class">
    <attribute name="title" attributeType="String" optional="YES"/>
    <relationship name="entries" toMany="YES" optional="YES" deletionRule="Cascade" destinationEntity="CardEntry" inverseName="board" inverseEntity="CardEntry"/>
  </entity>
  <entity name="CardEntry" representedClassName="CardEntry" codeGenerationType="class">
    <attribute name="title" attributeType="String" optional="YES"/>
    <attribute name="group" attributeType="String" optional="YES"/>
    <attribute name="due" attributeType="Date" optional="YES"/>
    <attribute name="order" attributeType="Integer 16" defaultValueString="3" usesScalarValueType="YES"/>
    <attribute name="amount" attributeType="Decimal" optional="YES"/>
    <relationship name="board" maxCount="1" optional="YES" deletionRule="Nullify" destinationEntity="Board" inverseName="entries" inverseEntity="Board"/>
  </entity>
</model>`
const name='Boards.xcdatamodel'
const model={name,source:store}
const base='Project/Boards.xcdatamodeld/'
const versions={
  [base+'.xccurrentversion']:strToU8('<plist><dict><key>_XCCurrentVersionName</key><string>Boards 2.xcdatamodel</string></dict></plist>'),
  [base+'Boards.xcdatamodel/contents']:strToU8('Old version'),
  [base+'Boards 2.xcdatamodel/contents']:strToU8(store),
}
const old='import Foundation\nextension Board: Identifiable { /* Xcode 11 */ }'
const project=(code)=>zipSync({...versions,'Project/Old.swift':strToU8(old),'Project/App.swift':strToU8(code)})
const file=bytes=>new File([bytes],'Board.zip',{type:'application/zip'})

test('only current model data is imported, SDK conformance is deduplicated, original files survive export',async()=>{
  const files=await importProject([file(project('import SwiftUI\n@main struct BoardApp:App {}'))])
  assert.deepEqual(files.filter(f=>f.name===name),[model])
  assert.deepEqual([...legacyIdentityFiles(files)],['Old.swift'])
  assert.equal(legacyIdentityFiles([model,{name:'Mix.swift',source:old+'\nlet other=4'}]).size,0)
  const info=targetInfo('BoardApp',{INFOPLIST_KEY_CFBundleDisplayName:'Boards & Lists',MARKETING_VERSION:'2.1',CURRENT_PROJECT_VERSION:'9'})
  files[0].info=info
  const template=await readFile('web/project.pbxproj','utf8')
  const exported=xcodeArchive(files,template)
  const reloaded=await importProject([file(exported)])
  assert.deepEqual(reloaded[0].info,info)
  assert.deepEqual(reloaded.find(f=>f.name===name),model)
  assert.equal(reloaded.find(f=>f.name==='Old.swift').source,old)
  assert.match(infoPlist('<key>CFBundleDisplayName</key><string>App</string>',files),/Boards &amp; Lists/)
  assert.equal(targetInfo('App',{CURRENT_PROJECT_VERSION:'$(BUILD_NUMBER)'}),undefined)
  assert.throws(()=>xcodeArchive([{...files[0],info:{BuildScript:'unsupported'}}],template),/literal app names/)
})

test('managed entities use checked typed declarations, bounded XML and literal defaults only',()=>{
  const schema=readDataModel(model)
  const classes=[]
  const generated=managedSchema([schema],classes)
  assert.deepEqual(classes,['Board','CardEntry'])
  assert.match(generated,/\.cascadeDeleteRule/)
  assert.match(generated,/\bInt16\(3\)/)
  for(const source of [
    '<!DOCTYPE plist>'+store,
    store.replace('CardEntry" represented','CardEntry(1)" represented'),
    store.replace('name="order"','name="foo/bar"'),
    store.replace('name="order"','name="order" name="another"'),
    store.replace('name="order"','name="title"'),
    store.replace('</model>','</entity>'),
    store.replace('destinationEntity="Board"','destinationEntity="Unknown"'),
    store.replace('name="Board"','name="&unresolved;"'),
  ])assert.throws(()=>readDataModel({name,source}))
  assert.throws(()=>managedSchema([readDataModel({name,source:store.replace('defaultValueString="3"','defaultValueString="x()"')})],[]))
  const raw='// @NSManaged var title: String?\nlet label="@NSManaged var id: UUID?"\n@NSManaged var count: Int16'
  const adapted=adaptManaged(raw)
  assert.equal(adapted.split('\n').length,3)
  assert.equal(adapted.slice(0,raw.lastIndexOf('@NSManaged')),raw.slice(0,raw.lastIndexOf('@NSManaged')))
  assert.match(adapted,/pocketWrite\("count"/)
  const sorting=String.raw`let a=SortDescriptor(\CardEntry.title), b=SortDescriptor(\Other.title)`
  assert.equal(adaptManaged(sorting,['CardEntry']),sorting.replace('SortDescriptor','PocketManagedSort'))
})

test('Core Data fetches, predicates, rollback and both relationship directions survive in browser',async t=>{
  const {page,origin,ui,see,click,ready}=await playground(t)
  const input=`import SwiftUI
import CoreData
@main struct Tracker:App {
  let store:NSPersistentContainer={
    precondition(Bundle.main.url(forResource:"Unknown",withExtension:"momd")==nil)
    let url=Bundle.main.url(forResource:"Boards",withExtension:"momd")!
    let model=NSManagedObjectModel(contentsOf:url)!
    precondition(model.entitiesByName["Board"] != nil)
    return NSPersistentContainer(name:"Boards",managedObjectModel:model)
  }()
  init(){store.loadPersistentStores { _,error in precondition(error == nil) }}
  var body:some Scene { WindowGroup { ContentView().environment(\\.managedObjectContext,store.viewContext) } }
}
extension CardEntry {
  override public func willSave(){
    super.willSave()
    if changedValues()["title"] != nil && changedValues()["group"] == nil {
      group=title?.uppercased()
    }
  }
}
struct ContentView:View {
  @Environment(\\.managedObjectContext) var context
  @Environment(\\.undoManager) var history
  @FetchRequest(sortDescriptors:[SortDescriptor(\\CardEntry.order),SortDescriptor(\\CardEntry.title)]) var cards:FetchedResults<CardEntry>
  @FetchRequest(sortDescriptors:[]) var boards:FetchedResults<Board>
  var body:some View {
    VStack {
      Text("Entries \\(cards.count), boards \\(boards.count)")
      Text("First " + (cards.first?.title ?? "-"))
      Text("Group " + (cards.first?.group ?? "-"))
      Text("Fields \\(cards.first?.changedValues().count ?? 0)")
      Text("Inverse \\(boards.first?.entries?.count ?? 0)")
      Text("Selected \\(matching())")
      Text(sectionSummary())
      Button("Seed"){
        context.undoManager=history
        let board=Board(context:context)
        board.title="Tasks"
        for text in ["Rose","Pear"] {
          let item=CardEntry(context:context)
          item.title=text
          item.board=board
          if text=="Pear"{item.order=1;item.due=Date(timeIntervalSince1970:1000)}
        }
        try! context.save()
      }
      Button("Filter"){
        boards.nsPredicate=NSPredicate(format:"ANY entries.title CONTAINS[c] %@", "ea")
        cards.nsPredicate=NSCompoundPredicate(andPredicateWithSubpredicates:[
          NSPredicate(format:"board.title == %@", "Tasks"),
          NSCompoundPredicate(notPredicateWithSubpredicate:NSPredicate(format:"title == %@", "Pear"))
        ])
      }
      Button("Clear filters"){cards.nsPredicate=nil; boards.nsPredicate=nil}
      Button("Rename"){cards.first?.title="Plum"}
      Button("Undo"){context.rollback()}
      Button("Undo save"){history?.undo()}
      Button("Redo save"){history?.redo()}
      Button("Remove card"){
        context.delete(cards[0])
        try! context.save()
      }
      Button("Remove board"){
        context.delete(boards[0])
        try! context.save()
      }
    }
  }
  func sectionSummary()->String {
    let request=CardEntry.fetchRequest()
    request.sortDescriptors=[NSSortDescriptor(key:"group",ascending:true)]
    let groups=NSFetchedResultsController(fetchRequest:request,managedObjectContext:context,
       sectionNameKeyPath:#keyPath(CardEntry.group),cacheName:nil)
    try! groups.performFetch()
    let titles=groups.sections?.map{$0.name}.joined(separator:",") ?? ""
    request.predicate=NSPredicate(format:"due < %@",Date(timeIntervalSince1970:2000) as NSDate)
    let past=try! context.count(for:request)
    request.predicate=NSPredicate(format:"due == nil")
    let drafts=try! context.count(for:request)
    return "Groups \\(titles), past \\(past), drafts \\(drafts)"
  }
  func matching()->Int{
    let request=CardEntry.fetchRequest()
    request.predicate=NSPredicate(format:"board.title == %@ AND (order >= %d OR title BEGINSWITH[c] %@)", "Tasks", 3,"pl")
    return try! context.count(for:request)
  }
}`
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Cards.zip',mimeType:'application/zip',buffer:Buffer.from(project(input))})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await see('Entries 0, boards 0')
  await click('Seed')
  await see('Entries 2, boards 1')
  await see('First Pear')
  assert.equal(await ui.getByText(/^Groups /).innerText(),'Groups PEAR,ROSE, past 1, drafts 1')
  await see('Group PEAR')
  await see('Fields 0')
  await see('Inverse 2')
  await see('Selected 1')
  await click('Filter')
  await see('Entries 1, boards 1')
  await see('First Rose')
  await click('Clear filters')
  await see('Entries 2, boards 1')
  await see('First Pear')
  await click('Rename')
  await see('Fields 1')
  await see('Group PEAR')
  await see('Selected 2')
  await click('Undo')
  await see('First Pear')
  await click('Remove card')
  await see('Inverse 1')
  await click('Undo save')
  await see('Inverse 2')
  await see('Group PEAR')
  await click('Redo save')
  await see('Inverse 1')
  await see('Group ROSE')
  await page.click('#restart')
  await ready()
  await see('First Rose')
  assert.equal(await ui.getByText(/^Groups /).innerText(),'Groups ROSE, past 0, drafts 1')
  await see('Selected 1')
  await see('Entries 1, boards 1')
  await click('Remove board')
  await see('Entries 0, boards 0')
  await page.click('#restart')
  await ready()
  await see('Entries 0, boards 0')
  assert.equal(await ui.getByText('First Rose').count(),0)
})

test('background contexts isolate drafts, merge snapshots by property and deliver scoped notifications',async t=>{
  const {page,origin,see,click,ready}=await playground(t)
  const input=String.raw`import SwiftUI
import CoreData
@main struct MergeApp:App {
  let store=NSPersistentContainer(name:"Boards")
  init(){
    store.loadPersistentStores { _,error in precondition(error == nil) }
    store.viewContext.automaticallyMergesChangesFromParent=true
    store.viewContext.mergePolicy=NSMergeByPropertyObjectTrumpMergePolicy
  }
  var body:some Scene { WindowGroup { ContentView(store:store) } }
}
struct ContentView:View {
  let store:NSPersistentContainer
  @State var result="No edits"
  var main:NSManagedObjectContext{store.viewContext}
  func rows(_ c:NSManagedObjectContext)->[CardEntry]{
    let q=CardEntry.fetchRequest()
    q.sortDescriptors=[NSSortDescriptor(key:"order",ascending:true)]
    return try! c.fetch(q)
  }
  var body:some View {
    VStack{
      Text(result)
      Text("Amounts " + rows(main).compactMap{$0.amount?.stringValue}.joined(separator:", "))
      Text(rows(main).map{ "\($0.order) \($0.title ?? "-") \($0.group ?? "-")" }.joined(separator:" / "))
      Button("Merge edits"){
        let draft=CardEntry(context:main)
        draft.title="Base"
        draft.amount=NSDecimalNumber(string:"24")
        try! main.save()
        draft.title="Local"
        let bg=store.newBackgroundContext()
        let other=rows(bg)[0]
        guard other !== draft,other.title=="Base",other.objectID==draft.objectID else { result="Draft leaked";return }
        var events=0
        let token=NotificationCenter.default.addObserver(forName:.NSManagedObjectContextDidSave,object:bg,queue:.main){_ in events+=1}
        other.title="Server"
        other.group="Work"
        let second=CardEntry(context:bg)
        second.title="Added"
        second.amount=NSDecimalNumber(string:"1234567890123456.78")
        second.order=4
        try! bg.save()
        try! main.save()
        NotificationCenter.default.removeObserver(token)
        second.group="Home"
        try! bg.save()
        result="Events \(events), same instance \(draft === rows(main)[0])"
      }
      Button("Resolve conflicts"){
        let bg=store.newBackgroundContext()
        let mainItem=rows(main)[0],other=rows(bg)[0]
        mainItem.title="Pending"
        mainItem.order=2
        main.mergePolicy=NSMergeByPropertyStoreTrumpMergePolicy
        other.title="Shared"
        try! bg.save()
        try! main.save()
        let stale=store.newBackgroundContext()
        rows(stale)[0].group="Stale"
        mainItem.group="Done"
        try! main.save()
        do { try stale.save();result="Conflict missed" }
        catch {
          stale.rollback()
          result="Recovered \(rows(stale)[0].group ?? "-")"
        }
      }
      Button("Write later"){
        store.performBackgroundTask{context in
          let item=CardEntry(context:context)
          item.title="Async"
          item.amount=NSDecimalNumber(string:"1")
          item.order=5
          try! context.save()
          result="Background complete"
        }
      }
    }
  }
}`
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Merge.zip',mimeType:'application/zip',buffer:Buffer.from(project(input))})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await click('Merge edits')
  await see('Events 1, same instance true')
  await see('3 Local Work / 4 Added Home')
  await see('Amounts 24, 1234567890123456.78')
  await click('Resolve conflicts')
  await see('Recovered Done')
  await see('2 Shared Done / 4 Added Home')
  await click('Write later')
  await see('Background complete')
  const saved='2 Shared Done / 4 Added Home / 5 Async -'
  await see(saved)
  await page.click('#restart')
  await ready()
  await see(saved)
  await see('Amounts 24, 1234567890123456.78, 1')
})
