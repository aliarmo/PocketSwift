// Local SwiftUI drops use pointer events. Never serialize an NSItemProvider
// into the browser's drag store, where another app could read it.
export function localDrag(screen,send){
  const controller=new AbortController()
  const on=(target,name,action,passive=true)=>target.addEventListener(name,action,{
    signal:controller.signal,capture:true,passive,
  })
  let drag,suppressed=false,frame
  function notify(el,phase){
    if(!el?.isConnected)return
    const rect=el.getBoundingClientRect()
    send({id:el.nodeID,phase,
      x:(drag.x-rect.left)*el.offsetWidth/(rect.width||1),
      y:(drag.y-rect.top)*el.offsetHeight/(rect.height||1)})
  }
  function mark(target,moving){
    if(drag.target!==target){
      if(drag.target){
        drag.target.removeAttribute('data-drop-hover')
        notify(drag.target,29)
      }
      drag.target=target
      if(target){
        target.setAttribute('data-drop-hover','')
        notify(target,27)
      }
    }else if(target&&moving)notify(target,28)
  }
  function update(moving=true){
    cancelAnimationFrame(frame)
    frame=undefined
    if(!drag?.active)return
    const element=document.elementFromPoint(drag.x,drag.y)
    const local=element && screen.contains(element) && !element.closest('[inert]')
    const target=local && element.closest('[data-effect=localDrop]')
    mark(target&&!(target.sceneFlags&8)?target:null,moving)
    const scroll=local&&element.closest('[data-view=scroll],[data-view=list]')
    if(!scroll)return
    const bounds=scroll.getBoundingClientRect()
    const dy=Math.max(0,drag.y-bounds.bottom+30)-Math.max(0,bounds.top+30-drag.y)
    if(dy){
      const old=scroll.scrollTop
      scroll.scrollTop+=dy*.45
      if(old!==scroll.scrollTop)frame=requestAnimationFrame(()=>update(false))
    }
  }
  function finish(drop){
    if(!drag)return
    cancelAnimationFrame(frame)
    if(drag.active){
      if(drop)update(false)
      if(drop&&drag.target){
        drag.target.removeAttribute('data-drop-hover')
        notify(drag.target,30)
      }else mark(null,false)
      drag.source.removeAttribute('data-lifted')
      notify(drag.source,31)
      suppressed=true
      if(screen.hasPointerCapture(drag.id))screen.releasePointerCapture(drag.id)
    }
    cancelAnimationFrame(frame)
    drag=null
  }
  on(screen,'pointerdown',event=>{
    if(!event.isPrimary||event.button!==0)return
    finish(false)
    suppressed=false
    const source=event.target.closest('[data-effect=localDrag]')
    if(!source||source.sceneFlags&8||event.target.closest('input,select,textarea,[inert]'))return
    drag={source,id:event.pointerId,x:event.clientX,y:event.clientY,start:performance.now()}
  })
  on(screen,'dragstart',event=>{if(drag)event.preventDefault()},false)
  on(screen,'pointermove',event=>{
    if(!drag||drag.id!==event.pointerId)return
    if(!drag.active){
      if(!drag.source.isConnected)return finish(false)
      if(Math.hypot(drag.x-event.clientX,drag.y-event.clientY)<7)return
      // Let an immediate touch swipe scroll normally.
      if(event.pointerType==='touch' && performance.now()-drag.start<260)return finish(false)
      drag.active=true
      drag.source.setAttribute('data-lifted','')
      screen.setPointerCapture(drag.id)
      notify(drag.source,26)
    }
    drag.x=event.clientX
    drag.y=event.clientY
    if(frame==null)frame=requestAnimationFrame(()=>update())
  })
  on(window,'pointerup',event=>{
    if(event.pointerId!==drag?.id)return
    drag.x=event.clientX
    drag.y=event.clientY
    finish(true)
  })
  on(window,'pointercancel',event=>{if(event.pointerId===drag?.id)finish(false)})
  on(window,'blur',event=>{if(event.target===window)finish(false)})
  on(window,'keydown',event=>{if(event.key==='Escape')finish(false)})
  on(screen,'click',event=>{
    if(!suppressed||!event.detail)return
    suppressed=false
    event.preventDefault()
    event.stopImmediatePropagation()
  },false)
  return ()=>{controller.abort();finish(false)}
}
