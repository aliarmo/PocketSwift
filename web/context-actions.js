// Preserve normal taps, keyboard focus and scrolling on the underlying view.
export function contextActions(el,id,send){
  const scope=new AbortController()
  const on=(type,listener,capture=false)=>el.addEventListener(type,listener,{signal:scope.signal,capture})
  let timer,down,opened=-Infinity
  function clear(){
    clearTimeout(timer)
    down=null
  }
  function open(){
    clear()
    if(!el.isConnected || el.closest('[inert]') || el.querySelector('[data-lifted]') || performance.now()-opened<400)return
    opened=performance.now()
    send({id,phase:0})
  }
  on('contextmenu',e=>{
    if(e.defaultPrevented)return
    e.preventDefault()
    open()
  })
  on('keydown',e=>{
    if(e.key!=='ContextMenu' && !(e.shiftKey && e.key==='F10'))return
    e.preventDefault()
    open()
  })
  on('pointerdown',e=>{
    clear()
    if(!e.isPrimary||e.button!==0)return
    opened=-Infinity
    down=e
    timer=setTimeout(open,520)
  })
  on('pointermove',e=>{
    if(down && Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>10)clear()
  })
  for(const type of ['pointerup','pointercancel','pointerleave','lostpointercapture'])on(type,clear)
  on('click',e=>{
    if(opened && performance.now()-opened<1200){
      e.preventDefault()
      e.stopPropagation()
    }
  },true)
  return ()=>{clear();scope.abort()}
}
