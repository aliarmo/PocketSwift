import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {zipSync,unzipSync,strToU8} from 'fflate'
import {importProject,xcodeArchive} from '../web/files.js'
import {languages,readStrings} from '../web/locales.js'
import {validate} from '../web/project.js'
import {playground,dropProject} from './playground.js'

const dictionary=`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>%lld tasks</key>
  <dict>
    <key>NSStringLocalizedFormatKey</key><string>%#@n@</string>
    <key>n</key><dict>
      <key>NSStringFormatSpecTypeKey</key><string>NSStringPluralRuleType</string>
      <key>NSStringFormatValueTypeKey</key><string>lld</string>
      <key>zero</key><string>None left</string>
      <key>one</key><string>One task &amp; done</string>
      <key>other</key><string>%lld tasks</string>
    </dict>
  </dict>
</dict></plist>`
const code=String.raw`import SwiftUI
struct ContentView:View {
  @State var count=0
  var body:some View {
    VStack {
      Text("Title")
      Text("Title",tableName:"Boards")
      Text("\(count) tasks",tableName:"Boards")
      Button("Increment"){count += 1}
    }
  }
}`
const entries={
  'App/ContentView.swift':code,
  'App/en.lproj/Localizable.strings':'"Title" = "Work queue";',
  'App/en.lproj/Boards.strings':'"Title" = "Pinned board";',
  'App/en.lproj/Boards.stringsdict':dictionary,
  'App/fr.lproj/Boards.strings':'"Title" = "Tableau";',
  'App/fr.lproj/InfoPlist.strings':'"Title" = "Unsupported metadata";',
}
const archive=zipSync(Object.fromEntries(Object.entries(entries).map(([key,value])=>[key,strToU8(value)])))
const read=bytes=>importProject([new File([bytes],'Boards.zip')])

test('named tables and plural companions survive variant groups, reject entity declarations and stay isolated',async()=>{
  const files=await read(archive)
  assert.equal(files.length,5)
  const table=languages(files)
  assert.match(table.table('fr'),/Tableau/)
  assert.match(table.table('en'),/One task & done/)
  assert.doesNotMatch(table.table('fr'),/Unsupported metadata/)
  const zip=xcodeArchive(files,await readFile('web/project.pbxproj','utf8'))
  const output=unzipSync(zip)
  const project=new TextDecoder().decode(output['Pocket/Pocket.xcodeproj/project.pbxproj'])
  assert.equal(project.match(/isa = PBXVariantGroup/g).length,3)
  const ids=[...project.matchAll(/^\s*(\w{24}) = \{isa = /gm)].map(m=>m[1])
  assert.equal(ids.length,new Set(ids).size)
  assert.equal(new TextDecoder().decode(output['Pocket/en.lproj/Boards.stringsdict']),dictionary)
  const strings=list=>list.filter(f=>f.name.includes('.strings')).map(f=>[f.name,f.source]).sort()
  assert.deepEqual(strings(await read(zip)),strings(files))
  const catalog={name:'Boards.xcstrings',source:'{"sourceLanguage":"en","strings":{}}'}
  assert.throws(()=>validate([...files,catalog]),/either Boards.xcstrings/)
  for(const unsafe of ['&custom;','&#0;','<script/>','<!ENTITY evil SYSTEM "file:///tmp/a">']){
    assert.throws(()=>readStrings(dictionary.replace('None left',unsafe),'en.Boards.stringsdict'),/Invalid XML/)
  }
})

test('legacy string tables resolve singular, plural, and explicit zero values as state changes',async t=>{
  const {page,origin,see,ready,click}=await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await dropProject(page,{name:'Tasks.zip',mimeType:'application/zip',buffer:Buffer.from(archive)})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Press Run')
  await page.click('#run')
  await ready()
  await see('Work queue')
  await see('Pinned board')
  await see('None left')
  await click('Increment')
  await see('One task & done')
  await click('Increment')
  await see('2 tasks')
})
