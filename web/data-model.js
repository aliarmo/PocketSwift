import {swiftCode} from './lex.js'
// Treat an Xcode object model as data. Only the current model enters the
// target. No external XML entities, namespaces or declarations are resolved.
export const dataModelFile = name=>name.endsWith('.xcdatamodel')
export const modelContents=path=>/(?:^|\/)[^/]+\.xcdatamodel\/contents$/.test(path)
export const modelSelection=path=>/\.xcdatamodeld\/\.xccurrentversion$/.test(path)
export function selectedModel(path,current){
  const folders=path.split('/')
  const version=folders.at(-2)
  if(!folders.at(-3)?.endsWith('.xcdatamodeld'))return version
  const name=folders.at(-3).slice(0,-1)
  const value=current.get(folders.slice(0,-2).join('/')+'/.xccurrentversion')
  if(value===undefined)return name
  const chosen=/<key>\s*_XCCurrentVersionName\s*<\/key>\s*<string>([^<>/\\]+\.xcdatamodel)<\/string>/.exec(value)?.[1]
  if(!chosen)throw Error('Choose a single active Core Data model in '+name+'d.')
  return chosen===version ? name:undefined
}

const tags=new Set(['model','entity','attribute','relationship','elements','element','userInfo','entry','configuration','memberEntity','uniquenessConstraints','uniquenessConstraint','constraint','fetchIndex','fetchIndexElement','compoundIndexes','compoundIndex','predicate','fetchRequest'])
const id=/^[\p{L}_][\p{L}\p{N}_]{0,127}$/u
function identifier(name,field){
  if(typeof name!=='string'||!id.test(name))throw Error('Invalid Core Data '+field+' identifier.')
  return name
}
const error=()=>{throw Error('Expected a standalone Xcode Core Data model XML file.')}
function decode(value) {
  if(/&(?!(?:amp|quot|apos|lt|gt|#(?:[0-9]{1,7}|x[0-9a-fA-F]{1,6}));)/.test(value))error()
  return value.replace(/&([^;]+);/g,(_,token)=>{
    if(token[0]!=='#')return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'}[token]
    const n=token[1]==='x'?parseInt(token.slice(2),16):Number(token.slice(1))
    if(!n||n>0x10ffff||n>=0xd800&&n<=0xdfff)error()
    return String.fromCodePoint(n)
  })
}
function readTags(source,visit){
  if(source.length>524288||source.includes('\0'))error()
  const opening=/<(\/?)([A-Za-z]+)\b/y,attr=/\s+([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y,end=/\s*(\/?)>/y
  const stack=[]
  let index=0,count=0
  const header=/^\s*<\?xml[ \t]+[^<>?]{1,200}\?>/.exec(source)
  if(header)index=header[0].length
  while(index<source.length){
    if(/\s/.test(source[index])){index++;continue}
    if(source.startsWith('<!--',index)){
      const close=source.indexOf('-->',index+4)
      if(close<0)error()
      index=close+3
      continue
    }
    opening.lastIndex=index
    const match=opening.exec(source)
    if(!match||++count>8192)error()
    const [,close,tag]=match
    if(!tags.has(tag))throw Error('Core Data element <'+tag+'> is not supported in this preview.')
    index=opening.lastIndex
    const props=Object.create(null)
    if(!close)for(;;){
      attr.lastIndex=index
      const m=attr.exec(source)
      if(!m)break
      if(m[1] in props)error()
      props[m[1]]=decode(m[2]??m[3])
      index=attr.lastIndex
    }
    end.lastIndex=index
    const finish=end.exec(source)
    if(!finish)error()
    index=end.lastIndex
    if(close){
      if(stack.pop()!==tag||finish[1])error()
    }else{
      if((!stack.length && (count!==1||tag!=='model'))||stack.length>16)error()
      visit(tag,props,stack.at(-1))
      if(!finish[1])stack.push(tag)
    }
  }
  if(!count||stack.length)error()
}

export function readDataModel(file){
  const entities=[],names=new Set()
  let fields
  readTags(file.source,(tag,attrs,parent)=>{
    if(tag==='model'){
      if(parent||attrs.type!=='com.apple.IDECoreDataModeler.DataModel')error()
      return
    }
    if(tag==='entity'){
      if(parent!=='model'||entities.length>=160)error()
      const name=identifier(attrs.name,'entity')
      if(names.has(name))throw Error('Duplicate Core Data entity '+name)
      names.add(name)
      // A manually implemented entity may point to a sibling framework.
      // The model registry uses the unqualified class name. Validate both
      // components before allowing either to reach generated Swift.
      const components=(attrs.representedClassName||name).replace(/^\./,'').split('.')
      if(components.length===2)identifier(components.shift(),'module')
      const cls=identifier(components.join('.'),'class')
      fields=new Set()
      entities.push({name,cls,codegen:attrs.codeGenerationType,attributes:[],relationships:[]})
      return
    }
    if(tag!=='attribute'&&tag!=='relationship')return
    const entity=entities.at(-1)
    if(!entity||parent!=='entity'||fields.size>=256)error()
    const name=identifier(attrs.name,'field')
    if(fields.has(name))throw Error('Duplicate Core Data property '+name)
    fields.add(name)
    if(tag==='attribute'){
      entity.attributes.push(attrs)
    }else{
      identifier(attrs.destinationEntity,'destination')
      if(attrs.inverseName)identifier(attrs.inverseName,'inverse')
      if(attrs.inverseEntity)identifier(attrs.inverseEntity,'inverse entity')
      entity.relationships.push(attrs)
    }
  })
  for(const entity of entities)for(const r of entity.relationships){
    if(!names.has(r.destinationEntity))throw Error('Missing Core Data entity '+r.destinationEntity)
  }
  return {name:file.name.slice(0,-'.xcdatamodel'.length),entities}
}

// Before Xcode 12 it was common to add a file containing only empty
// Identifiable extensions. The SDK now generates that conformance. Preserve
// the file in the ZIP, but omit this redundant file from the actual build.
export function legacyIdentityFiles(files) {
  const generated=new Set(),omit=new Set()
  for(const model of files.filter(f=>dataModelFile(f.name))){
    for(const entity of readDataModel(model).entities)
      if(entity.codegen==='class')generated.add(entity.cls)
  }
  if(!generated.size)return omit
  for(const file of files){
    if(file.module||!file.name.endsWith('.swift')||!file.source.includes('Identifiable'))continue
    const code=swiftCode(file.source)
    let count=0
    const rest=code.replace(/\bextension\s+(\w+)\s*:\s*Identifiable\s*\{\s*\}/g,(text,name)=>{
      if(!generated.has(name))return text
      count++
      return ''
    }).replace(/^[ \t]*import[ \t]+(?:SwiftUI|Foundation|CoreData)[ \t]*$/gm,'')
    if(count&&!rest.trim())omit.add(file.name)
  }
  return omit
}
