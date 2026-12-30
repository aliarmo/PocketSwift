import {checkoutName,checkoutURL,packageLimit,zipBudget,archiveBudget} from './web/package-pins.js'
import {parseRepository,repositoryURL} from './web/repository.js'
import {createHash} from 'node:crypto'
import {open} from 'node:fs/promises'
import {join} from 'node:path'

// Reuse only the public ZIPs already verified by the opt-in compatibility
// suite. A project cannot add a path or a digest to the trusted catalog.
// Mutable URLs and unlisted revisions always use the anonymous download.
export function verifiedSources(pins,root='.tools/upstream'){
  const allowed=new Map()
  for(const pin of pins)for(const {repo,commit,sha256} of [pin,...pin.dependencies??[]]){
    if(typeof repo==='string'&&/^[a-f0-9]{40}$/.test(commit)&&/^[a-f0-9]{64}$/.test(sha256))
      allowed.set(repo.toLowerCase()+'@'+commit,sha256)
  }
  return async({repo,revision},limit,signal)=>{
    const expected=allowed.get(repo.toLowerCase()+'@'+revision)
    if(!expected)return
    signal?.throwIfAborted()
    let file
    try{
      file=await open(join(root,revision+'.zip'),'r')
      const info=await file.stat()
      if(!info.isFile()||info.size>limit||info.size<4)return
      const data=Buffer.alloc(info.size)
      let offset=0
      while(offset<data.length){
        signal?.throwIfAborted()
        const {bytesRead}=await file.read(data,offset,data.length-offset,offset)
        if(!bytesRead)return
        offset+=bytesRead
      }
      if(createHash('sha256').update(data).digest('hex')===expected)return data
    }catch(error){
      if(signal?.aborted)throw signal.reason
      if(!['ENOENT','EACCES','ENOTDIR','EPERM'].includes(error.code))throw error
    }finally{await file?.close()}
  }
}

// Called only by the explicit public-source CLI option or the editor's
// confirmation dialog. No headers, cookies, saved tokens, Git settings,
// project bytes or arbitrary endpoints are accepted from an imported app.
async function downloadZIP(url,description,limit,{bytes=limit,signal,transport=fetch,verified,onCacheHit}={},pin){
  const tooLarge='ZIP exceeds the remaining budget (up to '+(limit>>20)+' MiB).'
  if(!Number.isSafeInteger(bytes)||bytes<1||bytes>limit)throw Error(tooLarge)
  if(pin&&verified){
    const data=await verified(pin,bytes,signal)
    if(data){onCacheHit?.();return data}
  }
  const timer=AbortSignal.timeout(45000)
  let response
  try{
    response=await transport(url,{
      method:'GET',credentials:'omit',redirect:'error',
      signal:signal?AbortSignal.any([timer,signal]):timer,
      headers:{Accept:'application/zip'},
    })
    if(response.status!==200||!response.body||response.redirected){
      await response.body?.cancel()
      throw Error('Download refused')
    }
    if(Number(response.headers.get('content-length'))>bytes){
      await response.body.cancel()
      throw new RangeError()
    }
    const chunks=[]
    let size=0
    for await(const chunk of response.body){
      size+=chunk.byteLength
      if(size>bytes)throw new RangeError()
      chunks.push(chunk)
    }
    const data=Buffer.concat(chunks,size)
    if(data.length<4||data.readUInt32LE()!==0x04034b50)throw Error('Expected a ZIP')
    return data
  }catch(error){
    if(signal?.aborted)throw signal.reason
    if(error instanceof RangeError)throw Error(tooLarge)
    throw Error('Could not download public sources for '+description+'. Supply the matching source ZIP or open local files only.')
  }
}

export async function packageSource(pin,options){
  return downloadZIP(checkoutURL(pin),pin.repo+' at '+pin.revision,zipBudget,options,pin)
}

export async function repositorySource(input,options){
  const {repo,ref,commit}=parseRepository(input)
  const data=await downloadZIP(repositoryURL(input),repo+' at '+ref,archiveBudget,options,commit?{repo,revision:ref}:null)
  // git archive records the commit in the ZIP end-of-directory comment.
  // An unpinned branch can advance. Retain the exact revision downloaded
  // without making a second API request that could race such a change.
  const end=data.length-22-40
  if(end<4||data.readUInt32LE(end)!==0x06054b50||data.readUInt16LE(end+20)!==40)
    throw Error('Expected a GitHub source ZIP with a complete Git revision.')
  const revision=data.toString('utf8',end+22)
  if(!/^[a-f0-9]{40}$/.test(revision)||commit&&revision!==ref)
    throw Error('GitHub returned a different source revision. Check the commit URL.')
  return {repo,revision,data}
}

export async function fetchPackages(missing,{bytes,remaining}){
  if(missing.length>remaining)throw Error('Use up to '+packageLimit+' public packages.')
  const files=[]
  for(const pin of missing){
    process.stderr.write('Fetching '+checkoutURL(pin)+'\n')
    const data=await packageSource(pin,{bytes})
    bytes-=data.length
    files.push(new File([data],checkoutName(pin)+'.zip'))
  }
  return files
}
