// User-selected fixtures live only for the current worker. The response map
// has no wildcards, filesystem references, executable code or network mode.
import {launchValues} from './launch-values.js'
import {mediaBytes} from './media.js'
export const responseLimit=2*1024*1024
export const responseSetLimit=8*1024*1024
const encoder=new TextEncoder()
const record=value=>value && typeof value==='object' && !Array.isArray(value)

// Preview-only string dictionaries, never a path supplied to the host.
// Generate our own XML with no declarations, entities or file references.
const escapeXML=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function defaults(items,unmatched){
  if(items===undefined)return []
  if(!record(items)||unmatched!=='offline'||Object.keys(items).length>8)
    throw Error('Preview defaults require offline mode and at most eight property lists.')
  return Object.entries(items).map(([name,values])=>{
    if(!/^[a-z0-9][a-z0-9_-]{0,62}\.plist$/i.test(name)||/^(?:Info|PocketActivities)\.plist$/i.test(name)||
      !record(values)||Object.keys(values).length>32)
      throw Error('Use a plain property list filename and a small string dictionary.')
    const pairs=Object.entries(values).map(([key,value])=>{
      if(!/^[\w.-]{1,64}$/.test(key)||typeof value!=='string'||value.length>512||/[\x00-\x1f]/.test(value))
        throw Error('Preview defaults can only contain short string values.')
      return '<key>'+key+'</key><string>'+escapeXML(value)+'</string>'
    })
    return [name,'<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>'+pairs.join('')+'</dict></plist>']
  })
}
// Keep query order, duplicate keys and escaping (including + vs %20) intact.
// Only named credentials can vary, and only in an explicitly offline fixture.
const privateParameter=/^(?:app[-_]?(?:id|key|secret)|api[-_]?(?:key|token)|(?:access|refresh|auth|id|bearer)[-_]?token|token|password|passcode|secret|key|client[-_]?(?:id|secret)|signature|authorization|x-amz-(?:credential|security-token|signature))$/i
export function redactedAddress(url){
  const href=url.href
  if(!url.search)return href
  const start=href.indexOf('?')+1
  const query=url.search.slice(1).split('&').map(field=>{
    const equals=field.indexOf('=')
    if(equals<0)return field
    const key=field.slice(0,equals)
    try{if(privateParameter.test(decodeURIComponent(key)))return key+'=REDACTED'}catch{}
    return field
  })
  return href.slice(0,start)+query.join('&')+href.slice(start+url.search.length-1)
}
export function parseResponseSet(source,files){
  if(typeof source!=='string' || source.length>responseSetLimit || encoder.encode(source).length>responseSetLimit)
    throw Error('Response sets must be 8 MiB or smaller.')
  let manifest
  try{manifest=JSON.parse(source)}catch{throw Error('Choose a valid response set JSON file.')}
  if(!record(manifest)||manifest.version!==1||!record(manifest.responses))
    throw Error('Expected version 1 with a responses object keyed by full URLs.')
  const {unmatched='prompt',redactQueryCredentials=false}=manifest
  if(typeof redactQueryCredentials!=='boolean'||redactQueryCredentials&&unmatched!=='offline')
    throw Error('Query credential placeholders require offline mode and a boolean setting.')
  if(!['prompt','offline'].includes(unmatched))throw Error('Use prompt or offline for unmatched URLs.')
  const entries=Object.entries(manifest.responses)
  const launch=launchValues(manifest.previewLaunch)
  if(launch&&unmatched!=='offline')throw Error('Preview launch settings require offline mode.')
  if((!entries.length&&!launch)||entries.length>128)throw Error('A response set must contain 1–128 URLs.')
  const responses=new Map()
  const byName=new Map()
  const match=url=>redactQueryCredentials?redactedAddress(url):url.href
  let total=0
  for(const [address,item] of entries){
    let url
    try{url=new URL(address)}catch{throw Error('Each response needs a full HTTP or HTTPS URL.')}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||address.length>8192)
      throw Error('Use HTTP or HTTPS URLs without credentials.')
    if(match(url)!==url.href)throw Error('Use REDACTED for every query credential in this offline set.')
    if(responses.has(url.href))throw Error('Two responses refer to the same URL.')
    if(!record(item))throw Error('Each URL must map to a response object.')
    const {status=200}=item
    if(!Number.isInteger(status)||status<100||status>599)throw Error('Expected an HTTP status between 100 and 599.')
    const keys=['json','text','base64','image'].filter(key=>Object.hasOwn(item,key))
    if(keys.length!==1||keys[0]!=='json'&&typeof item[keys[0]]!=='string')
      throw Error('Each response needs exactly one body using json, text, base64 or image.')
    let bytes
    if(keys[0]==='image'){
      const name=item.image
      if(unmatched!=='offline'||!/^[^./\\\x00-\x1f][^/\\\x00-\x1f]{0,230}\.(?:png|jpe?g)$/i.test(name))
        throw Error('Image responses require offline mode and a plain JPEG or PNG filename.')
      // Indexing a sample needs its addresses only. A live set always
      // resolves names strictly inside the current app's imported resources.
      if(files===undefined){responses.set(url.href,{status:0});continue}
      if(!byName.has(name)){
        const found=files.filter(file=>!file.module&&file.name===name)
        if(found.length!==1||typeof found[0].source!=='string')throw Error('Expected one app image named '+name+'.')
        const {source}=found[0]
        if(source.length>Math.ceil(responseLimit/3)*4)throw Error('Each response must be 2 MiB or smaller.')
        try{byName.set(name,{source,bytes:mediaBytes(source)})}catch{throw Error('Invalid bundled image data.')}
      }
      bytes=byName.get(name).bytes
    }else if(keys[0]==='base64'){
      try{bytes=Uint8Array.from(atob(item.base64),c=>c.charCodeAt(0))}
      catch{throw Error('Invalid base64 response.')}
    }else bytes=encoder.encode(keys[0]==='text'?item.text:JSON.stringify(item.json))
    if(bytes.length>responseLimit)throw Error('Each response must be 2 MiB or smaller.')
    total+=bytes.length
    if(total>responseSetLimit)throw Error('Decoded responses must total at most 8 MiB.')
    responses.set(url.href,{status,bytes})
  }
  return {
    count:responses.size,
    redactQueryCredentials,
    images:Array.from(byName,([name,{source}])=>({name,source})),
    bundleDefaults:defaults(manifest.previewDefaults,unmatched),
    launch,
    addresses:[...responses.keys()],
    has:url=>responses.has(match(url)),
    read(url){
      const item=responses.get(match(url))
      // The worker takes ownership of the returned buffer. A second
      // request for the same URL must receive a fresh, non-detached copy.
      if(item)return item.bytes?{status:item.status,bytes:item.bytes.slice()}:{status:0}
      if(unmatched==='offline')return {status:0}
    },
  }
}
