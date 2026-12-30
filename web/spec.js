/*! yaml (ISC)
Copyright Eemeli Aro <eemeli@gmail.com>

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
*/
import {targetInfo} from './info.js'
// Build a passive, bounded target list for projects that check in an
// XcodeGen spec instead of an .xcodeproj. Load the YAML parser only when
// such a file is actually selected. No includes, presets or scripts run.
import {parseDocument} from 'yaml'

function array(value){
  return Array.isArray(value)?value:typeof value==='string'?[value]:[]
}
const destination=/^(iOS|macOS|tvOS|watchOS|visionOS|macCatalyst)$/
function forIOS(item){
  const filters=array(item?.destinationFilters)
  return !filters.length||filters.includes('iOS')
}
function inferIOS(path){
  const parts=path.split('/')
  const file=parts.pop()
  const suffix=/_([^_.]+)\.swift$/.exec(file)?.[1]
  if(suffix&&destination.test(suffix))return suffix==='iOS'
  const folder=parts.reverse().find(name=>destination.test(name))
  return !folder||folder==='iOS'
}
function deployment(setting){
  if(typeof setting!=='string'||!/^[1-9]\d(?:\.\d{1,2}){0,2}$/.test(setting)||parseFloat(setting)<=17)return
  return setting.includes('.')?setting:setting+'.0'
}
function version(options){
  const value=options?.deploymentTarget
  return deployment(value?.iOS??value)
}
function filters(list){
  return array(list).map(item=>{
    if(typeof item!=='string'||item.length>400)throw Error('Expected a literal XcodeGen path pattern.')
    const recursive=item.startsWith('**/')
    const path=recursive?item.slice(3):item
    const prefix=path.replace(/\/\*\*(?:\/\*)?$/,'')
    if(!recursive && !/[*?[\]]/.test(prefix))return value=>value===prefix||value.startsWith(prefix+'/')
    // Match common filename globs without compiling user-provided regexes.
    const parts=path.split('*')
    if(parts.length>2 || /[?[\]]/.test(path))throw Error('Unsupported XcodeGen path pattern: '+item)
    return value=>{
      const text=recursive?value.slice(value.lastIndexOf('/')+1):value
      if(parts.length===1)return text===path
      return text.startsWith(parts[0])&&text.endsWith(parts[1])&&text.length>=parts[0].length+parts[1].length
    }
  })
}

export function specTargets(path,source,relative){
  if(!/^targets\s*:/m.test(source))return []
  if(source.length>512*1024)throw Error('The XcodeGen spec exceeds 512 KiB.')
  const doc=parseDocument(source,{schema:'failsafe',resolveKnownTags:false,prettyErrors:false,logLevel:'silent'})
  if(doc.errors.length||doc.warnings.length)throw Error('Select a project.yml with plain YAML targets or the generated Xcode project.')
  const spec=doc.toJS({maxAliasCount:0})
  if(!spec?.targets||typeof spec.targets!=='object')return []
  const root=path.split('/').slice(0,-1).join('/')
  const options=spec.options
  const targets=[]
  let count=0
  for(const [name,target] of Object.entries(spec.targets)){
    if(target?.type!=='application'||!array(target.supportedDestinations??target.platform).includes('iOS'))continue
    const sources=[]
    for(const item of [...array(target.sources),...array(target.resources)]){
      const ref=typeof item==='string'?{path:item}:item
      if(!ref?.path||ref.buildPhase==='none'||ref.type==='generated'||!forIOS(ref))continue
      const infer=!array(ref.destinationFilters).length&&/^(true|yes)$/i.test(String(ref.inferDestinationFiltersByPath))
      if(typeof ref.path!=='string'||ref.path.includes('$')||ref.path.includes('*'))throw Error('Select literal source paths in project.yml.')
      const base=relative(root,ref.path)
      if(base==null)throw Error('The XcodeGen source path must be relative to the selected project.')
      const exclude=filters(ref.excludes),include=filters(ref.includes)
      count+=1+exclude.length+include.length
      if(count>512)throw Error('Too many XcodeGen source declarations.')
      sources.push(file=>{
        if(base && file!==base && !file.startsWith(base+'/'))return false
        if(infer&&!inferIOS(root?file.slice(root.length+1):file))return false
        const tail=base?file.slice(base.length+1):file
        return (!include.length||include.some(test=>test(tail)))&&!exclude.some(test=>test(tail))
      })
    }
    if(!sources.length)continue
    const products=[],remotes=[]
    for(const item of array(target.dependencies)){
      if(typeof item?.package!=='string'||!forIOS(item)||item.platformFilter==='macOS')continue
      const folder=spec.packages?.[item.package]?.path
      const url=spec.packages?.[item.package]?.url
      if(typeof url==='string')for(const product of array(item.products??item.product??item.package)){
        if(typeof product==='string')remotes.push({product,url})
      }
      if(typeof folder!=='string')continue
      const base=relative(root,folder)
      if(base!=null)for(const name of array(item.products??item.product??item.package)){
        if(typeof name==='string')products.push({name,roots:[base]})
      }
    }
    const settings={...spec.settings,...spec.settings?.base,...spec.settings?.configs?.Debug,
      ...target.settings,...target.settings?.base,...target.settings?.configs?.Debug}
    const minimumIOS=version(target)??deployment(settings.IPHONEOS_DEPLOYMENT_TARGET)??version(options)
    const info=targetInfo(name,settings)
    const mainActor=settings.SWIFT_DEFAULT_ACTOR_ISOLATION==='MainActor'
    const swift6=/^6(?:\.0)?$/.test(settings.SWIFT_VERSION)
    targets.push({name,project:path.split('/').at(-1),includes:file=>sources.some(test=>test(file)),minimumIOS,mainActor,swift6,info,products,remotes,lockfile:relative(root,'Package.resolved')})
    if(targets.length>64)throw Error('Too many XcodeGen app targets.')
  }
  if(!targets.length && Object.values(spec.targets).some(t=>t?.type==='application')){
    throw Error('Select declared iOS source folders or a generated .xcodeproj with the application sources.')
  }
  return targets
}
