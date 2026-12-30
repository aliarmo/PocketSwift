import test from 'node:test'
import assert from 'node:assert/strict'
import {playground} from './playground.js'

// A real on-disk SQLite file in the WASI volume. Exercise statements,
// constraints, rollbacks, cross-connection visibility and restart storage.
test('SQLite3 reads and updates a persistent browser database', {timeout:120000},async t=>{
  const {page,origin,ui,ready,click}=await playground(t)
  await page.goto(origin)
  await ready()
  await page.locator('#source').fill(String.raw`import Foundation
import SwiftUI
import SQLite3

@main struct Ledger: App {
  var body: some Scene {WindowGroup { Entries() }}
}
struct Entries: View {
  @State private var summary = ""
  @State private var location = ""
  var body: some View {
    VStack {
      Text(summary)
      Text(location)
      Button("Commit") { run(true) }
      Button("Reopen") { run(false) }
    }.onAppear {run(false)}
  }
  func run(_ add:Bool){
    guard let folder=NSSearchPathForDirectoriesInDomains(.documentDirectory,.userDomainMask,true).first else {summary="Documents missing";return}
    let path=folder+"/entries.sqlite"
    var connection:OpaquePointer?
    var statement:OpaquePointer?
    defer {sqlite3_finalize(statement);sqlite3_close(connection)}
    let code=sqlite3_open_v2(path,&connection,SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE,nil)
    func report(_ operation:String){
      summary=operation+" "+String(sqlite3_extended_errcode(connection))+" "+String(cString:sqlite3_errmsg(connection))
    }
    guard code==SQLITE_OK else{report("open");return}
    let schema="CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, label TEXT UNIQUE, n INTEGER NOT NULL)"
    guard sqlite3_exec(connection,schema,nil,nil,nil)==SQLITE_OK else{report("schema");return}
    if add {
      let sql="BEGIN; INSERT OR IGNORE INTO notes(label,n) VALUES ('茶',0); UPDATE notes SET n=n+7; COMMIT; BEGIN; DELETE FROM notes; ROLLBACK;"
      guard sqlite3_exec(connection,sql,nil,nil,nil)==SQLITE_OK else{report("change");return}
    }
    guard sqlite3_prepare_v2(connection,"SELECT COALESCE(SUM(n),0) FROM notes WHERE label = ?",-1,&statement,nil)==SQLITE_OK else {report("prepare");return}
    let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    guard sqlite3_bind_text(statement,1,"茶",-1,transient)==SQLITE_OK, sqlite3_step(statement)==SQLITE_ROW else{report("query");return}
    summary="Balance "+String(sqlite3_column_int64(statement,0))
    if let bytes=FileManager.default.contents(atPath:path) {
      location=String(decoding:bytes.prefix(15),as:UTF8.self)
    }
  }
}`)
  await page.click('#run')
  await ready()
  async function verify(n){
    await page.waitForFunction(n=>document.querySelector('#screen').textContent.includes('Balance '+n)||
      /(?:open|schema|change|prepare|query) \d|missing/.test(document.querySelector('#screen').textContent)||!document.querySelector('#error').hidden,n,{timeout:10000})
    assert.equal(await page.isVisible('#error'),false,await page.innerText('#error'))
    assert.match(await ui.innerText(),new RegExp('Balance '+n+'\\b'))
    assert.match(await ui.innerText(), /SQLite format 3/)
  }
  await verify(0)
  await click('Commit')
  await verify(7)
  await click('Reopen')
  await verify(7)
  await page.click('#restart')
  await ready()
  await verify(7)
  await click('Commit')
  await verify(14)
})
