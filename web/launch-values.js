// These are inputs to the isolated WASI process, never to the compiler,
// shell, native simulator, or the process hosting the editor.
export function demoKey(key){
  return typeof key==='string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(key) &&
    /(?:^|_)(?:DEMO|PREVIEW|UITESTS?|UI_TESTS?|MOCK|FIXTURES?|SCREENSHOT|SCENARIO)(?:_|$)/.test(key) &&
    !/^(?:POCKET_|DYLD_|LD_|SWIFT_|LLVM_|MALLOC_|WASI_|XCTest)|TOKEN|SECRET|PASSWORD|CREDENTIAL|API_?KEY|PRIVATE_KEY/.test(key)
}
export function launchValues(input){
  if(input==null)return
  const {environment={},arguments:args=[],url=''}=input
  if(!input || typeof input!=='object' || Array.isArray(input) ||
    Object.keys(input).some(k=>!['environment','arguments','url'].includes(k)) ||
    !environment || typeof environment!=='object'||Array.isArray(environment)||
    !Array.isArray(args)||args.length>24||Object.keys(environment).length>16)
    throw Error('Use up to 16 demo settings and 24 launch arguments.')
  const entries=Object.entries(environment)
  for(const [key,value] of entries){
    if(!demoKey(key)||typeof value!=='string'||value.length>128||/[\x00-\x1f\x7f]/.test(value))
      throw Error('Use short, non-secret demo or preview environment values.')
  }
  if(args.some(v=>typeof v!=='string'||!/^[-\w.]{1,80}$/.test(v)))
    throw Error('Use single test flags without spaces or special characters.')
  if(typeof url!=='string'||url.length>1024||/[\x00-\x20\x7f]/.test(url))
    throw Error('Use a short test URL without spaces.')
  if(url){
    let item
    try{item=new URL(url)}catch{}
    if(!item||!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)||item.username||item.password||
      /^(file|javascript|data|blob|about|app-settings|vbscript):$/i.test(item.protocol))
      throw Error('Use a test link such as sample://library/3 without a username or password.')
  }
  if(entries.length||args.length||url)return {environment,arguments:args,url}
}
export function launchProcess(input){
  const data=launchValues(input)
  const variables=Object.entries(data?.environment??{}).map(([k,v])=>k+'='+v)
  if(data?.url)variables.push('POCKET_PREVIEW_URL='+data.url)
  return {variables,argv:['PocketSwift',...(data?.arguments??[])]}
}
