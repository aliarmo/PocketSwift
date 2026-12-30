// Listen on this preview only. An editor keystroke, a hidden navigation
// destination or a disabled control must never trigger an app command.
const special=new Map([
  [27,'Escape'],[13,'Enter'],[9,'Tab'],[8,'Backspace'],[127,'Delete'],
  [0xf700,'ArrowUp'],[0xf701,'ArrowDown'],[0xf702,'ArrowLeft'],[0xf703,'ArrowRight']
])
export function setShortcut(el,modifiers,code){
  delete el.shortcut
  el.removeAttribute('aria-keyshortcuts')
  if(!Number.isInteger(code)||code<1||code>0x10ffff)return
  const key=special.get(code)??String.fromCodePoint(code)
  const names=['Meta','Shift','Alt','Control'].filter((_,i)=>modifiers&(1<<i))
  el.setAttribute('aria-keyshortcuts',[...names,key===' '?'Space':key].join('+'))
  el.shortcut={key:key.toLowerCase(),modifiers}
}
export function appShortcut(event,send){
  if(event.defaultPrevented||event.isComposing||event.repeat||!event.key)return
  const mods=Number(event.metaKey)+2*event.shiftKey+4*event.altKey+8*event.ctrlKey
  const key=event.key.toLowerCase()
  if(!(mods&13)){
    if(event.target.closest('input,textarea,select,[contenteditable=true]')&&!['escape','enter'].includes(key))return
    if(key==='enter'&&event.target.closest('textarea,button,select,[contenteditable=true]'))return
    if(key===' '&&event.target.closest('button'))return
    if(key==='tab')return
  }
  const screen=event.currentTarget
  // Prefer the innermost focus ancestor. A tutorial or a modal overlay can
  // also listen before its first control takes focus. Swift bubbles .ignored.
  if(!mods&&send){
    let active
    for(const wrapper of screen.querySelectorAll('[data-effect="keyPress"]')){
      if(wrapper.shortcut?.key!==key||wrapper.closest('[inert],[hidden]'))continue
      if(!wrapper.getClientRects().length && !wrapper.firstElementChild?.getClientRects().length)continue
      if(active?.contains(event.target)&&!wrapper.contains(event.target))continue
      active=wrapper
    }
    if(active){
      event.preventDefault()
      event.stopPropagation()
      send({id:active.nodeID,phase:0})
      return
    }
  }
  for(const wrapper of screen.querySelectorAll('[data-effect="shortcut"]')){
    const intent=wrapper.shortcut
    if(!intent||intent.key!==key||(intent.modifiers&15)!==mods||wrapper.closest('[inert],[hidden]'))continue
    if(intent.modifiers&16 && !event.getModifierState('CapsLock'))continue
    if(intent.modifiers&32 && event.location!==3)continue
    const button=wrapper.querySelector('button:enabled')
    if(!button||(!button.getClientRects().length&&!wrapper.closest('[data-effect="commands"]')))continue
    event.preventDefault()
    event.stopPropagation()
    button.click()
    return
  }
}
