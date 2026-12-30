// Keep just the display strings a view can read from Bundle.main. Never
// forward build expressions, arguments, entitlements or signing identities.
const label=/^[\p{L}\p{M}\p{N}\p{Extended_Pictographic} ._+&’'(),:@\-]{1,100}$/u
const version=/^\d{1,8}(?:\.\d{1,8}){0,2}$/
const keys=new Map([
  ['CFBundleName',['INFOPLIST_KEY_CFBundleName',label]],
  ['CFBundleDisplayName',['INFOPLIST_KEY_CFBundleDisplayName',label]],
  ['CFBundleShortVersionString',['MARKETING_VERSION',version]],
  ['CFBundleVersion',['CURRENT_PROJECT_VERSION',version]],
])
function valid(key,value) {
  return typeof value==='string' && !!keys.get(key)?.[1].test(value) && !!value.trim()
}
export function targetInfo(target,settings={}) {
  const info={}
  for(const [name,[setting]] of keys){
    let value=settings[setting]
    if(typeof value==='number')value=String(value)
    if(value==='$(PRODUCT_NAME)')value=settings.PRODUCT_NAME??target
    if(value==='$(TARGET_NAME)')value=target
    if(valid(name,value))info[name]=value
  }
  if(!Object.keys(info).length)return
  if(!info.CFBundleName){
    const name=valid('CFBundleName',settings.PRODUCT_NAME)?settings.PRODUCT_NAME:target
    if(valid('CFBundleName',name))info.CFBundleName=name
  }
  return info
}
export function validateInfo(info){
  if(!info||typeof info!=='object'||Array.isArray(info)||Object.entries(info).some(([key,value])=>!valid(key,value)))
    throw Error('Expected literal app names and numeric bundle versions.')
}
export function appInfo(files) {
  const info=files.find(f=>f.info)?.info
  if(info)validateInfo(info)
  return info
}
export function infoSettings(files) {
  return Object.entries(appInfo(files)??{}).map(([key,value])=>' '+keys.get(key)[0]+' = "'+value+'";').join('')
}
export function infoDictionary(files) {
  const pairs=Object.entries(appInfo(files)??{}).map(([key,value])=>'"'+key+'":"'+value+'"')
  return pairs.length?'['+pairs.join(',')+']':'nil'
}
export function infoPlist(plist,files){
  for(const [key,value] of Object.entries(appInfo(files)??{})){
    const field=new RegExp('(<key>'+key+'</key>\\s*<string>)[^<]*(</string>)')
    plist=plist.replace(field,(_,before,after)=>before+value.replaceAll('&','&amp;')+after)
  }
  return plist
}
