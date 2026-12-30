import {reduceMotion} from './motion.js'

export function pager(el,id,send){
  el.setAttribute('role','group')
  el.setAttribute('aria-roledescription','carousel')
  el.setAttribute('aria-label','Pages')
  el.tabIndex=0
  const change=x=>send({id,phase:0,x})
  let drag,dragging=false,blockClick=false
  el.onkeydown=e=>{
    if(e.target!==el)return
    const keys=el.dataset.axis==='v'?['ArrowUp','ArrowDown']:['ArrowLeft','ArrowRight']
    if(keys.includes(e.key)){
      e.preventDefault()
      change(e.key===keys[0]?-1:1)
    }
  }
  el.onpointerdown=e=>{
    if(!e.isPrimary || e.button || e.target.closest('input,select,textarea,[data-view=gesture],[data-view=swipeRow]') ||
      e.target.closest('[data-view=pager]')!==el)return
    // Leave a tap with the button under the pointer. Take ownership only
    // after clear movement in the paging direction.
    blockClick=false
    dragging=false
    drag=e
  }
  el.addEventListener('click',e=>{
    if(blockClick && e.detail){e.preventDefault();e.stopPropagation();blockClick=false}
  },true)
  function distance(e){
    return el.dataset.axis==='v'? e.clientY-drag.clientY:e.clientX-drag.clientX
  }
  el.onpointermove=e=>{
    if(drag?.pointerId===e.pointerId && el.firstElementChild){
      const delta=distance(e)
      if(!dragging){
        const cross=el.dataset.axis==='v'?e.clientX-drag.clientX:e.clientY-drag.clientY
        if(Math.max(Math.abs(delta),Math.abs(cross))<8)return
        if(Math.abs(cross)>Math.abs(delta)){drag=null;return}
        dragging=true
        el.setPointerCapture(e.pointerId)
      }
      const v=delta+'px'
      el.firstElementChild.style.translate=el.dataset.axis==='v'?'0 '+v:v
    }
  }
  el.onpointerleave=e=>{if(!dragging && drag?.pointerId===e.pointerId)drag=null}
  el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>{
    if(drag?.pointerId!==e.pointerId)return
    if(e.type==='lostpointercapture' && e.target!==el)return
    if(!dragging){drag=null;return}
    dragging=false
    blockClick=e.type==='pointerup'
    const delta=distance(e)
    const move=e.type==='pointerup' && Math.abs(delta)>32
    const slide=el.firstElementChild
    if(slide){
      slide.style.translate=''
      const start=move?Math.sign(delta)*-46:delta
      if(!reduceMotion(el))slide.animate({
        translate:[(el.dataset.axis==='v'?'0 ':'')+start+'px','0px'],
        opacity: move?[0.66,1]:[1,1],
      },{duration:190,easing:'ease-out'})
    }
    drag=null
    if(move) change(delta<0?1:-1)
  }
}

export function pageDots(el,value,id,send,disabled){
  const [countText,selectedText,active,idle]=value.split(' ')
  const count=Number(countText),selected=Number(selectedText)
  el.style.setProperty('--page-active',active || '')
  el.style.setProperty('--page-idle',idle || '')
  if(!Number.isSafeInteger(count)||count<0||count>10000) throw Error('Invalid page count.')
  el.setAttribute('role','group')
  el.setAttribute('aria-label','Choose page')
  const first=Math.min(Math.max(0,count-9),Math.max(0,selected-4))
  const length=Math.min(count,9)
  while(el.children.length>length) el.lastChild.remove()
  for(let i=0;i<length;i++){
    const button=el.children[i] || el.appendChild(document.createElement('button'))
    const x=i+first
    button.setAttribute('aria-label','Page '+(x+1)+' of '+count)
    button.setAttribute('aria-current',String(x===selected))
    button.disabled=disabled
    button.onclick=()=>send({id,phase:0,x})
  }
}
// The leading edge stays usable even with a hidden navigation bar. Do
// not compete with form controls, child gestures or a nested navigation.
export function navigationEdge(el,send) {
  let drag,blockClick=false
  const interactive='input,select,textarea,button,[data-view=gesture],[data-view=pager],[data-view=swipeRow]'
  el.addEventListener('pointerdown',event=>{
    blockClick=false
    if(!event.isPrimary||event.button||drag?.active)return
    drag=null
    if(event.target.closest(interactive)||event.target.closest('[data-view=sheet]')!==el.closest('[data-view=sheet]'))return
    const page=event.target.closest('[data-view=page]')
    if(!page||page!==el.lastElementChild||!page.hasAttribute('data-pushed'))return
    const rect=page.getBoundingClientRect()
    const side=page.matches(':dir(rtl)')?-1:1
    const edge=side===1?event.clientX-rect.left:rect.right-event.clientX
    const scale=rect.width/Math.max(1,page.offsetWidth)
    if(edge<0||edge>22*scale)return
    drag={page,side,x:event.clientX,y:event.clientY,width:rect.width,scale,id:event.pointerId,active:false}
  })
  el.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId)return
    const {page,side,x,y,scale}=drag
    const dx=side*(event.clientX-x)
    if(!drag.active){
      if(dx<0||Math.abs(event.clientY-y)>Math.max(7*scale,dx)){drag=null;return}
      if(dx<7*scale)return
      if(!el.isConnected)return
      el.setPointerCapture(event.pointerId)
      drag.active=true
    }
    page.style.translate=side*Math.max(0,dx)/scale+'px 0'
  })
  function finish(event){
    if(!drag||drag.id!==event.pointerId)return
    const {page,side,x,width,scale,active}=drag
    drag=null
    if(!active)return
    blockClick=true
    page.style.translate=''
    if(event.type==='pointerup'&&page===el.lastElementChild&&
       (event.clientX-x)*side>=Math.min(width*.3,108*scale)){
      send({id:page.nodeID,phase:0})
    }
  }
  el.addEventListener('pointerleave',event=>{if(!drag?.active)finish(event)})
  for(const name of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(name,finish)
  el.addEventListener('click',event=>{
    if(blockClick&&event.detail){
      event.preventDefault()
      event.stopPropagation()
      blockClick=false
    }
  },true)
}

