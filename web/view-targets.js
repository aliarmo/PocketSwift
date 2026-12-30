// Only considered on explicit request. Work on active, string/comment-masked
// Swift. Never invent arguments, inject models or call an arbitrary expression
// supplied by a URL or CLI flag. The Swift compiler checks each proposed launch.
const header=/\bstruct\s+([\p{L}_][\p{L}\p{N}_]*)\s*:\s*([^{};]+)$/u
const conformance=/(?:^|,)\s*(?:SwiftUI\s*\.\s*)?(PreviewProvider|View)\s*(?=,|$)/
export const viewKey=/:((?:provider|view)):[\p{L}_][\p{L}\p{N}_]*$/u

function canConstruct(body){
  if(!/\bvar\s+body\s*:/.test(body)||
     /@(?:SwiftUI\.)?(?:EnvironmentObject|Bindable)\b/.test(body))return false
  const initializers=body.matchAll(/(?<![.\w])init\b\s*([?!]?)\s*\(/g)
  let explicit=false
  for(const match of initializers){
    explicit=true
    const start=match.index+match[0].length
    const end=body.indexOf(')',start)
    if(match[1]||end<0)continue
    const args=body.slice(start,end).trim()
    if(!args||args.split(',').every(arg=>/\w\s*:(?!=)[^=]+=(?![=>])/.test(arg)))return true
  }
  if(explicit)return false
  // Without an initializer, Swift synthesizes a memberwise initializer.
  // Skip required inputs, including bindings. Braced members have already
  // been collapsed to distinguish computed properties from stored values.
  const fields=/\b(let|var)\s+([\p{L}_][\p{L}\p{N}_]*)\s*([^;{}]*?)(?=[;{}]|\n\s*(?:@|(?:\w+\s+)*(?:let|var|func|struct|class|enum|typealias)\b)|$)/gu
  let last=0
  for(const match of body.matchAll(fields)){
    const attrs=body.slice(last,match.index)
    last=match.index+match[0].length
    const type=match[3].trim()
    if(/\bstatic\s*$/.test(attrs)||(body[last]==='{'&&!body.startsWith('{observer}',last))||/=(?![=>])/.test(type))continue
    if(/@(?:SwiftUI\.)?(?:Environment\s*\(\s*\\|FocusState\b|Namespace\b|GestureState\s*\()/.test(attrs))continue
    if(match[1]==='var'&&type.endsWith('?')&&!/@(?:SwiftUI\.)?(?:Binding|ObservedObject)\b/.test(attrs))continue
    return false
  }
  return true
}

export function declaredPreviews(file,code){
  const result=[]
  if(file.module||file.activity==='widget'||!code.includes('View'))return result
  let depth=0,start=0,member=0,memberEnd=0,body='',type,name
  for(const match of code.matchAll(/[{}]/g)){
    const pos=match.index
    if(match[0]==='{'){
      if(depth===0){
        const declaration=header.exec(code.slice(start,pos))
        type=declaration&&conformance.exec(declaration[2])?.[1]
        if(type){name=declaration[1];body='';member=pos+1}
      }else if(type&&depth===1){body+=code.slice(member,pos)+'{';memberEnd=pos+1}
      depth++
    }else if(depth>0){
      depth--
      if(type&&depth===1){
        // A property with willSet/didSet still needs an initial value.
        body+=/^\s*(?:willSet|didSet)\b/.test(code.slice(memberEnd,pos))?'observer}':'}'
        member=pos+1
      }
      if(depth!==0)continue
      start=pos+1
      if(!type)continue
      body+=code.slice(member,pos)
      const provider=type==='PreviewProvider'
      if(provider?!/\bstatic\s+var\s+previews\s*:/.test(body):!canConstruct(body))continue
      const kind=provider?'provider':'view'
      result.push({file,kind,key:file.name+':'+kind+':'+name,
        title:(provider?'PreviewProvider · ':'View · ')+name,
        body:name+(provider?'.previews':'()')})
    }
  }
  return result
}
