import {sha256} from '@noble/hashes/sha2.js'
import {sha1} from '@noble/hashes/legacy.js'
import {hmac} from '@noble/hashes/hmac.js'

// Per worker. The Swift reference owner releases the incremental state.
// Input views are valid only for the duration of an individual library call.
export function digestBridge(memory){
  const pending=new Map()
  let next=0
  const bytes=(ptr,size)=>new Uint8Array(memory(),ptr,size)
  const write=(address,data)=>bytes(address,data.length).set(data)
  const oneShot=hash=>(address,count,output)=>write(output,hash(bytes(address,count)))
  return {
    sha256:oneShot(sha256),
    sha1:oneShot(sha1),
    hmac256(address,count,key,length,output){
      write(output,hmac(sha256,bytes(key,length),bytes(address,count)))
    },
    create(source){
      if(pending.size>=4096)throw Error('Too many open digest contexts.')
      const context=source?pending.get(source).clone():sha256.create()
      pending.set(++next,context)
      return next
    },
    release(handle){
      pending.get(handle)?.destroy()
      pending.delete(handle)
    },
    update(handle,address,count){pending.get(handle).update(bytes(address,count))},
    finalize(handle,output){write(output,pending.get(handle).clone().digest())}
  }
}
