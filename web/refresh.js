// Let normal scrolling and horizontal row actions win until a deliberate
// downward drag starts at the top of this list. The Swift action owns the
// lifetime of the refresh, including cancellation on disappearance.
export function refreshControl(el,id,send){
  const controller=new AbortController()
  const on=(name,fn,capture=false)=>el.addEventListener(name,fn,{capture,signal:controller.signal})
  let drag,blockClick=false
  const fire=()=>{
    if(el.dataset.mode!=='busy' && !el.closest('[inert]'))send({id,phase:0})
  }
  el.tabIndex=0
  el.setAttribute('role','group')
  el.setAttribute('aria-keyshortcuts','Enter')
  el.setAttribute('aria-label','Refresh')
  on('keydown',event=>{
    if(event.target!==el||event.key!=='Enter'||event.repeat)return
    event.preventDefault()
    fire()
  })
  on('pointerdown',e=>{
    blockClick=false
    if(!e.isPrimary||e.button||el.dataset.mode==='busy'||e.target.closest('[data-effect=refresh]')!==el||
      e.target.closest('input,textarea,select,[data-view=slider]'))return
    const list=e.target.closest('[data-view=list],[data-view=scroll]')
    if(!list || !el.contains(list) || list.scrollTop>0)return
    drag={x:e.clientX,y:e.clientY,id:e.pointerId,list,distance:0}
  })
  on('pointermove',e=>{
    if(drag?.id!==e.pointerId)return
    const dx=Math.abs(e.clientX-drag.x),dy=e.clientY-drag.y
    if(!drag.distance){
      if(dx<7&&Math.abs(dy)<7)return
      if(drag.list.scrollTop>0 || dy<=dx||e.defaultPrevented){drag=null;return}
      el.setPointerCapture(e.pointerId)
      blockClick=true
    }
    e.preventDefault()
    drag.distance=Math.max(0,dy)
    el.dataset.pull=drag.distance>=62?'release':'pull'
  })
  function finish(e){
    if(drag?.id!==e.pointerId)return
    const reload=e.type==='pointerup' && drag.distance>=62
    delete el.dataset.pull
    drag=null
    if(reload)fire()
  }
  on('pointerup',finish)
  on('pointercancel',finish)
  on('lostpointercapture',finish)
  on('click',e=>{
    if(blockClick&&e.detail){blockClick=false;e.preventDefault();e.stopPropagation()}
  },true)
  return ()=>{
    controller.abort()
    delete el.dataset.pull
    for(const name of ['aria-keyshortcuts','aria-label','aria-busy','role','tabindex'])el.removeAttribute(name)
  }
}
