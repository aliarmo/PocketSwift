// A real scroll container handles touch momentum. The selected value changes
// only at rest, so one native fling produces one Swift binding transaction.
const step=36
export function wheelEvents(el,id,send){
  const column=document.createElement('div')
  el.append(column)
  el.setAttribute('role','listbox')
  el.setAttribute('aria-orientation','vertical')
  let timer,drag,skipClick,requested
  const commit = index=>{
    if(el.wheelDisabled || index<0 || index>=column.childElementCount) return
    column.scrollTop=step*index
    if(index===el.selection && requested==null || index===requested) return
    requested=index
    send({id,phase:0,x:index})
  }
  el.alignWheel=(settled=false)=>{
    if(settled) requested=undefined
    if(drag) return
    const offset=Math.max(0,requested??el.selection)*step
    if(column.scrollTop!==offset) column.scrollTop=offset
  }
  el.cancelWheel=()=>clearTimeout(timer)
  el.onkeydown=event=>{
    if(el.wheelDisabled)return
    const current=requested??el.selection
    const index={ArrowUp:current-1,ArrowDown:current+1,Home:0,End:column.childElementCount-1,
      PageUp:current-5,PageDown:current+5}[event.key]
    if(typeof index!=='number')return
    event.preventDefault()
    commit(Math.max(0,Math.min(index,column.childElementCount-1)))
  }
  column.onclick=event=>{
    event.stopPropagation()
    if(skipClick || event.target.parentElement!==column)return
    el.focus({preventScroll:true})
    commit(Number(event.target.dataset.index))
  }
  column.onscroll=()=>{
    clearTimeout(timer)
    if(drag || el.wheelDisabled) return
    const index=Math.round(column.scrollTop/step)
    if(index===(requested??el.selection))return
    timer=setTimeout(()=>{if(el.isConnected && !drag) commit(Math.round(column.scrollTop/step))},110)
  }
  column.onpointerdown=event=>{
    skipClick=false
    if(event.button!==0 || event.pointerType!=='mouse' || el.wheelDisabled)return
    const bounds=column.getBoundingClientRect()
    drag={top:column.scrollTop,y:event.clientY,scale:column.clientHeight/bounds.height}
    clearTimeout(timer)
  }
  column.onpointermove=event=>{
    if(!drag || !event.buttons)return
    const delta=(drag.y-event.clientY)*drag.scale
    if(!skipClick && Math.abs(delta)<4)return
    if(!skipClick) {
      column.setPointerCapture(event.pointerId)
      column.style.scrollSnapType='none'
      skipClick=true
    }
    column.scrollTop=drag.top+delta
  }
  column.onpointerup=column.onlostpointercapture=column.onpointercancel=()=>{
    if(!drag)return
    drag=null
    column.style.scrollSnapType=''
    if(skipClick)commit(Math.round(column.scrollTop/step))
  }
  column.onpointerleave=()=>{if(!skipClick) drag=null}
}
export function wheel(el,value,disabled){
  const [index,label,...items]=value.split('\0')
  const column=el.firstElementChild
  el.tabIndex=disabled?-1:0
  el.wheelDisabled=disabled
  el.setAttribute('aria-label',label)
  el.setAttribute('aria-disabled',String(disabled))
  column.inert=disabled
  el.selection=Number(index)
  el.removeAttribute('aria-activedescendant')
  for(let i=0;i<items.length;i++){
    let option=column.children[i]
    if(!option){
      option=document.createElement('div')
      option.setAttribute('role','option')
      option.dataset.index=i
      option.id='wheel-'+el.nodeID+'-'+i
      column.append(option)
    }
    if(option.textContent!==items[i]){
      option.textContent=items[i]
      option.style.setProperty('--characters',Math.max(1,[...items[i]].length))
    }
    option.setAttribute('aria-selected',String(i===el.selection))
    if(i===el.selection)el.setAttribute('aria-activedescendant',option.id)
  }
  while(column.childElementCount>items.length)column.lastElementChild.remove()
  // During attachment the container may still be in the staging tree.
  if(el.isConnected) el.alignWheel()
}
