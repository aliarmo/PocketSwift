// The Swift worker does not have DOM access. A single small canvas measures
// the same system face used for Canvas labels. Keep a bounded hot cache for
// days of the week, month names and counters drawn on every update.
export function textMetrics(memory){
  const cache=new Map(),decoder=new TextDecoder()
  let context
  const segmenters=new Map()
  function boundaries(pointer,bytes,unit,locale,size,output,capacity){
    if(bytes<1||bytes>4*1024*1024||capacity<=0||capacity>bytes||size<0||size>128||
       ![0,1,4].includes(unit)||typeof Intl.Segmenter!=='function')return -1
    const text=decoder.decode(new Uint8Array(memory(),pointer,bytes))
    const ranges=new Uint32Array(memory(),output,2*capacity)
    const language=size?decoder.decode(new Uint8Array(memory(),locale,size)).split('@')[0].replaceAll('_','-'):undefined
    const granularity=unit===1?'sentence':'word'
    const key=granularity+':'+(language??'')
    let iterator=segmenters.get(key)
    if(!iterator){
      try{iterator=new Intl.Segmenter(language,{granularity})}
      catch{return -1}
      if(segmenters.size>=16)segmenters.clear()
      segmenters.set(key,iterator)
    }
    let n=0
    for(const part of iterator.segment(text)){
      if(!unit&&!part.isWordLike)continue
      if(n===capacity)break
      ranges[2*n]=part.index
      ranges[2*n+1]=part.index+part.segment.length
      n++
    }
    return n
  }
  return {
    boundaries,
    // Write UTF-16 ranges in one pass. A callback across the WASM boundary
    // for every word is prohibitively expensive for a book-length document.
    segments(pointer,bytes,sentence,output,capacity){
      return Math.max(0,boundaries(pointer,bytes,sentence?1:0,0,0,output,capacity))
    },
    width(pointer,bytes,points,weight,mono){
      if(bytes<1||bytes>65536||!Number.isFinite(points)||points<=0)return 0
      const text=decoder.decode(new Uint8Array(memory(),pointer,bytes))
      const style=weight+' '+Math.min(2048,points)+'px '+(mono?'ui-monospace, monospace':'-apple-system, system-ui, sans-serif')
      const key=style+'\0'+text
      if(bytes<192&&cache.has(key))return cache.get(key)
      if(typeof OffscreenCanvas==='undefined')return Array.from(text).length*points*.6
      context??=new OffscreenCanvas(1,1).getContext('2d')
      if(!context)return text.length*points*.6
      if(context.font!==style)context.font=style
      const result=context.measureText(text).width
      if(bytes<192){
        if(cache.size>=1024)cache.delete(cache.keys().next().value)
        cache.set(key,result)
      }
      return result
    }
  }
}
