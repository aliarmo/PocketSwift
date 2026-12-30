// Device-local overlays. Anchor a menu in logical points so that a scaled,
// scrolled, rotated or paired phone still uses the same Swift hit targets.
function alignPanel(screen, panel, trigger) {
  if (!panel.isConnected || !trigger?.isConnected) return
  const bounds = screen.getBoundingClientRect()
  const scale = bounds.width / screen.offsetWidth
  if (!scale) return
  const rect = trigger.getBoundingClientRect()
  const safe = getComputedStyle(screen)
  const top = parseFloat(safe.paddingTop)
  const bottom = screen.clientHeight - parseFloat(safe.paddingBottom) - 4
  const width = panel.offsetWidth
  const height = panel.offsetHeight
  const rtl=trigger.matches(':dir(rtl)')
  const point=panel.popoverPoint?.every(Number.isFinite)?panel.popoverPoint:null
  // SwiftUI uses unit coordinates within the attachment view. Keep even
  // outlying anchors inside the device once the panel's size is known.
  const unit=n=>Math.max(0,Math.min(1,n))
  const centerX=(rect.left+rect.width*(point?unit(rtl?1-point[0]:point[0]):.5)-bounds.left)/scale
  const centerY=(rect.top+rect.height*(point?unit(point[1]):.5)-bounds.top)/scale
  let x=centerX-width/2
  const dialog = panel.dataset.presentation === 'confirmation'
  const bar = !dialog && !panel.popoverEdge && trigger.closest('[data-view=toolbar]')
  const gap = bar ? 0 : dialog ? 12 : 6
  const below = (point?centerY:((bar ? rect.top : rect.bottom) - bounds.top) / scale) + gap
  const above = (point?centerY:((bar ? rect.bottom : rect.top) - bounds.top) / scale) - height - gap
  const preferAbove=dialog||panel.popoverEdge==='bottom'
  let y = (preferAbove && above >= top) || (below + height > bottom && above >= top) ? above : below
  const edge = Math.min(24, (screen.clientWidth - width) / 2)
  if(panel.popoverEdge==='leading'||panel.popoverEdge==='trailing'){
    const left=(point?centerX:(rect.left-bounds.left)/scale)-width-gap
    const right=(point?centerX:(rect.right-bounds.left)/scale)+gap
    const preferLeft=(panel.popoverEdge==='trailing')!==rtl
    const room=right+width<=screen.clientWidth-edge
    if(left>=edge||room){
      x=left>=edge&&(preferLeft||!room)?left:right
      y=centerY-height/2
    }
  }
  panel.style.left =
    screen.scrollLeft + Math.max(edge, Math.min(screen.clientWidth - width - edge, x)) + 'px'
  panel.style.top = screen.scrollTop + Math.max(top, Math.min(bottom - height, y)) + 'px'
}

const isFloating = (el) => ['confirmation', 'menu', 'alert', 'popover'].includes(el?.dataset.presentation)
const enabled =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)'

// A view with its own edge-to-edge background already supplies its margins.
// Follow only the root modifier chain, never a decorated row inside a stack.
const sheetWrappers=new Set(['effect','safeArea','motion','tint','navigation','page','minimum'])
function hasSheetBackground(sheet){
  if(sheet.hasAttribute('data-sheet-background'))return true
  for (let el=sheet.firstElementChild;el;el=el.dataset.view==='navigation'?el.lastElementChild:el.firstElementChild) {
    const kind=el.dataset.view
    if(kind==='decorated'){
      if(el.querySelector(':scope > [data-side=below] > [data-under-top]'))return true
    }else if(!sheetWrappers.has(kind))break
  }
  return false
}

function dismissalGrip(sheet){
  const grip=document.createElement('button')
  grip.className='dismiss-grip'
  grip.setAttribute('aria-label','Done')
  grip.title='Dismiss sheet'
  let touch
  grip.onpointerdown=e=>{
    if(e.button!==0 || !e.isPrimary)return
    touch={id:e.pointerId,y:e.clientY,scale:sheet.offsetHeight/sheet.getBoundingClientRect().height}
    grip.setPointerCapture(e.pointerId)
  }
  grip.onpointermove=e=>{
    if(touch?.id===e.pointerId)sheet.style.translate='0 '+Math.max(0,(e.clientY-touch.y)*touch.scale)+'px'
  }
  const dismiss=()=>sheet.querySelector(':scope > [data-effect=sheetClose] button')?.click()
  let suppress=false
  grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=e=>{
    if(touch?.id!==e.pointerId)return
    const delta=(e.clientY-touch.y)*touch.scale
    sheet.style.translate=''
    touch=undefined
    suppress=Math.abs(delta)>5
    if(delta>58 && e.type==='pointerup')dismiss()
  }
  grip.onclick=e=>{
    e.stopPropagation()
    if(!suppress || !e.detail)dismiss()
    suppress=false
  }
  return grip
}

function sheetStops(sheet){
  const sizing=sheet.querySelector('[data-effect=sheetSizing]')?.dataset.mode
  if(sizing)sheet.dataset.sizing=sizing
  else delete sheet.dataset.sizing
  const stops=sheet.querySelector('[data-effect=detents]')?.sheetStops||[]
  const indicator=sheet.querySelector('[data-effect=dragIndicator]')?.dataset.mode
  const edge=hasSheetBackground(sheet)
  const close=edge && stops.length<2 && indicator!=='hidden' &&
    !!sheet.querySelector(':scope > [data-effect=sheetClose]') && !sheet.querySelector('[data-view=toolbar] button')
  const signature=[stops.join(),indicator,edge,close,sizing,sheet.hasAttribute('data-sheet-background')].join('|')
  if(sheet.stopSignature===signature)return
  sheet.stopSignature=signature
  sheet.toggleAttribute('data-edge',edge)
  sheet.toggleAttribute('data-dismiss-grip',close)
  sheet.style.translate=''
  sheet.handle?.remove()
  sheet.handle=undefined
  const top=h=>'max(var(--display-top,38px), calc(100% - '+h+'))'
  if(stops.length<2){
    sheet.style.top=stops.length?top(stops[0]):sheet.hasAttribute('data-sheet-background')?'var(--display-top,38px)':''
    if(close){
      sheet.handle=dismissalGrip(sheet)
      sheet.append(sheet.handle)
    }else if(indicator==='visible'){
      const grip=sheet.handle=document.createElement('div')
      grip.className='sheet-handle'
      grip.setAttribute('aria-hidden','true')
      sheet.append(grip)
    }
    return
  }
  // Use the sheet's containing block, independent of device zoom. Keep
  // percentages in CSS so a rotation doesn't freeze the original height.
  const handle=document.createElement('button')
  sheet.handle=handle
  handle.className='sheet-handle'
  handle.classList.toggle('hidden-indicator',indicator==='hidden')
  sheet.append(handle)
  const points=()=>sheet.offsetParent?.clientHeight || 844
  const pixels=stop=>parseFloat(stop)*(stop.endsWith('%')?points()/100:1)
  const order=()=>stops.slice().sort((a,b)=>pixels(a)-pixels(b))
  let index=0,start,suppress=false
  function select(i){
    index=Math.max(0,Math.min(i,stops.length-1))
    sheet.style.top=top(order()[index])
    handle.setAttribute('aria-label',index===stops.length-1?'Collapse sheet':'Expand sheet')
    handle.setAttribute('aria-expanded',String(index>0))
  }
  handle.onclick=event=>{
    event.stopPropagation()
    if(!suppress || !event.detail)select((index+1)%stops.length)
    suppress=false
  }
  handle.onkeydown=event=>{
    if(!['ArrowUp','ArrowDown'].includes(event.key))return
    event.preventDefault()
    select(index+(event.key==='ArrowUp'?1:-1))
  }
  handle.onpointerdown=e=>{
    if(e.button!==0 || !e.isPrimary)return
    suppress=false
    start={id:e.pointerId,y:e.clientY,height:sheet.offsetHeight,scale:sheet.offsetHeight/sheet.getBoundingClientRect().height}
    handle.setPointerCapture(e.pointerId)
  }
  handle.onpointermove=e=>{
    if(start?.id!==e.pointerId)return
    const delta=(start.y-e.clientY)*start.scale
    if(!suppress && Math.abs(delta)<4)return
    suppress=true
    const heights=order().map(pixels)
    const h=Math.max(heights[0],Math.min(heights.at(-1),start.height+delta))
    sheet.style.top=top(h+'px')
  }
  handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=e=>{
    if(start?.id!==e.pointerId)return
    const delta=(start.y-e.clientY)*start.scale
    const heights=order().map(pixels)
    const distance=i=>Math.abs(start.height+delta-heights[i])
    let target=index
    if(suppress && e.type==='pointerup'){
      for(let i=0;i<heights.length;i++)if(distance(i)<distance(target))target=i
      if(target===index && Math.abs(delta)>44)target+=Math.sign(delta)
    }
    select(target)
    start=null
  }
  select(0)
}

export function presentations(send) {
 
  const blocked = new Set()
  let screen, active, anchor, restore, observer
  function close() {
    if (!active) return
    const cancel = active.querySelector('[data-style=cancel] button:enabled')
    if (cancel && isFloating(active)) cancel.click()
    else send({ id: active.nodeID, phase: 0 })
  }
  function onPointer(event) {
    if (
      !['confirmation', 'menu', 'popover'].includes(active?.dataset.presentation) ||
      active.contains(event.target)
    )
      return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  function onKey(event) {
    if (!active || !active.contains(event.target)) return
    if (event.key === 'Escape') {
      event.stopPropagation()
      event.preventDefault()
      close()
      return
    }
    if (!isFloating(active)) return
    const menu = active.dataset.presentation === 'menu'
    if (
      event.key !== 'Tab' &&
      !(menu && ['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(event.key))
    )
      return
    const choices = [...active.querySelectorAll(enabled)].filter((el) => el.getClientRects().length)
    event.preventDefault()
    if (!choices.length) return
    const backward = event.key === 'ArrowUp' || event.shiftKey
    const n = choices.length
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? n - 1
          : (choices.indexOf(event.target) + (backward ? -1 : 1) + n) % n
    choices[next].focus()
  }
  function detach() {
    observer?.disconnect()
    screen?.removeEventListener('pointerdown', onPointer, true)
    screen?.removeEventListener('keydown', onKey)
    if (anchor?.dataset.view === 'menu') anchor.setAttribute('aria-expanded', 'false')
    anchor = undefined
    active = undefined
  }
  function sync(root) {
    for (const el of blocked) el.inert = el.hasAttribute('data-transparent')
    blocked.clear()
    const next = [...root.querySelectorAll('[data-view=sheet]')].findLast(
      (el) => !el.closest('[hidden],[data-view=page]:not(:last-child)'),
    )
    const previous = active
    const previousAnchor = anchor
    const focus = document.activeElement
    for (let child = next; child && child !== root; child = child.parentElement) {
      for (const sibling of child.parentElement.children)
        if (sibling !== child) {
          sibling.inert = true
          blocked.add(sibling)
        }
    }
    if (next?.dataset.presentation === 'menu') {
      for (const item of next.querySelectorAll(
        'button[data-view="button"],button[data-view="menu"]',
      ))
        item.setAttribute('role', 'menuitem')
    }
    if(next && !isFloating(next)){
      const color=[...next.querySelectorAll('[data-effect=presentationBackground]')].find(
        el=>el.closest('[data-view=sheet]')===next && !el.closest('[hidden],[data-view=page]:not(:last-child)'))?.sheetPaint
      next.style.backgroundColor=color==='tint'?'var(--ink, #0088ff)':color || ''
      next.toggleAttribute('data-sheet-background',Boolean(color))
      const radius=next.querySelector('[data-effect=sheetRadius]')?.dataset.mode
      next.style.borderRadius=radius && Number.isFinite(+radius)?radius+'px':''
    }
    if(next?.dataset.presentation==='sheet')sheetStops(next)
    if (next === previous && root === screen) {
      // Pushing a page hides the tapped link. Popping it removes the back
      // button. Keep Escape and Tab scoped to the remaining sheet without
      // moving focus away from the editor or another host control.
      if (next && !isFloating(next) && (focus===document.body ||
          next.contains(focus) && focus.closest('[hidden],[data-view=page]:not(:last-child)'))) {
        queueMicrotask(()=>{
          const current=document.activeElement
          if(active===next && (current===document.body || (current===focus && next.contains(current))))
            next.focus({preventScroll:true})
        })
      }
      return
    }
    detach()
    screen = root
    if (!isFloating(next) && isFloating(previous)) {
      if (restore?.isConnected && !restore.closest('[inert]'))
        restore.focus({ preventScroll: true })
      restore = undefined
    }
    if (!next) return
    active = next
    screen.addEventListener('keydown', onKey)
    if (!isFloating(next)) {
      queueMicrotask(() => {
        if (active === next && !next.contains(document.activeElement))
          next.focus({ preventScroll: true })
      })
      return
    }
    screen.addEventListener('pointerdown', onPointer, true)
    const menu = next.dataset.presentation === 'menu'
    if (next.dataset.anchor) {
      const kind = menu ? 'menu' : 'dialogAnchor'
      anchor = root.querySelector(
        '[data-view=' + kind + '][data-anchor="' + next.dataset.anchor + '"]',
      ) ?? (menu ? root.querySelector('[data-effect=contextMenu][data-mode="'+next.dataset.anchor+'"]') : null)
      const align = () => alignPanel(screen, next, anchor)
      observer = new ResizeObserver(align)
      observer.observe(screen)
      observer.observe(next)
      if (anchor) observer.observe(anchor)
      align()
    }
    if (menu) {
      anchor?.setAttribute('aria-expanded', 'true')
      const label = anchor?.getAttribute('aria-label') || anchor?.textContent
      if (label) next.setAttribute('aria-label', label)
    } else {
      const title = next.querySelector('[data-view=text]')
      if (title) next.setAttribute('aria-label', title.textContent)
    }
    restore ??= menu ? anchor : focus
    // On the first commit the staging root is not yet attached.
    queueMicrotask(() => {
      if (active !== next) return
      const parent = previousAnchor && next.contains(previousAnchor) ? previousAnchor : null
      // A second press of Enter must not immediately confirm a destructive
      // action just because it was declared first in the ViewBuilder.
      const cancel = !menu && next.querySelector('[data-style=cancel] button:enabled')
      const target = parent || cancel || next.querySelector(enabled) || next
      target.focus({ preventScroll: true })
    })
  }
  return {
    sync,
    stop: detach,
    get active() {
      return active
    },
  }
}
