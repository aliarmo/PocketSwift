import {swiftCode} from './web/swift.js'

// Xcode's Core Data attributes have no Objective-C runtime on WASI.
// Replace their storage only in the temporary app. Keep whole-file offsets
// for edits so comments, string literals and diagnostics survive unchanged.
export function managedTypes(units){
  // A saved row names its concrete class. Register indirect subclasses as
  // well, regardless of file order, so a relationship can be restored even
  // when the destination inherits its managed properties from another type.
  const children=new Map()
  for(const {masked,module} of units){
    if(module)continue
    for(const [,cls,parent] of masked.matchAll(/\bclass\s+([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(?:CoreData\.)?([\p{L}_][\p{L}\p{N}_]*)(?![\p{L}\p{N}_.])/gu)){
      if(!children.has(parent))children.set(parent,[])
      children.get(parent).push(cls)
    }
  }
  const classes=new Set(children.get('NSManagedObject'))
  for(const cls of classes)for(const child of children.get(cls)??[])classes.add(child)
  return [...classes]
}

const fallback=type=>{
  if(type.endsWith('?')||type.endsWith('!'))return 'nil'
  if(type==='String')return '""'
  if(type==='Bool')return 'false'
  if(type==='Date')return 'Date.distantPast'
  if(type==='UUID')return 'UUID()'
  if(type==='Data')return 'Data()'
  if(type==='NSSet'||type.startsWith('Set<')||type.startsWith('['))return '[]'
  if(type==='NSDecimalNumber')return 'NSDecimalNumber.zero'
  if(/^(?:U?Int(?:8|16|32|64)?|Double|Float|CGFloat|Decimal)$/.test(type))return '0'
}
export function adaptManaged(source,managedClasses=[]) {
  const code=swiftCode(source)
  const edits=[]
  const blank=(offset,text)=>edits.push([offset,text.length,text.replace(/[^\r\n]/g,' ')])
  // Foundation on WASI cannot construct descriptors for every Core Data
  // field (notably optional strings and Bool). Keep unrelated key paths on
  // Foundation, and let the store compare the projected Swift values.
  for(const match of code.matchAll(/(?<![\w.])SortDescriptor(?=\s*\(\s*\\([\p{L}_][\p{L}\p{N}_]*)\.)/gu)){
    if(managedClasses.includes(match[1]))edits.push([match.index,match[0].length,'PocketManagedSort'])
  }
  // Preserve computed section properties as real, statically checked Swift
  // key paths. They need not be stored attributes in the model's XML.
  for(const match of code.matchAll(/\bsectionNameKeyPath\s*:\s*#keyPath\(\s*(\w+)(\.\w+)\s*\)/g)){
    if(managedClasses.includes(match[1])){
      const key=match[0].indexOf('#')
      const suffix=match[0].slice(key)
      edits.push([match.index+key,suffix.length,'\\'+match[1]+match[2]+suffix.replace(/[^\n\r]/g,'')])
    }
  }
  // ObjC permits a managed extension to override willSave. In portable Swift
  // give the extension a protocol witness dispatched by the context instead.
  for(const match of code.matchAll(/\bextension\s+([\p{L}_][\p{L}\p{N}_]*)\s*(?=\{)/gu)){
    if(!managedClasses.includes(match[1]))continue
    const start=match.index+match[0].length
    let depth=1,end=start+1
    for(;end<code.length&&depth;end++){
      if(code[end]==='{')depth++
      if(code[end]==='}')depth--
    }
    const hook=/(?:(?:public|open|internal|final)\s+)*override\s+(?:(?:public|open|internal|final)\s+)*func\s+willSave\s*\(\s*\)/.exec(code.slice(start,end))
    if(hook){
      edits.push([start,0,': PocketManagedSaveHook '])
      edits.push([start+hook.index,hook[0].length,'func _pocketWillSave()'+hook[0].replace(/[^\n\r]/g,'')])
    }
  }
  // The bridge superclass already supplies identity. Xcode also emits a
  // redundant conformance in some manual-class property files.
  for(const match of code.matchAll(/\bclass\s+[\p{L}_][\p{L}\p{N}_]*\s*:\s*(?:CoreData\.)?NSManagedObject(\s*,\s*(?:Swift\.)?Identifiable)\b/gu))
    blank(match.index+match[0].length-match[1].length,match[1])
  for(const match of code.matchAll(/\bextension\s+([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(?:Swift\.)?Identifiable\s*\{\s*\}/gu))
    if(managedClasses.includes(match[1]))blank(match.index,match[0])
  for(const match of code.matchAll(/\b(public|open)\s+(?:(?:final\s+)?class\s+([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(?:CoreData\.)?([\p{L}_][\p{L}\p{N}_]*)|(?:static|class)\s+func\s+fetchRequest\s*\(\s*\)\s*->\s*(?:CoreData\.)?NSFetchRequest\b)/gu))
    if(!match[2]||match[3]==='NSManagedObject'||managedClasses.includes(match[2]))blank(match.index,match[1])
  const property=/@NSManaged\s+((?:(?:public|open|internal|private|fileprivate|dynamic|final)\s+)*var\s+`?([\p{L}_][\p{L}\p{N}_]*)`?\s*:\s*((?:\[\s*(?:Date|String)\s*\]|[\w.]+(?:<[\w.]+>)?)[?!]?))(?![\w.<?!])/gu
  for(const match of code.matchAll(property)){
    const [whole,,key,type]=match
    const value=fallback(type)
    if(value===undefined)continue
    const dec=source.slice(match.index,match.index+whole.length).replace('@NSManaged','')
    edits.push([match.index,whole.length,dec+' { get { pocketRead("'+key+'", fallback: '+value+') } set { pocketWrite("'+key+'", newValue) } }'])
  }
  for (const match of code.matchAll(/@(?:objc\s*\(\s*\w+\s*\)|nonobjc\b)/g))
    edits.push([match.index,match[0].length,match[0].replace(/[^\n\r]/g,' ')])
  // The local predicate implementation accepts typed Swift values directly.
  for (const match of code.matchAll(/\bNSPredicate\s*\(\s*format\s*:/g)) {
    let offset=match.index+match[0].length,depth=1,end=offset
    while(depth && end<code.length){
      const c=code[end++]
      if(c==='(')depth++
      if(c===')')depth--
    }
    if(depth)continue
    for(const cast of code.slice(offset,end).matchAll(/\bas\s+(?:CVarArg|NSDate|NSString|NSUUID|NSObject)\b/g))
      edits.push([offset+cast.index,cast[0].length,cast[0].replace(/[^\r\n]/g,' ')])
  }
  let start=0,result=''
  for(const [index,length,text] of edits.sort((a,b)=>a[0]-b[0])){
    if(index<start)continue
    result+=source.slice(start,index)+text
    start=index+length
  }
  return result+source.slice(start)
}

export function managedSchema(models,types){
  if(!models.length)return '\nprivate func pocketModel(_ name:String)->NSManagedObjectModel {NSManagedObjectModel()}\n'
  return compileModels(models,types)
}

// Emit a bounded, typed schema from a checked model. The only Swift
// identifiers interpolated below have passed readDataModel's identifier
// grammar. Defaults are data, never source expressions or transformer names.
const attributes=new Map(Object.entries({
  String:['String','string'],UUID:['UUID','UUID'],Date:['Date','date'],
  Boolean:['Bool','boolean'],Double:['Double','double'],Float:['Float','float'],
  'Integer 16':['Int16','integer16'],'Integer 32':['Int32','integer32'],'Integer 64':['Int64','integer64'],
  Decimal:['NSDecimalNumber','decimal'],Binary:['Data','binaryData'],URI:['URL','URI'],
}))
const rules=new Map([['Nullify','nullify'],['Cascade','cascade'],['Deny','deny'],['No Action','noAction']])
function literal(value) {
  if(typeof value!=='string'||value.length>1024||/[\x00-\x1f\x7f]/.test(value))
    throw Error('Unsupported Core Data default string.')
  return JSON.stringify(value)
}
function attributeType(field) {
  const attr=attributes.get(field.attributeType)
  if(!attr) {
    if(field.attributeType==='Transformable' && ['[Date]','[String]'].includes(field.customClassName))
      return [field.customClassName+'?','transformable','nil']
    throw Error('Unsupported Core Data attribute type for '+field.name+'.')
  }
  let [type,kind]=attr
  const numeric=/^(?:Bool|Double|Float|Int(16|32|64))$/.test(type)
  let value='nil'
  const text=field.defaultValueString
  if(numeric){
    if(type==='Bool')value=['YES','true','1'].includes(text)?'true':'false'
    else if(text===undefined)value=type+'(0)'
    else if(/^-?\d{1,19}(?:\.\d{1,22})?(?:[eE][+-]?\d{1,3})?$/.test(text)){
      if(type.startsWith('Int')&&!/^-?\d+$/.test(text))throw Error('Expected an integer model default.')
      value=type+'('+text+')'
    }else throw Error('Unsupported Core Data numeric default.')
    if(field.usesScalarValueType==='NO'){
      type='NSNumber?'
      value='NSNumber(value:'+value+')'
    }
  }else{
    if(text!==undefined&&type==='String')value=literal(text)
    if(text!==undefined&&type==='NSDecimalNumber')value='NSDecimalNumber(string:'+literal(text)+')'
    type+='?'
  }
  return [type,kind,value]
}
function stored(name,type) {
  const value=type.endsWith('?')?'nil':fallback(type)
  if(!value)throw Error('Unsupported managed value '+type)
  return 'var `'+name+'`: '+type+' { get { pocketRead("'+name+'", fallback: '+value+') } set { pocketWrite("'+name+'", newValue) } }'
}
function compileModels(models,types){
  const output=['\n#sourceLocation(file:"PocketSwift+ManagedEntities.swift",line:1)']
  const select=[]
  for(const [index,{name,entities}] of models.entries()){
    const header=[],props=[],relations=[],inverses=[]
    const byName=new Map(entities.map((e,i)=>[e.name,{...e,id:'e'+i}]))
    const relationMap=new Map()
    for(const {name,relationships} of entities)
      for(const rel of relationships)relationMap.set(name+'.'+rel.name,'r'+relationMap.size)
    for(const {name,cls,codegen,attributes,relationships} of entities){
      const id=byName.get(name).id
      header.push('let '+id+'=NSEntityDescription(); '+id+'.name="'+name+'"; '+id+'.managedObjectClassName="'+cls+'"')
      const members=['class func fetchRequest()->NSFetchRequest<'+cls+'> { NSFetchRequest(entityName:"'+name+'") }',
        '@_disfavoredOverload class func fetchRequest()->NSFetchRequest<NSFetchRequestResult> { NSFetchRequest(entityName:"'+name+'") }']
      for(const field of attributes){
        const [type,kind,value]=attributeType(field)
        members.push(stored(field.name,type))
        props.push('do { let a=NSAttributeDescription(); a.name="'+field.name+'"; a.attributeType = .'+kind+'AttributeType; a.isOptional='+(field.optional==='YES')+'; a.defaultValue='+value+'; '+id+'.properties.append(a) }')
      }
      for(const rel of relationships){
        if(rel.ordered==='YES')throw Error('Ordered Core Data relationships need iOS.')
        const dest=byName.get(rel.destinationEntity)
        const key=rel.name,ref=relationMap.get(name+'.'+key)
        const many=rel.toMany==='YES',rule=rules.get(rel.deletionRule??'Nullify')
        if(!rule)throw Error('Unsupported relationship deletion rule for '+key+'.')
        relations.push('let '+ref+'=NSRelationshipDescription(); '+ref+'.name="'+key+'"; '+ref+'.maxCount='+(many?'0':'1')+
          '; '+ref+'.destinationEntity='+dest.id+'; '+ref+'.deleteRule = .'+rule+'DeleteRule; '+id+'.properties.append('+ref+')')
        if(rel.inverseName) {
          const inverse=relationMap.get(rel.destinationEntity+'.'+rel.inverseName)
          if(!inverse)throw Error('Missing inverse relationship '+rel.inverseName+'.')
          inverses.push(ref+'.inverseRelationship='+inverse)
        }
        members.push(stored(key,many?'NSSet?':dest.cls+'?'))
        if(many){
          const suffix=key[0].toUpperCase()+key.slice(1)
          members.push('func addTo'+suffix+'(_ object:'+dest.cls+') { self.`'+key+'` = (self.`'+key+'` ?? []).union([object]) }',
            'func removeFrom'+suffix+'(_ object:'+dest.cls+') { self.`'+key+'` = (self.`'+key+'` ?? []).subtracting([object]) }')
        }
      }
      if(codegen==='class'&&!types.includes(cls)){
        types.push(cls)
        output.push('class '+cls+':NSManagedObject {',...members,'}')
      } else if(codegen==='category'&&types.includes(cls)){
        output.push('extension '+cls+' {',...members,'}')
      }
    }
    output.push('private func pocketModel'+index+'()->NSManagedObjectModel {',
      'let model=NSManagedObjectModel()',...header,...props,...relations,...inverses,
      'model.entities=['+[...byName.values()].map(e=>e.id).join(',')+']','return model','}')
    select.push('case '+literal(name)+':return pocketModel'+index+'()')
  }
  output.push('private func pocketModel(_ name:String)->NSManagedObjectModel {switch name{',...select,
    'default:return NSManagedObjectModel()','}}')
  return output.join('\n')+'\n'
}
