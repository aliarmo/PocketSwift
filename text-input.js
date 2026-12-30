import {swiftCode} from './web/swift.js'

// Swift on Apple platforms allows @objc overrides in extensions. In WASI
// leave their bodies in the defining file (including fileprivate helpers)
// and forward only the three UIKeyInput hooks from the primary class.
const forwards={
  insertText:'override func insertText(_ s:String){__ps_insertText(s)}',
  deleteBackward:'override func deleteBackward(){__ps_deleteBackward()}',
  setMarkedText:'override func setMarkedText(_ s:String?,selectedRange r:NSRange){__ps_setMarkedText(s,selectedRange:r)}',
}
const declaration=/\bclass\s+(\w+)\s*:\s*(?:UIKit\.)?UITextView\b[^{]*\{/g
const extensions=/\bextension\s+(\w+)\s*(?::[^{]+)?\{/g
const hooks=/\boverride\s+func\s+(insertText|deleteBackward|setMarkedText)\s*\(/g
function overrides(code,classes,found){
  for(const ext of code.matchAll(extensions)){
    const names=classes.get(ext[1])
    if(!names)continue
    const start=ext.index+ext[0].length
    let end=start,depth=1
    for(;depth&&end<code.length;end++){
      if(code[end]==='{')depth++
      if(code[end]==='}')depth--
    }
    if(depth)continue
    for(const call of code.slice(start,end).matchAll(hooks))found(names,call,start+call.index)
  }
}
export function textInputAdapters(files){
  const modules=new Map()
  for(const {module,masked} of files){
    for(const m of masked.matchAll(declaration)){
      if(!modules.has(module))modules.set(module,new Map())
      modules.get(module).set(m[1],new Set())
    }
  }
  for(const {module,masked} of files){
    const classes=modules.get(module)
    if(classes && masked.includes('override'))overrides(masked,classes,(names,m)=>names.add(m[1]))
  }
  return (source,module)=>{
    const classes=modules.get(module),edits=[]
    if(!classes&&!source.includes('NSKeyedUnarchiver')&&!source.includes('enumerateSubstrings'))return source
    const code=swiftCode(source)
    // Foundation's WASI port marks .byWords and .bySentences unavailable.
    // Match only option arguments to this API, including multiline calls.
    if(code.includes('enumerateSubstrings')&&/\b(?:byWords|bySentences)\b/.test(code)){
      for(const m of code.matchAll(/\.\s*(enumerateSubstrings)\s*\(\s*in\s*:[^;{}]{1,512}?,\s*options\s*:\s*(\[[^\]{};]{1,240}\]|\.(?:byWords|bySentences)\b)/g)){
        if(!/\.(?:byWords|bySentences)\b/.test(m[2]))continue
        edits.push([m.index+m[0].indexOf(m[1]),m[1].length,'__psEnumerateSubstrings'])
        const offset=m.index+m[0].length-m[2].length
        for(const option of m[2].matchAll(/\.(byWords|bySentences)\b/g))
          edits.push([offset+option.index+1,option[1].length,'__ps'+option[1]])
      }
    }
    // Only redirect explicit NSString receivers. A Swift String uses
    // Range<String.Index> and custom implementations must be left intact.
    if(code.includes('enumerateSubstrings')&&code.includes('NSString')){
      const strings=new Set()
      for(const m of code.matchAll(/\b(\w+)\s*:\s*(?:Foundation\.)?NSString\b|\b(?:let|var)\s+(\w+)\s*=[^\n;]*?\bas\s+(?:Foundation\.)?NSString\b/g))
        strings.add(m[1]??m[2])
      for(const m of code.matchAll(/(?:\bas\s+(?:Foundation\.)?NSString\s*\)|\b(\w+))\s*\.\s*(enumerateSubstrings)\s*\(\s*in\s*:/g)){
        const index=m.index+m[0].lastIndexOf(m[2])
        if((!m[1]||strings.has(m[1]))&&!edits.some(e=>e[0]===index))
          edits.push([index,m[2].length,'__psEnumerateSubstrings'])
      }
    }
    if(classes){
      overrides(code,classes,(names,m,index)=>{
        edits.push([index,m[0].length,'func __ps_'+m[1]+'('])
      })
      for(const m of code.matchAll(declaration)){
        const names=classes.get(m[1])
        if(names?.size)edits.push([m.index+m[0].length,0,[...names].map(n=>forwards[n]).join(';')+';'])
      }
    }
    // UIColor and UIFont are value types in the preview. Widen only
    // decoding lists that actually include one of these bridged metatypes.
    if(code.includes('NSKeyedUnarchiver')){
      for(const m of code.matchAll(/\[\s*AnyClass\s*\]\s*=\s*\[([^\]]+)\]/g)){
        if(/\bUI(?:Color|Font)\s*\.\s*self\b/.test(m[1]))
          edits.push([m.index+m[0].indexOf('AnyClass'),8,'Any.Type'])
      }
    }
    for(const [at,len,text] of edits.sort((a,b)=>b[0]-a[0]))source=source.slice(0,at)+text+source.slice(at+len)
    return source
  }
}
