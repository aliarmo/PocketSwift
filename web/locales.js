// The project model stays flat. Only an explicit language tag can be
// expanded to a directory name when writing the generated Xcode target.
const tag = '[A-Za-z]{2,8}(?:[-_][A-Za-z0-9]{1,8})*'
const filename='((?!InfoPlist\\.)(?! )[\\p{L}\\p{N} _@+-]+(?<! )\\.strings(?:dict)?)'
const stored = new RegExp('^('+tag+')\\.'+filename+'$','u')
const resource = new RegExp('(?:^|/)('+tag+')\\.lproj/'+filename+'$','u')
export const languageOf = name => stored.exec(name)?.[1]
export const languagePath = path => resource.exec(path)?.[1]
export const languageFile = name => stored.exec(name)?.[2]
export const languageResource = name => languageOf(name)+'.lproj/'+languageFile(name)
export const stringsTable = name => languageFile(name)?.split('.')[0]
// InfoPlist strings describe the bundle rather than an app string table.
export const stringCatalog=path=>/(?:^|\/)(?!InfoPlist\.xcstrings$)(?![ .])[\p{L}\p{N} _@+-]+\.xcstrings$/u.test(path)
function catalogPrefix(path){
  const table=stringCatalog(path)?path.slice(0,-10):stringsTable(path)
  return table&&table!=='Localizable'?'\x1d'+table+'\x1d':''
}
const languageTag=new RegExp('^'+tag+'$')
const pluralForms=['zero','one','two','few','many','other']
const dictionary=v=>v && typeof v==='object' && !Array.isArray(v)

// Keep the original string catalog intact for Xcode. Index just its literal
// translations for the browser, without interpreting substitutions as code.
export function readCatalog(source){
  const invalid=()=>{throw Error('Invalid Localizable.xcstrings. Expected a source language and string units.')}
  let data
  try{data=JSON.parse(source.replace(/^\uFEFF/,''))}catch{invalid()}
  if(!dictionary(data?.strings))invalid()
  const {sourceLanguage}=data
  const tables=new Map()
  function table(tag){
    if(typeof tag!=='string'||tag.length>60||!languageTag.test(tag))invalid()
    if(!tables.has(tag)){
      if(tables.size>=128)throw Error('Too many languages in Localizable.xcstrings.')
      tables.set(tag,new Map())
    }
    return tables.get(tag)
  }
  table(sourceLanguage)
  const entries=Object.entries(data.strings)
  if(entries.length>20000)throw Error('Too many string catalog keys.')
  let bytes=0
  for(const [key,entry] of entries){
    if(/[\0\x1d-\x1f]/.test(key)||!dictionary(entry)||entry.localizations!=null&&!dictionary(entry.localizations))invalid()
    for(const [lang,local] of Object.entries(entry.localizations??{})){
      const target=table(lang)
      if(!dictionary(local))invalid()
      function put(id,unit){
        if(unit==null)return
        if(typeof unit.value!=='string'||unit.value.includes('\0'))invalid()
        bytes+=id.length+unit.value.length
        if(bytes>4*1024*1024)throw Error('String catalog is too large to expand.')
        if(unit.state!=='new' || unit.value!=='')target.set(id,unit.value)
      }
      put(key,local.stringUnit??local.variations?.device?.iphone?.stringUnit??local.variations?.device?.other?.stringUnit)
      const plural=local.variations?.plural
      if(plural)for(const form of pluralForms)put('\x1f'+form+'\x1f'+key,plural[form]?.stringUnit)
    }
  }
  return {sourceLanguage,tables}
}

function unquote(value) {
  const escapes = {n:'\n',t:'\t',r:'\r','\\':'\\','"':'"'}
  return value.slice(1,-1).replace(/\\(?:[uU]([a-f0-9A-F]{4})|(.))/g,(_,hex,letter)=>
    hex ? String.fromCharCode(parseInt(hex,16)) : escapes[letter] ?? letter)
}

// Parse classic .strings pairs, without evaluating a plist or interpreting
// format strings in JavaScript. Support UTF-16 catalogs exported by Xcode.
// XML .stringsdict archives contain string dictionaries. Parse the bounded
// data-only subset here. Never resolve entities, fetch a DTD or insert XML.
function readPluralStrings(source,name){
  const invalid=()=>{throw Error('Invalid XML string dictionary in '+name+'.')}
  const text=source.trim().replace(/^<\?xml\s+[^?<>]*\?>\s*/,'')
    .replace(/^<!DOCTYPE\s+plist\s+PUBLIC\s+"-\/\/Apple(?: Computer)?\/\/DTD PLIST 1\.0\/\/EN"\s+"https?:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd"\s*>\s*/,'')
    .replace(/<!--[\s\S]*?-->/g,'')
  let at=0,count=0
  const token=/<(key|string)>([^<]*)<\/\1\s*>|<(string|dict)\s*\/>|<dict\s*>|<\/dict\s*>|<plist\s+version=["']1\.0["']\s*>|<\/plist\s*>/y
  function next(){
    while(at<text.length && /\s/.test(text[at]))at++
    token.lastIndex=at
    const m=token.exec(text)
    if(!m || ++count>100000)invalid()
    at=token.lastIndex
    if(m[3])return [m[3],m[3]==='dict'?new Map():'']
    if(!m[1])return [m[0].slice(1).split(/[>\s]/,1)[0]]
    if(/&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});)/.test(m[2]))invalid()
    const value=m[2].replace(/&([^;]+);/g,(_,entity)=>{
      if(entity[0]!=='#')return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[entity]
      const n=Number(entity[1]==='x'?'0'+entity.slice(1):entity.slice(1))
      if(n>0x10ffff||n>=0xd800&&n<=0xdfff)invalid()
      return String.fromCodePoint(n)
    })
    if(/[\0\x1d-\x1f]/.test(value))invalid()
    return [m[1],value]
  }
  function dict(depth){
    if(depth>8)invalid()
    const entries=new Map()
    while(true){
      const [tag,key]=next()
      if(tag==='/dict')return entries
      if(tag!=='key'||entries.has(key)||entries.size>=20000)invalid()
      const [kind,value]=next()
      if(kind!=='dict' && kind!=='string')invalid()
      entries.set(key,value??dict(depth+1))
    }
  }
  if(next()[0]!=='plist')invalid()
  const [kind,empty]=next()
  if(kind!=='dict')invalid()
  const entries=empty??dict(0)
  if(next()[0]!=='/plist'||at!==text.length)invalid()
  const pairs=new Map()
  for(const [key,group] of entries){
    if(!(group instanceof Map))invalid()
    const format=group.get('NSStringLocalizedFormatKey')
    if(typeof format!=='string')continue
    // The Swift runtime uses the first integer interpolated in a phrase.
    // Keep more elaborate substitutions intact for Xcode.
    const slot=/%(?:1\$)?#@([a-zA-Z_]\w*)@/.exec(format)
    if(!slot||format.indexOf('#@',slot.index+slot[0].length)>=0)continue
    const rules=group.get(slot[1])
    if(!(rules instanceof Map)||rules.get('NSStringFormatSpecTypeKey')!=='NSStringPluralRuleType')continue
    for(const form of pluralForms){
      const value=rules.get(form)
      if(typeof value==='string')pairs.set('\x1f'+form+'\x1f'+key,format.replace(slot[0],()=>value))
    }
  }
  return pairs
}
export function readStrings(source,name){
  if(name?.endsWith('.stringsdict'))return readPluralStrings(source,name)
  const token=/\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|[=;]/y
  const pairs=new Map()
  let at=0
  function next() {
    while(at<source.length){
      token.lastIndex=at
      const t=token.exec(source)?.[0]
      if(!t) break
      at=token.lastIndex
      if(!/^(?:\s|\/)/.test(t)) return t
    }
  }
  const invalid = ()=> { throw Error('Invalid Localizable.strings in '+name+'. Expected "key" = "text";') }
  for(let key=next();key!=null;key=next()){
    if(key[0]!=='"' || next()!=='=') invalid()
    const text=next()
    if(text?.[0]!=='"' || next()!==';' || pairs.size >= 20000) invalid()
    const k=unquote(key), value=unquote(text)
    if(/[\0\x1d-\x1f]/.test(k) || value.includes('\0')) invalid()
    pairs.set(k,value)
  }
  if(at!==source.length) invalid()
  return pairs
}

export function stringsFile(lang,bytes,path) {
  const encoding = bytes[0]===255 && bytes[1]===254 ? 'utf-16le'
    : bytes[0]===254 && bytes[1]===255 ? 'utf-16be' : 'utf-8'
  const file=path?resource.exec(path)?.[2]:'Localizable.strings'
  if(!file)throw Error('Invalid localization filename.')
  return {name:lang+'.'+file,source:new TextDecoder(encoding,{fatal:true}).decode(bytes)}
}
export function languages(files){
  const byBundle = new Map()
  for(const file of files){
    if(!languageOf(file.name)&&!stringCatalog(file.name)) continue
    const prefix=(file.module?'\x1e'+file.module+'\x1e':'')+catalogPrefix(file.name)
    if(!byBundle.has(prefix))byBundle.set(prefix,[])
    byBundle.get(prefix).push(file)
  }
  const bundles=[...byBundle].map(([prefix,files])=>({
    prefix,
    ...translationTable(files),
  })).sort((a,b)=>Number(!!a.prefix)-Number(!!b.prefix))
  const available=[...new Set(bundles.flatMap(b=>b.available))]
  // A view can use one locale while a sibling keeps the device language.
  // Only send all tables for projects that actually request that ability.
  const explicit=files.some(f=>f.name.endsWith('.swift')&&
    /\bBundle\s*\(\s*path\s*:|\.environment\s*\(\s*\\(?:[\w.]+)?\.locale\b/.test(f.source))
  function table(locale){
    if(!bundles.length)return
    const fields=[]
    if(explicit)fields.push('\x1fscopes',available.join(','))
    let language
    for(const bundle of bundles){
      const {tag,pairs}=bundle.select(locale)
      if(!language || bundle.resolve(locale)&&language.fallback)
        language={tag,fallback:!bundle.resolve(locale)}
      for(const [key,value] of pairs)fields.push(bundle.prefix+key,value)
      if(explicit){
        // Ship each source-language fallback once. Expanding it into
        // every locale could multiply a large sparse catalog many times.
        for(const [lang,table] of bundle.tables){
          const prefix='\x1f'+lang+'\x1f'+bundle.prefix
          for(const [key,value] of table)fields.push(prefix+key,value)
        }
        const fallback=bundle.tables.get(bundle.sourceLanguage)
        if(fallback)for(const [key,value] of fallback)fields.push('\x1f*\x1f'+bundle.prefix+key,value)
      }
    }
    return [language.tag==='Base'?'en':language.tag,...fields].join('\0')
  }
  return {available,table}
}
function translationTable(files){
  const tables=new Map()
  let sourceLanguage
  for(const file of files) {
    if(stringCatalog(file.name)){
      const catalog=readCatalog(file.source)
      sourceLanguage=catalog.sourceLanguage
      for(const [lang,pairs] of catalog.tables)tables.set(lang,pairs)
      continue
    }
    const tag=languageOf(file.name)
    if(tag){
      if(!tables.has(tag))tables.set(tag,new Map())
      const table=tables.get(tag)
      for(const [key,value] of readStrings(file.source,file.name))table.set(key,value)
    }
  }
  const available = [...tables.keys()]
  const canonical = tag=>tag.toLowerCase().replaceAll('_','-')
  function resolve(locale){
    const code=canonical(locale)
    const exact=available.find(tag=>canonical(tag)===code)
    if(exact)return exact
    if(code.startsWith('zh-')){
      const preferred=/^zh-(tw|hk|mo|hant)\b/.test(code)?'zh-hant':'zh-hans'
      const match=available.find(tag=>canonical(tag).startsWith(preferred))
      if(match)return match
    }
    return available.find(tag=>canonical(tag)===code.split('-')[0]) ??
      available.find(tag=>canonical(tag).split('-')[0]===code.split('-')[0])
  }
  function select(locale){
    const tag=resolve(locale)??sourceLanguage??resolve('en')??resolve('Base')??available[0]
    let pairs=tables.get(tag)
    if(sourceLanguage && tag!==sourceLanguage)pairs=new Map([...tables.get(sourceLanguage),...pairs])
    return {tag,pairs}
  }
  return {available,select,resolve,tables,sourceLanguage}
}
