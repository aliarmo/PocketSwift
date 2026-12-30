import test from 'node:test'
import assert from 'node:assert/strict'
import {discoverLaunch} from '../web/launch-options.js'
import {launchProcess,launchValues} from '../web/launch-values.js'
import {parseResponseSet} from '../web/response-set.js'

test('Discover explicit Swift demo variables, flag literals and raw enum values',()=>{
  const source=String.raw`enum Screen:String, CaseIterable {
      case home
      case empty = "empty-account"
      case profile
      static func read(environment:[String:String])->Screen?{
        environment["MY_DEMO_SCREEN"].flatMap(Self.init(rawValue:))
      }
    }
    let test=CommandLine.arguments.contains("--opt-in")
    let value=ProcessInfo.processInfo.environment["PREVIEW_TITLE"]
    let ignored=ProcessInfo.processInfo.environment["MOCK_SECRET"]
    // ProcessInfo.processInfo.environment["COMMENT_DEMO_ONLY"]
    let str = #".onOpenURL { something }"#
    /* CommandLine.arguments.contains("ignored") */
  `
  const options=discoverLaunch([
    {name:'Launch.swift',source},
    {name:'Utility.swift',module:'SDK',source:'let x=environment["TEST_DEMO_VAR"]'},
    {name:'Script.txt',source:'func onOpenURL(){}'},
  ])
  assert.deepEqual(options,{keys:[['MY_DEMO_SCREEN',['home','empty-account','profile']],['PREVIEW_TITLE',[]]],args:['--opt-in'],link:false})
  assert.equal(discoverLaunch([{name:'App.swift',source:'view.onContinueUserActivity("activity"){_ in}'}]).link,true)
})

test('Browser launch options never inherit host values or replace worker runtime settings',()=>{
  assert.deepEqual(launchProcess(),{argv:['PocketSwift'],variables:[]})
  const launch={environment:{EXAMPLE_DEMO:'中文'},arguments:['--test'],url:'demo://profile/4'}
  assert.deepEqual(launchProcess(launch),{argv:['PocketSwift','--test'],variables:['EXAMPLE_DEMO=中文','POCKET_PREVIEW_URL=demo://profile/4']})
  for(const key of ['LANG','PATH','HOME','LD_DEMO','DYLD_DEMO','SWIFT_PREVIEW','APP_DEMO_API_KEY','PREVIEW_TOKEN','MOCK_PASSWORD'])
    assert.throws(()=>launchValues({environment:{[key]:'test'}}))
  for(const url of ['data://hello','file:///private','https://a:b@site.example','test://a\nb'])
    assert.throws(()=>launchValues({url}))
  assert.throws(()=>launchValues({arguments:['a b']}))
  const parse=(unmatched,responses={})=>parseResponseSet(JSON.stringify({version:1,unmatched,responses,previewLaunch:launch}))
  assert.throws(()=>parse('prompt'))
  assert.deepEqual(parse('offline').launch,launch)
  assert.throws(()=>parseResponseSet('{"version":1,"responses":{}}'))
})
