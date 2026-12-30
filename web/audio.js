// Schedule against AudioContext time, independent of animation frames. The
// worker uses its own performance.timeOrigin, so messages carry absolute
// monotonic timestamps. Cache entries are evicted by the worker in order.
export function audioPlayback(screen){
  const buffers=new Map(),sources=new Set()
  let context,anchor,stopped=false
  function resume(){
    if(context?.state==='suspended')context.resume().catch(()=>{})
  }
  function remove(item){
    if(!sources.delete(item))return
    item.source.onended=null
    item.source.disconnect()
    item.gain.disconnect()
  }
  function cancel(node){
    for(const item of sources){
      if(node!==undefined && item.node!==node)continue
      item.source.stop()
      remove(item)
    }
  }
  function ensureContext(){
    if(context)return true
    const Audio=globalThis.AudioContext??globalThis.webkitAudioContext
    if(!Audio)return false
    context=new Audio({latencyHint:'interactive'})
    context.onstatechange=()=>{anchor=undefined}
    screen.addEventListener('pointerdown',resume,true)
    screen.addEventListener('keydown',resume,true)
    return true
  }
  function play(command){
    const {node,version,samples,frames,channels,rate,options,at}=command
    if(command.cancel){cancel(node);return}
    if(!ensureContext())return
    if(options&2)cancel(node)
    if(command.evict)for(const key of command.evict)buffers.delete(key)
    let buffer=buffers.get(version)
    if(samples){
      buffer=context.createBuffer(channels,frames,rate)
      for(let c=0;c<channels;c++)buffer.copyToChannel(samples.subarray(c*frames,(c+1)*frames),c)
      if(!command.temporary)buffers.set(version,buffer)
    }
    if(!buffer || sources.size>=128)return
    const now=context.currentTime
    const epoch=performance.timeOrigin+performance.now()
    const sample=now-epoch/1000
    if(anchor==null||Math.abs(sample-anchor)>.05)anchor=sample
    const planned=at/1000+anchor
    // Discard stale look-ahead events when returning from a suspended tab.
    if(planned<now-.35 || planned>now+120)return
    const source=context.createBufferSource(),gain=context.createGain()
    source.buffer=buffer
    source.loop=!!(options&1)
    gain.gain.value=Math.min(1,Math.max(0,command.gain))
    source.connect(gain)
    gain.connect(context.destination)
    const item={node,source,gain}
    source.onended=()=>remove(item)
    sources.add(item)
    try{source.start(Math.max(now,planned))}catch(error){remove(item);throw error}
  }
  return {
    schedule(batch){
      if(stopped)return
      for(const command of batch){
        try{play(command)}catch(error){console.warn('Audio unavailable:',error.message)}
      }
    },
    stop(){
      stopped=true
      cancel()
      screen.removeEventListener('pointerdown',resume,true)
      screen.removeEventListener('keydown',resume,true)
      buffers.clear()
      if(context){
        context.onstatechange=null
        context.close().catch(()=>{})
        context=undefined
      }
    }
  }
}
