// WAV decoding lives in the Rust scene worker. PCM crosses into the audio
// context once per version of a Swift buffer, outside the DOM scene patch.
const maxBytes=12*1024*1024
const maxBatch=32*1024*1024

export function audioBuffers(memory,scene){
  const versions=new Map()
  let total=0,bytes=0,pending=[]
  function wave(address,length,start,count,out,stride,info){
    const rust=scene(),pointer=rust.wave_reserve(length)
    if(!pointer)return 0
    new Uint8Array(rust.memory.buffer,pointer,length).set(new Uint8Array(memory(),address,length))
    const header=rust.wave_decode(start,count)
    if(!header)return 0
    const meta=new Uint32Array(rust.memory.buffer,header,4)
    const [,channels,,frames]=meta
    new Uint32Array(memory(),info,4).set(meta)
    if(!frames)return 1
    if(!out || frames>stride)return 0
    const pcm=rust.wave_pcm()
    for(let i=0;i<channels;i++)
      new Float32Array(memory(),out+4*i*stride,frames).set(new Float32Array(rust.memory.buffer,pcm+4*i*frames,frames))
    return 1
  }
  function schedule(node,version,address,frames,stride,channels,rate,time,gain,options){
    if(frames<1 || frames>stride || channels<1 || channels>8 || rate<1 || rate>384000 ||
       !Number.isFinite(time+gain+rate) || pending.length>=256)return
    const size=4*frames*channels
    const command={node,version,frames,channels,rate,at:performance.timeOrigin+1000*time,gain,options}
    if(versions.has(version)){
      versions.delete(version)
      versions.set(version,size)
    }else{
      if(size>maxBatch-bytes)return
      bytes+=size
      const samples=new Float32Array(frames*channels)
      for(let i=0;i<channels;i++)
        samples.set(new Float32Array(memory(),address+4*i*stride,frames),i*frames)
      command.samples=samples
      if(size<=maxBytes){
        while(total>maxBytes-size || versions.size>=128){
          const first=versions.keys().next().value
          total-=versions.get(first)
          versions.delete(first)
          ;(command.evict??=[]).push(first)
        }
        versions.set(version,size)
        total+=size
      }else command.temporary=true
    }
    pending.push(command)
  }
  return {
    imports:{wave,schedule,cancel(node){
      if(pending.length<512)pending.push({node,cancel:true})
    }},
    take(transfer){
      if(!pending.length)return
      for(const event of pending)if(event.samples)transfer.push(event.samples.buffer)
      const batch=pending
      pending=[]
      bytes=0
      return batch
    }
  }
}
