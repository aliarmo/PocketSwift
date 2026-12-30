// Custom swipe actions are real Swift buttons, including their current model
// bindings. Only onDelete needs a synthesised button. Keep the content mounted.
const presented=new WeakMap()
export function swipeRow(el, id, send) {
  let drag, fallback, suppress=false, shown=0
  const local = target => target.closest('[data-view=swipeRow]')===el
  const action = target => target.closest('[data-effect=rowActions],.delete-action')
  const custom = () => el.deleteTitle?.startsWith('\0')
  const tray = sign => el.querySelector(
    ':scope > [data-effect=rowActions][data-mode='+(sign>0?'leading':'trailing')+']'
  )
  const first = sign => custom()? tray(sign)?.querySelector('button') : fallback
  function width(sign) {
    if (!custom()) return sign<0?84:0
    const count=tray(sign)?.querySelectorAll('button').length||0
    return Math.min(el.clientWidth, count*84)
  }
  function show(amount) {
    if (!custom() && amount<0 && !fallback) {
      fallback=document.createElement('button')
      fallback.textContent=el.deleteTitle
      fallback.className='delete-action'
      fallback.onclick=e=>{
        e.stopPropagation()
        show(0)
        send({id,phase:0})
      }
      el.append(fallback)
    }
    if (!amount && fallback) {
      fallback.remove()
      fallback=undefined
    }
    if(!!amount!==!!shown&&custom()){
      const scope=el.closest('[data-effect=swipeContainer],[data-view=list]')
      if(scope){
        if(amount){
          presented.get(scope)?.()
          presented.set(scope,()=>show(0))
        }else presented.delete(scope)
      }
      if(Number(el.deleteTitle.slice(1))&4)send({id,phase:0,x:amount?1:0})
    }
    shown=amount
    el.style.setProperty('--slide',amount+'px')
    if (amount) el.dataset.reveal=amount>0?'leading':'trailing'
    else delete el.dataset.reveal
  }
  function reveal(e,sign=-1) {
    if(!width(sign)) sign=-sign
    const distance=width(sign)
    if(!distance)return
    e.preventDefault()
    suppress=false
    show(sign*distance)
    first(sign)?.focus({preventScroll:true})
  }
  el.tabIndex=0
  el.setAttribute('aria-keyshortcuts','Delete Shift+F10')
  el.oncontextmenu=e=>{if(local(e.target)&&!e.target.closest('input,textarea'))reveal(e)}
  el.onkeydown=e=>{
    if(!local(e.target)||e.target.closest('input,textarea'))return
    if(e.key==='Escape' && shown){
      e.stopPropagation()
      show(0);el.focus()
    }else if(e.key==='Delete'||(e.shiftKey&&e.key==='F10'))reveal(e)
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight')reveal(e,e.key==='ArrowRight'?1:-1)
  }
  el.addEventListener('click',e=>{
    if(!local(e.target))return
    if(action(e.target)){
      if(e.target.closest('button')) show(0)
      return
    }
    if(suppress || shown){
      e.stopPropagation()
      e.preventDefault()
      if(!suppress)show(0)
      suppress=false
    }
  },true)
  el.onpointerdown=e=>{
    suppress=false
    if(!local(e.target)||!e.isPrimary||e.button||action(e.target)||e.target.closest('select,textarea,input[type=range]'))return
    // A reminder may be an editable field spanning the entire row.
    // Leave text selection alone when the field was already being edited.
    if(e.target.closest('input')===document.activeElement)return
    drag={start:e,initial:shown,amount:shown}
  }
  el.onpointermove=e=>{
    if(drag?.start.pointerId!==e.pointerId)return
    const dx=e.clientX-drag.start.clientX,dy=e.clientY-drag.start.clientY
    if(!suppress){
      if(Math.abs(dy)>Math.max(8,Math.abs(dx))) {drag=null;return}
      if(Math.abs(dx)<8)return
      drag.sign=Math.sign(drag.initial||dx)
      drag.width=width(drag.sign)
      if(!drag.width){drag=null;return}
      drag.scale=el.offsetWidth/Math.max(1,el.getBoundingClientRect().width)
      drag.limit=Math.max(drag.width+28,el.clientWidth*.68)
      if(drag.start.target.matches('input'))drag.start.target.blur()
      el.setPointerCapture(e.pointerId)
      suppress=true
    }
    drag.amount=Math.max(0,(drag.initial+dx*drag.scale)*drag.sign)
    show(drag.sign*Math.min(drag.width,drag.amount))
  }
  el.onpointercancel=el.onpointerup=e=>{
    if(drag?.start.pointerId!==e.pointerId)return
    const {initial,sign,amount,width,limit}=drag
    drag=null
    if(!suppress)return
    const full=custom()&&(Number(el.deleteTitle.slice(1))&(sign>0?1:2))
    if(e.type==='pointercancel'){show(initial);suppress=false}
    else if(full&&amount>=limit)first(sign)?.click()
    else show(amount>32?sign*width:0)
  }
  el.onfocusout=e=>{
    if(!drag && !el.contains(e.relatedTarget))show(0)
  }
}
