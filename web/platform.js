import {swiftCode} from './lex.js'
// The import checker and temporary Swift build must agree on which modules
// are supplied locally. Names here describe available subsets, not SDK parity.
export const bridgeModules = new Set([
  'SwiftUI','UIKit','SceneKit','Metal','MetalKit','PhotosUI','CoreLocation','CoreGraphics','MapKit','HealthKit','TipKit',
  'SwiftData','CoreData','Charts','UniformTypeIdentifiers','CoreTransferable','PDFKit','UserNotifications','WidgetKit','AppIntents',
  'WebKit','SafariServices','Security','StoreKit','AVFoundation','AVKit','CoreMedia','Combine','Dispatch','FoundationNetworking','Foundation','OSLog','os',
  'WeatherKit','AuthenticationServices','CoreHaptics','WatchConnectivity','GameplayKit','Darwin','Glibc','CloudKit','MediaPlayer',
  'Vision','VisionKit','LocalAuthentication','PassKit','Photos','MobileCoreServices','Network','CoreFoundation',
  'SwiftUICore','CryptoKit','AudioToolbox','ActivityKit','BackgroundTasks','QuartzCore','CoreMotion','ImageIO','Compression',
])
// Only bridge a local renderer when its defining Swift types are present.
// An app importing an absent package must still get a missing-package error.
// Swift Charts, which happens to use the same import name, is independent.
export function localRenderers(files){
  const renderers=new Set()
  const defines=(module,name)=>files.some(f=>f.module===module&&f.name===name+'.swift'&&
    new RegExp('^\\s*(?:(?:public|open|final)\\s+)*(?:class|struct)\\s+'+name+'\\b','m').test(swiftCode(f.source)))
  if(defines('Charts','PieChartView')&&defines('Charts','PieChartDataSet')&&defines('Charts','PieChartDataEntry'))renderers.add('Charts')
  if(defines('Lottie','AnimationView')&&defines('Lottie','Animation'))renderers.add('Lottie')
  if(defines('Reachability','Reachability')&&files.some(f=>f.module==='Reachability'&&f.name==='Reachability.swift'&&
    /^\s*import\s+SystemConfiguration\b/m.test(swiftCode(f.source))))renderers.add('Reachability')
  if(defines('Kingfisher','KingfisherManager')&&defines('Kingfisher','ImageCache')&&defines('Kingfisher','ImageDownloader')){
    // Kingfisher 5 split SwiftUI into a separate product with the same
    // Sources root. Later releases include KFImage in the main target.
    const separate=defines('KingfisherSwiftUI','KFImage')
    if(separate||defines('Kingfisher','KFImage')){
      renderers.add('Kingfisher')
      if(separate)renderers.add('KingfisherSwiftUI')
    }
  }
  return renderers
}
export const swiftModules = new Set([
  'Swift','FoundationEssentials','FoundationInternationalization','FoundationXML','Observation','SQLite3','CSQLite',
  'RegexBuilder','Synchronization','SwiftOnoneSupport','Testing','WASILibc','XCTest','_Concurrency',
  '_Differentiation','_FoundationICU','Distributed','Cxx','Builtin','_StringProcessing',
])
export const importPattern = new RegExp(
  '^[ \\t]*(?:(?:@preconcurrency|@_exported|@_implementationOnly|@testable|public|internal|private|package|fileprivate)[ \\t]+)*import[ \\t]+(?:'
    + ['os\\.log',...bridgeModules].join('|') + ')\\b(?:[ \\t]*;)?','gm')
export function localImportPattern(renderers){
  return renderers.size?new RegExp(importPattern.source.replace('SwiftUI|',[...renderers,'SwiftUI'].join('|')+'|'),'gm'):importPattern
}

// Evaluate only a small grammar of literal compilation conditions. An
// unfamiliar expression stays intact for swiftc. Never execute project text.
function evaluate(input, locals, debug) {
  const expression=input.trim()
  if(!expression || expression.length>2048)return
  const token=/\s*(&&|\|\||[!()]|(?:os|targetEnvironment|canImport)\s*\(\s*[a-zA-Z_]\w*\s*\)|[a-zA-Z_]\w*)/y
  const tokens=[]
  while(token.lastIndex<expression.length){
    const m=token.exec(expression)
    if(!m||tokens.length>128)return
    tokens.push(m[1].replace(/\s+/g,''))
  }
  let i=0
  function unary(){
    const part=tokens[i++]
    if(part==='('){
      const inner=or()
      if(tokens[i++]===')')return inner
    }
    if(part==='!'){
      const value=unary()
      return value===undefined?undefined:!value
    }
    if(part==='DEBUG')return debug
    if(['true','POCKET_PREVIEW','os(iOS)','targetEnvironment(simulator)'].includes(part))return true
    if(part==='false'||/^(?:os|targetEnvironment)\(/.test(part))return false
    if(part?.startsWith('canImport(')){
      const name=part.slice(10,-1)
      if(swiftModules.has(name)||bridgeModules.has(name)||locals.has(name))return true
      return name.startsWith('_')?undefined:false
    }
  }
  function and(){
    let value=unary()
    while(tokens[i]==='&&'){
      i++
      const rhs=unary()
      value=value===undefined||rhs===undefined?undefined:value&&rhs
    }
    return value
  }
  function or(){
    let value=and()
    while(tokens[i]==='||'){
      i++
      const rhs=and()
      value=value===undefined||rhs===undefined?undefined:value||rhs
    }
    return value
  }
  const result=or()
  if(i===tokens.length)return result
}

// code is the comment/string-masked spelling of source. Keep every offset
// and line so that source locations, macro ranges and the original ZIP agree.
export function platformSource(source, code, locals=new Set(), debug=true) {
  if(!code.includes('#if'))return source
  const ranges=[],stack=[]
  const directive=/^[ \t]*#(if|elseif|else|endif)\b([^\r\n]*)/gm
  for(const match of code.matchAll(directive)){
    const [,kind,condition]=match
    const entry={kind,start:match.index,end:match.index+match[0].length}
    if(kind==='if'){
      stack.push([])
      if(stack.length>128)return source
    }
    if(!stack.length)return source
    const branches=stack.at(-1)
    if(kind!=='endif'){
      if(branches.at(-1)?.kind==='else')return source
      entry.active=kind==='else'?true:evaluate(condition,locals,debug)
      branches.push(entry)
      continue
    }
    stack.pop()
    if(branches.some(b=>b.active===undefined))continue
    const selected=branches.find(b=>b.active)
    if(selected) {
      const next=branches[branches.indexOf(selected)+1]??entry
      ranges.push([branches[0].start,selected.end],[next.start,entry.end])
    } else ranges.push([branches[0].start,entry.end])
  }
  if(stack.length||!ranges.length)return source
  ranges.sort((a,b)=>a[0]-b[0])
  const chunks=[]
  let position=0
  for (const [start,end] of ranges){
    if(end<=position)continue
    const next=Math.max(start,position)
    chunks.push(source.slice(position,next),source.slice(next,end).replace(/[^\r\n]/g,' '))
    position=end
  }
  return chunks.join('')+source.slice(position)
}
