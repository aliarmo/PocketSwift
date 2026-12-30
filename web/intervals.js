// One deadline for the visible SwiftUI timer labels and progress bars in
// this preview. Work in seconds since 1970, just like the Swift Date payload.
// Recompute from the clock on wake so a throttled tab never replays ticks.
const pair=n=>String(n).padStart(2,'0')
export function intervalSample(mode,begin,end,down,pause,now){
  const limit=Math.max(begin,Math.min(end,pause,now))
  const dt=down?end-limit:limit-begin
  const running=now<Math.min(end,pause)
  const delay=!running?Infinity:now<begin?begin-now:mode==='bar'?0.05:
    1-((now-begin)%1)
  if(mode==='bar')return {value:Math.max(0,Math.min(1,dt/Math.max(.001,end-begin))),delay}
  const seconds=Math.max(0,down?Math.ceil(dt):Math.floor(dt))
  const hours=mode==='clock'&&seconds>=3600
  const minutes=Math.floor(seconds/60)
  const value=(hours?Math.floor(minutes/60)+':'+pair(minutes%60):minutes)+':'+pair(seconds%60)
  return {value,delay:down&&running&&now>=begin?dt%1||1:delay}
}
export function dateIntervals(){
  const entries=new Map()
  let timer,queued=false,stopped=false
  function refresh(){
    queued=false
    if(stopped)return
    clearTimeout(timer)
    const now=Date.now()/1000
    let next=Infinity
    for(const [el,entry] of entries){
      if(now<entry.due){next=Math.min(next,entry.due);continue}
      const {mode,begin,end,down,pause}=entry
      const {value,delay}=intervalSample(mode,begin,end,down,pause,now)
      const child=el.firstElementChild
      if(child){
        if(mode==='bar'){
          child.max=1
          child.value=value
        }else if(child.textContent!==value)child.textContent=value
      }
      if(!Number.isFinite(delay))entries.delete(el)
      else{
        entry.due=now+Math.min(delay,end-now,pause-now)
        next=Math.min(next,entry.due)
      }
    }
    if(Number.isFinite(next))timer=setTimeout(refresh,Math.min(2147483647,Math.max(1,Math.ceil((next-now)*1000))))
  }
  return {
    set(el,value){
      const [,mode,range]=value.split(' ')
      const [begin,end,down,pause]=range.split(',')
      if(!Number.isFinite(+begin)||!Number.isFinite(+end)||pause&&!Number.isFinite(+pause))return
      entries.set(el,{mode,begin:+begin,end:+end,down:+down===1,pause:pause?+pause:Infinity,due:0})
      if(!queued){queued=true;queueMicrotask(refresh)}
    },
    remove(el){
      if(entries.delete(el)&&!entries.size)clearTimeout(timer)
    },
    stop(){stopped=true;clearTimeout(timer);entries.clear()},
  }
}
