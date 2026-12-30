// Only these public, synthetic datasets may be offered by the editor. Index
// the exact addresses locally, including the query. No app URL is sent to
// the server and no path is derived from an app or a dropped file.
import {readFile} from 'node:fs/promises'
import {parseResponseSet} from './web/response-set.js'

export const responseSamples=Object.entries({
  Atlas:'fictional regions',Books:'book search',
  Countries:'countries',Eclipse:'astronomy photo',Ember:'Hacker News',Forum:'forum',LiveActivity:'delivery',
  Headlines:'headlines',MVVM:'repositories',ModularHub:'catalog',Movies:'movies',Multiverse:'fictional cast',
  Press:'articles',RSS:'news',Recipes:'recipes',
  Space:'space news',Subscriptions:'subscriptions',Transit:'astronomy video',UserSearch:'users',Weather:'weather',Words:'dictionary',
}).map(([id,label])=>({id,label,...(['Eclipse','Transit'].includes(id)?{family:'astronomy'}:{})}))

let index
export function sampleIndex(){
  return index??=Promise.all(responseSamples.map(async sample=>{
    try{
      const data=await readFile(new URL('./docs/'+sample.id+'.responses.json',import.meta.url),'utf8')
      const {addresses,bundleDefaults,redactQueryCredentials}=parseResponseSet(data)
      const preflight=bundleDefaults.map(([name])=>name)
      return {...sample,addresses,...(redactQueryCredentials?{redactQueryCredentials}:{}),...(preflight.length?{preflight}:{})}
    }catch(error){
      if(error.code!=='ENOENT')console.warn('Skipping sample',sample.id,error.message)
    }
  })).then(items=>items.filter(Boolean))
}
