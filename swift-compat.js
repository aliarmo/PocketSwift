import {swiftCode} from './web/swift.js'
import {declaredColorProperties} from './web/project.js'

export const dataRead=/\bData\s*(?:\.\s*init\s*)?\(\s*contentsOf\s*:/
export function adaptURLReads(source){
  if(!source.includes('contentsOf'))return source
  const code=swiftCode(source)
  if(/\b(?:class|struct|enum|typealias)\s+Data\b/.test(code))return source
  let result='',offset=0
  for(const m of code.matchAll(new RegExp(dataRead.source,'g'))){
    if(/\.\s*$/.test(code.slice(offset,m.index))&&!/\bFoundation\s*\.\s*$/.test(code.slice(offset,m.index)))continue
    const at=m.index+m[0].lastIndexOf('contentsOf')
    result+=source.slice(offset,at)+'pocketContentsOf'
    offset=at+'contentsOf'.length
  }
  return result+source.slice(offset)
}

// The bridge injects SwiftUI even into non-view files. Preserve StoreKit's
// unqualified transaction type without making client declarations private.
export function storeTransactions(source,imports){
  if(!source.includes('Transaction'))return source
  const code=swiftCode(source)
  imports??=code
  if(!/\bimport\s+StoreKit\b/.test(imports)||/\bimport\s+SwiftUI\b/.test(imports)||
    /\b(?:actor|class|enum|struct|protocol|typealias|let|var|func)\s+Transaction\b/.test(code))return source
  let result='',offset=0
  for(const m of code.matchAll(/\bTransaction\b/g)){
    if(code.slice(offset,m.index).trimEnd().endsWith('.'))continue
    result+=source.slice(offset,m.index)+'StoreKit.'
    offset=m.index
  }
  return result+source.slice(offset)
}

// The preview's SwiftUI declarations are internal to a testable module.
// Swift rejects public extensions of an internal protocol. Keep those
// extensions available to other compiled targets through testable imports,
// without editing any original source in the project or its Xcode export.
export function adaptModuleAccess(source,library,dependencies){
  if(!library&&!dependencies.size&&!source.includes('extension')&&!source.includes('bundle')&&!source.includes('environmentObject')&&!source.includes('UIApplicationDelegateAdaptor'))return source
  const code=swiftCode(source)
  const edits=[]
  // NSObject has no required init in portable Swift. Construct the concrete
  // delegate at the declaration, where its initializer is statically known.
  for(const m of code.matchAll(/@(?:SwiftUI\.)?UIApplicationDelegateAdaptor\b(?:[ \t]*\([ \t]*([A-Za-z_]\w*(?:\.\w+)*)\.self[ \t]*\)|(?=\s+(?:(?:private|fileprivate|internal|public)\s+)?var\s+\w+\s*:\s*([A-Za-z_]\w*(?:\.\w+)*)))/g)){
    if(m[0]===source.slice(m.index,m.index+m[0].length))
      edits.push([m.index,m.index+m[0].length,'@UIApplicationDelegateAdaptor(make: { '+(m[1]||m[2])+'() })'])
  }
  // An inline constructor inside a parent body must survive child-only
  // layout and gesture transactions. Leave variable references, arguments,
  // factory methods and explicit parent replacements alone.
  for(const m of code.matchAll(/\.environmentObject\s*\(\s*[A-Z]\w*\s*\(\s*\)\s*\)/g)){
    if(m[0]===source.slice(m.index,m.index+m[0].length))
      edits.push([m.index,m.index+'.environmentObject'.length,'._pocketOwnedEnvironment'])
  }
  // A testable import exposes a dependency's internal Bundle overloads.
  // Qualify shorthand resource arguments with the file's own bundle type.
  for(const m of code.matchAll(/\b(?:bundle|in)\s*:\s*(?=\.\s*module\b)|\bbundle\s*:\s*(?=\.\s*main\b)/g)){
    const p=m.index+m[0].length
    edits.push([p,p,'Bundle'])
  }
  // UIColor is a lightweight RGBA value in this preview. A delegating
  // initializer still works, but Swift only permits 'convenience' on classes.
  for(const ext of code.matchAll(/\bextension\s+(?:UIKit\.)?UIColor\s*\{/g)){
    const begin=ext.index+ext[0].length
    let depth=1
    for(let i=begin;i<code.length&&depth;i++){
      if(code[i]==='{')depth++
      else if(code[i]==='}')depth--
      else if(depth===1 && code.startsWith('convenience',i) && /\s/.test(code[i-1]) && /^convenience\s+init\b/.test(code.slice(i,i+80)))
        edits.push([i,i+11,'           '])
    }
  }
  if(library){
    // A SwiftUI package is consumed with @testable import. Lower the whole
    // declaration consistently: a public protocol and a single internal
    // witness would otherwise disagree. Do not scan into the next field or
    // touch names such as OSLogPrivacy.public, literals or comments.
    for(const m of code.matchAll(/(?<![.\x60\w])(?:public|open|package)(?=\s+(?:(?:final|static|nonisolated|override|class|convenience|indirect|required|mutating|nonmutating|lazy|weak|private\s*\(\s*set\s*\))\s+)*(?:extension|class|enum|actor|struct|protocol|init|func|let|var|typealias|subscript|macro|operator)\b)/g))
      edits.push([m.index,m.index+m[0].length,' '.repeat(m[0].length)])
    for(const m of code.matchAll(/@(?:inlinable|frozen)\b/g))
      edits.push([m.index,m.index+m[0].length,' '.repeat(m[0].length)])
  }else if(source.includes('extension')){
    // Module-facing declarations may also have the preview's internal
    // Font, Color or Binding types in their signatures. Keep initializers,
    // defaults and private setters, adjusting only the access token.
    for(const m of code.matchAll(/\bpublic\s+(extension\b[^{;]{0,2048})/g)){
      if(/\b(?:View|Shape|Color|Text|Image|Font|Binding|ElementStyle|ViewModifier|ViewBuilder|EnvironmentValues|ShapeStyle|Animation|Button|Alignment|VerticalAlignment|HorizontalAlignment|CGFloat|CGPoint|CGRect|CGSize|ObservableObjectPublisher|AnyPublisher)\b/.test(m[1]))
        edits.push([m.index,m.index+6,'      '])
    }
  }
  // These factories return the public-facing Text/PocketElement value.
  for(const m of code.matchAll(/\bextension\s+(?:SwiftUI\.)?(Button|Label|TextField|VStack|HStack|ZStack|Toggle|Slider|Form|List)\s*(?=\{)/g)){
    edits.push([m.index,m.index+m[0].length,'extension SwiftUI.PocketElement '])
  }
  if(dependencies.size)for(const m of code.matchAll(/^[ \t]*import[ \t]+([A-Za-z_]\w*)\b/gm)){
    if(dependencies.has(m[1]))edits.push([m.index,m.index,'@testable '])
  }
  if(!edits.length)return source
  let result='',prior=0
  for(const [start,end,replacement] of edits.sort((a,b)=>a[0]-b[0])){
    result+=source.slice(prior,start)+replacement
    prior=end
  }
  return result+source.slice(prior)
}

// An untyped integer shift in a floating-point conversion is evaluated as
// Int on iOS, before the conversion. On wasm32 e.g. Double(1 << 53) would
// become 0. Widen only a literal operand in that exact numeric context.
export function adaptIntegerWidth(source,hasUI=true){
  if(!source.includes('<<') && (!hasUI || !source.includes('&*')))return source
  const code=swiftCode(source)
  const shifts=/\b(?:Double|Float|CGFloat|TimeInterval)\s*\(\s*([0-9][0-9_]*)\s*<<\s*([0-9][0-9_]*)\s*\)/gd
  const edits=[]
  for(const match of code.matchAll(shifts)){
    const amount=Number(match[2].replaceAll('_',''))
    if(amount<1 || amount>63)continue
    edits.push([...match.indices[1],'Swift.Int64'])
  }
  // Procedural layouts often map indices to fractional positions with
  // (i &* a) % b. Do the product at iOS word width before taking the
  // remainder. The overloads preserve explicit types such as UInt32.
  if(hasUI && code.includes('&*')){
    const products=/\b(?:Double|Float|CGFloat|TimeInterval)\s*\(\s*\(\s*([A-Za-z_]\w*)\s*&\*\s*(?:0[xX][\da-fA-F_]+|[\d_]+)\s*\)\s*%\s*[\d_]+\s*\)/gd
    for(const match of code.matchAll(products))edits.push([...match.indices[1],'SwiftUI.pocketLayoutWord'])
  }
  let result='',last=0
  for(const [start,end,type] of edits.sort((a,b)=>a[0]-b[0])){
    result+=source.slice(last,start)+type+'('+source.slice(start,end)+')'
    last=end
  }
  return result+source.slice(last)
}

// A typed Swift method reference carries the same receiver and sender as
// a single-argument target/action, with no Objective-C runtime in WASI.
export function adaptActions(source) {
  if(!source.includes('@objc') && !source.includes('#selector') && !source.includes('.documentBrowser?')) return source
  const code=swiftCode(source)
  // WASI uses a Swift delegate protocol. Drop the optional Objective-C
  // dispatch marker only in executable code and leave offsets untouched.
  if(code.includes('UIDocumentBrowserViewControllerDelegate')){
    for(const call of code.matchAll(/\.documentBrowser\?(?=\(\s*\w+,\s*didPickDocumentsAt\s*:)/g)){
      const i=call.index+call[0].length-1
      source=source.slice(0,i)+' '+source.slice(i+1)
    }
  }
  const singleArgument=new Map()
  for(const match of code.matchAll(/\bfunc\s+(\w+)\s*\(\s*(\w+)(?:\s+\w+)?\s*:\s*(?:Foundation\.)?(?:Notification|NSNotification|Timer|Any|AnyObject)\??\s*\)/g)){
    singleArgument.set(match[1],match[2])
  }
  const edits=/@objc\b(?!\()|#selector\(\s*(\w+\.\w+\(\w+:\)|UIView\.endEditing)\s*\)|#selector\(\s*(\w+)\((\w+):\)\s*\)|#selector\(\s*UIResponder\.(resignFirstResponder)\s*\)|#selector\(\s*(\w+)(?:\(\))?\s*\)|#selector\(\s*([A-Z]\w*\.\w+)(?:\(\))?\s*\)|#selector\(\s*(UIDocumentBrowserViewControllerDelegate)\s*\.\s*documentBrowser\(\s*_:\s*didPickDocumentsAt:\s*\)\s*\)/g
  let last=0,result=''
  for(const m of code.matchAll(edits)){
    result+=source.slice(last,m.index)
    let replacement=m[1]??m[6]??(m[7]?'.pick':m[4]?'.'+m[4]:'')
    if(m[2]||m[5]){
      const method=m[2]??m[5],label=m[3]??singleArgument.get(method)
      const argument=label?(label==='_'?'':label+':')+'$0':''
      replacement='{ [weak self] in self?.'+method+'('+argument+') }'
    }
    result+=replacement+m[0].slice(replacement.length).replace(/[^\n\r]/g,' ')
    last=m.index+m[0].length
  }
  return result+source.slice(last)
}

// Restrict source-level ABI adaptations to the temporary WASI target. Work
// on masked syntax and preserve line counts for diagnostics. Native builds,
// downloads, the editor and the original file objects do not use this pass.
export function adaptFoundation(source){
  if(!/Dimension|JSONSerialization|atomic|NSPredicate|flock|appropriateFor|NumberFormatter|format\s*:|\.urls\b/.test(source))return source
  const code=swiftCode(source)
  const edits=[]
  for(const match of code.matchAll(/\bString\s*(?:\.\s*init\s*)?\(\s*format(?=\s*:)/g)){
    const end=match.index+match[0].length
    edits.push([end-6,end,'pocketFormat'])
  }
  // Construct the WASI-safe subclass even when the caller spells out
  // Foundation. Keep qualified type annotations and extensions intact.
  if(!/\b(?:class|struct|enum|typealias)\s+NumberFormatter\b/.test(code)){
    for(const m of code.matchAll(/\bFoundation\s*\.\s*(?=NumberFormatter\b\s*(?:\.\s*init\s*)?\()/g)){
      edits.push([m.index,m.index+m[0].length,'\n'.repeat(m[0].split('\n').length-1)])
    }
  }
  for(const match of code.matchAll(/\.\s*urls(?=\s*\(\s*for\s*:[^;{}]{1,256}?,\s*in\s*:)/g)){
    const start=match.index+match[0].indexOf('urls')
    edits.push([start,start+4,'pocketDirectories'])
  }
  for(const match of code.matchAll(/\.\s*url\s*\(\s*for\s*:[^;{}]{1,256}?,\s*in\s*:[^;{}]{1,256}?,\s*appropriateFor\s*:[^;{}]{1,256}?,\s*create\s*:/g)){
    const start=match.index+match[0].indexOf('url')
    edits.push([start,start+3,'pocketDirectory'])
  }
  if(/\bimport\s+WASILibc\b/.test(code)){
    for(const m of code.matchAll(/(?<![.\w])flock(?=\s*\()/g)){
      if(!/\bfunc\s+$/.test(code.slice(Math.max(0,m.index-32),m.index)))edits.push([m.index,m.index+5,'pocketFileLock'])
    }
  }
  // swift-corelibs cannot evaluate format strings. Recognize only the
  // literal, full-string SELF MATCHES template and compile its regex once.
  for(const match of source.matchAll(/\bNSPredicate\s*\(\s*format\s*:\s*"SELF MATCHES(\[c\])? %@"\s*,\s*(argumentArray\s*:\s*)?/gi)){
    if(!code.startsWith('NSPredicate',match.index)||code[match.index-1]==='.')continue
    const options=match[1]?'.caseInsensitive':'[]'
    const wrapper=(match[2]
      ? '{ (values:[Any]?) -> NSPredicate in guard let pattern=values?.first as? String else{return NSPredicate(value:false)}; '
      : '{ (pattern:String) -> NSPredicate in ')+
      'let regex=try? NSRegularExpression(pattern:"\\\\A(?:"+pattern+")\\\\z",options:'+options+'); '+
      'return NSPredicate { value,_ in guard let text=value as? String else{return false}; '+
      'return regex?.firstMatch(in:text,range:NSRange(location:0,length:text.utf16.count)) != nil } }('
    edits.push([match.index,match.index+match[0].length,wrapper+'\n'.repeat(match[0].split('\n').length-1)])
  }
  // WASI marks Data.WritingOptions.atomic unavailable. Keep the replacement
  // scoped to a matching receiver call and implement it using a local rename.
  for(const match of code.matchAll(/\.\s*write\s*\(\s*to\s*:[^;{}]{0,512}?,\s*options\s*:\s*(\.atomic|\[\s*\.(?:atomic|completeFileProtection)(?:\s*,\s*\.(?:atomic|completeFileProtection))*\s*\])\s*\)/g)){
    if(!match[1].includes('.atomic'))continue
    const i=match.index+match[0].indexOf('write')
    edits.push([i,i+5,'pocketWrite'])
  }
  // swift-corelibs-foundation requires two extra initializers for custom
  // Dimension subclasses. Preserve the app's own unit converter and baseUnit.
  const subclasses=/\bclass\s+\w+\s*:\s*(?:Foundation\.)?Dimension\b(?:\s*,\s*[@\w ]+)*\s*\{/g
  for(const match of code.matchAll(subclasses)){
    const position=match.index+match[0].length
    let end=position,depth=1
    for(;end<code.length && depth;end++){
      if(code[end]==='{') depth++
      if(code[end]==='}') depth--
    }
    const body=code.slice(position,end)
    if(depth || !/\binit\s*\(/.test(body)) continue
    const defs=[]
    if(!/\binit\s*\(\s*symbol\s*:\s*String\s*,\s*converter\s*:/.test(body))
      defs.push('required init(symbol:String, converter: Foundation.UnitConverter) { super.init(symbol:symbol,converter:converter) }')
    if(!/\binit\s*\(\s*symbol\s*:\s*String\s*\)/.test(body))
      defs.push('required init(symbol:String) { super.init(symbol:symbol) }')
    if(defs.length) edits.push([position,position,' '+defs.join('; ')+'; '])
  }
  // The Objective-C dynamic subscript on AnyObject is unavailable on WASI.
  // Use Foundation's keyed container only for a JSON result that is read by
  // a string key. Unrelated casts and arrays must retain their original type.
  const json=/\b(?:let|var)\s+([A-Za-z_]\w*)\s*=\s*(?:try[!?]?\s+)?(?:Foundation\.)?JSONSerialization\.jsonObject\([^\r\n;]*?\)\s+as[ \t]+AnyObject\b/g
  for(const match of code.matchAll(json)){
    const end=match.index+match[0].length
    const access=new RegExp('\\b'+match[1]+'\\s*\\[\\s*\\]','g')
    access.lastIndex=end
    const hit=access.exec(code)
    if(!hit || !/\[\s*#*"/.test(source.slice(hit.index,access.lastIndex))) continue
    const start=match.index+match[0].lastIndexOf('as')
    edits.push([start,end,'as! Foundation.NSDictionary'])
  }
  let result='',last=0
  for(const [start,end,replacement] of edits.sort((a,b)=>a[0]-b[0])){
    result+=source.slice(last,start)+replacement
    last=end
  }
  return result+source.slice(last)
}

// Record only the direct API of exported bridge extensions. Names inside a
// nested function, unrelated type or private block cannot trigger an import.
function extensionUses(masked){
  const uses=[]
  for(const match of masked.matchAll(/\b(?:public|package)\s+extension\s+(?:(?:SwiftUI|UIKit|OSLog)\.)?(View|Image|Text|Button|Logger|UIView|UIImage|UIFont)\b[^{]*\{/g)){
    const type=match[1],start=match.index+match[0].length
    let depth=1,from=start,body=''
    for(let i=start;i<masked.length&&depth;i++){
      if(masked[i]==='{'){
        if(depth===1)body+=masked.slice(from,i)+'\n'
        depth++
      }else if(masked[i]==='}'){
        if(depth===1)body+=masked.slice(from,i)
        if(--depth===1)from=i+1
      }
    }
    for(const member of body.matchAll(/(?:^|[;\n])[ \t]*(?:(?:public|nonisolated|static|class|mutating|convenience)\s+)*(?:(?:var|let|func)\s+\x60?(\w+)|init[?!]?\s*\(\s*(\w+))/g)){
      const name=member[1]??member[2]
      if(name==='_')continue
      const usage=member[2]?'(?:\\b'+type+'|\\.init)\\s*\\(\\s*'+name+'\\s*:':
        '\\.\\s*\\x60?'+name+'\\b'
      const call=new RegExp(usage),owner=new RegExp('\\bextension\\s+'+type+'\\b'),bare=new RegExp('\\b'+name+'\\b')
      uses.push([type+'.'+(member[2]?'init:':'')+name,text=>call.test(text)||!member[2]&&owner.test(text)&&bare.test(text)])
    }
  }
  return uses
}

// Testable access is file-scoped. A public type re-exposed by an alias
// may be constructed in a sibling file that never imports the library.
// Limit extra imports to the defining UI library and the alias's users.
export function aliasImports(files,uiModules){
  const aliases=new Map()
  if(!uiModules.size)return ()=>''
  const declared=new Map()
  for(const {module,masked} of files)if(uiModules.has(module)){
    if(!declared.has(module))declared.set(module,new Set())
    for(const [,name] of masked.matchAll(/\b(?:class|struct|enum|actor|typealias)\s+([A-Za-z_]\w*)/g))
      declared.get(module).add(name)
  }
  const imports=text=>new Set([...text.matchAll(/\bimport\s+([A-Za-z_]\w*)/g)].map(m=>m[1]))
  // Public style extensions are visible throughout an importing target on
  // Apple platforms. @testable only grants file-local access in the bridge.
  const colors=new Map([...uiModules].map(lib=>[lib,declaredColorProperties(files,lib,true)]))
  const styles=new Map(),extensions=new Map(),members=new Map()
  for(const {module,masked} of files)if(uiModules.has(module)&&masked.includes('extension')){
    const uses=extensionUses(masked)
    if(uses.length)extensions.set(module,[...(extensions.get(module)??[]),...uses])
  }
  for(const {module,masked} of files){
    const local=imports(masked)
    for(const lib of local)if(extensions.has(lib)){
      if(!members.has(module))members.set(module,new Map())
      const owners=members.get(module)
      for(const [name,test] of extensions.get(lib)){
        if(!owners.has(name))owners.set(name,{lib,test})
        else if(owners.get(name)?.lib!==lib)owners.set(name,null)
      }
    }
    for(const lib of local)if(colors.get(lib)?.size){
      if(!styles.has(module))styles.set(module,new Map())
      const owners=styles.get(module)
      for(const name of colors.get(lib)){
        if(!owners.has(name))owners.set(name,lib)
        else if(owners.get(name)!==lib)owners.set(name,null)
      }
    }
    if(!masked.includes('typealias'))continue
    const available=[...local].filter(lib=>declared.has(lib))
    if(!available.length)continue
    for(const [,name,qualifier,target] of masked.matchAll(/\btypealias\s+([A-Za-z_]\w*)\s*=\s*(?:([A-Za-z_]\w*)\.)?([A-Za-z_]\w*)/g)){
      const owners=available.filter(lib=>(!qualifier||qualifier===lib)&&declared.get(lib).has(target))
      if(owners.length!==1)continue
      if(!aliases.has(module))aliases.set(module,new Map())
      aliases.get(module).set(name,owners[0])
    }
  }
  return (module,masked)=>{
    const names=aliases.get(module),properties=styles.get(module),uses=members.get(module)
    if(!names&&!properties&&!uses)return ''
    const direct=imports(masked),extra=new Set()
    if(uses)for(const entry of uses.values()){
      if(entry&&!direct.has(entry.lib)&&!extra.has(entry.lib)&&entry.test(masked))extra.add(entry.lib)
    }
    if(properties)for(const [,word] of masked.matchAll(/\.\s*([\p{L}_][\p{L}\p{N}_]*)/gu)){
      const owner=properties.get(word)
      if(owner&&!direct.has(owner))extra.add(owner)
    }
    if(names)for(const [word] of masked.matchAll(/[A-Za-z_]\w*/g)){
      const owner=names.get(word)
      if(owner&&!direct.has(owner))extra.add(owner)
    }
    return [...extra].map(lib=>'@testable import '+lib+'\n').join('')
  }
}
