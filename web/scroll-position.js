import { reduceMotion } from './motion.js'

const container = '[data-view="scroll"],[data-view="list"]'
const frameContainer = container+',[data-view=page],[data-view=sheet],[data-view=tabPage],#screen'
const kinds = new Set(['scrollPosition','scrollAnchor','scrollObserve','scrollEffect','scrollLayout','scrollBehavior','scrollClip','containerFrame'])
const clamp = v => Math.max(0, Math.min(v, 1))

// Scroll is a browser operation. Only a changed, settled ID crosses back to
// Swift. Per-frame interpolation uses three samples of the Swift transition.
function viewport(host, send) {
  let frame, timer, group, lastID,anchorKey
  const controller = new AbortController()
  const {signal} = controller
  let phase=0,idle
  const samples=new WeakMap()
  function transition(next){
    if(phase===next)return
    for(const el of group.phase) send({id:el.nodeID,phase:25,x:phase,y:next})
    phase=next
  }
  function observe(){
    if(!group.geometry.length)return
    const width=host.clientWidth,height=host.clientHeight
    const x=host.scrollLeft,y=host.scrollTop,sx=host.scrollWidth,sy=host.scrollHeight
    for(const el of group.geometry){
      const old=samples.get(el)
      if(!old||old.width!==width||old.height!==height)send({id:el.nodeID,phase:23,x:width,y:height})
      else if(old.x===x&&old.y===y&&old.sx===sx&&old.sy===sy)continue
      samples.set(el,{width,height,x,y,sx,sy})
      send({id:el.nodeID,phase:24,x,y,sx,sy})
    }
  }
  // The first frame can precede layout of container-relative children.
  // Re-anchor on a real size change, including an in-place device switch.
  let resizeTarget, reflow = false
  const resize = new ResizeObserver(() => { reflow = true; schedule() })
  resize.observe(host)
  const snapshots = new Set()
  function schedule() {
    if (frame == null) frame = requestAnimationFrame(draw)
  }
  function draw() {
    frame = undefined
    if (!host.isConnected || !host.clientWidth || !host.clientHeight) return
    observe()
    const bounds = host.getBoundingClientRect()
    const horizontal = host.dataset.axis === '2'
    const {effects, items, position} = group
    const anchor=group.anchor
    if(!position && anchor){
      const key=anchor.x+' '+anchor.y
      const range=horizontal?host.scrollWidth-host.clientWidth:host.scrollHeight-host.clientHeight
      if(range>0 && key!==anchorKey){
        if(horizontal)host.scrollLeft=range*anchor.x
        else host.scrollTop=range*anchor.y
        anchorKey=key
      }
    }else anchorKey=undefined
    if (position && (reflow || position.id !== lastID)) {
      reflow = false
      const target = items.find(el => el.dataset.mode === position.id)
      if (target) {
        const box = target.getBoundingClientRect()
        if (horizontal) {
          host.scrollLeft += (box.left-bounds.left+(box.width-bounds.width)*position.x)*host.offsetWidth/bounds.width
        } else {
          host.scrollTop += (box.top-bounds.top+(box.height-bounds.height)*position.y)*host.offsetHeight/bounds.height
        }
        lastID = position.id
      } else if (position.id === 'none') {
        lastID = undefined
        settle()
      }
    }
    if (!effects.length) return
    const reduced = reduceMotion(host)
    const samples = []
    for (const {el, steps} of effects) {
      if (!el.firstElementChild || steps.length !== 15) continue
      const box = el.getBoundingClientRect()
      const x = el.dataset.mode === 'auto' ? horizontal : el.dataset.mode === 'x'
      const delta = x
        ? box.left + box.right - bounds.left - bounds.right
        : box.top + box.bottom - bounds.top - bounds.bottom
      const span = x ? Math.max(box.width, bounds.width) : Math.max(box.height, bounds.height)
      const fraction = reduced ? 0 : clamp(Math.abs(delta) / (2 * span))
      const side = delta < 0 ? 0 : 10
      const value = i => steps[5+i] + fraction * (steps[side+i] - steps[5+i])
      samples.push([el.firstElementChild,value(0),value(1),value(2),value(3),value(4)])
    }
    for (const [child, opacity, sx, sy, x, y] of samples) {
      // CSS individual properties compose with an application transform.
      child.style.setProperty('--scroll-opacity',clamp(opacity))
      child.style.setProperty('--scroll-scale',sx+' '+sy)
      child.style.setProperty('--scroll-offset',x+'px '+y+'px')
    }
  }
  function report() {
    clearTimeout(timer)
    if (!group.position || !host.isConnected || !host.clientWidth || !host.clientHeight) return
    const bounds = host.getBoundingClientRect()
    const {x, y} = group.position
    let best, distance = Infinity
    for (const item of group.items) {
      const r = item.getBoundingClientRect()
      const delta = host.dataset.axis === '2'
        ? r.left-bounds.left+(r.width-bounds.width)*x
        : r.top-bounds.top+(r.height-bounds.height)*y
      if (Math.abs(delta) < distance) {
        best = item
        distance = Math.abs(delta)
      }
    }
    if (!best || lastID === best.dataset.mode || group.position.id === best.dataset.mode) return
    lastID = best.dataset.mode
    send({id:best.nodeID,phase:0})
  }
  function settle() {
    if (!group.position) return
    clearTimeout(timer)
    timer = setTimeout(report, 120)
  }
  host.addEventListener('scroll', () => {
    if(group.phase.length){
      transition(2)
      clearTimeout(idle)
      idle=setTimeout(()=>{observe();transition(0)},125)
    }
    if (group.effects.length||group.geometry.length) schedule()
    settle()
  }, {signal, passive:true})
  host.addEventListener('scrollend', report, {signal})
  function reset() {
    for (const item of snapshots) item.style.scrollSnapAlign = ''
    snapshots.clear()
    host.style.scrollSnapType = ''
    delete host.dataset.scrollClip
  }
  return {
    update(next) {
      reset()
      group = next
      if (group.clip) host.dataset.scrollClip = group.clip
      if (group.behavior) {
        const children = group.layout?.firstElementChild?.children
        const targets = children?.length ? children : group.items
        host.style.scrollSnapType = (host.dataset.axis === '2' ? 'x' : 'y')+' mandatory'
        for (const item of targets) {
          snapshots.add(item)
          item.style.scrollSnapAlign = group.behavior === 'paging' ? 'center' : 'start'
        }
      }
      if (resizeTarget !== host.firstElementChild) {
        if (resizeTarget) resize.unobserve(resizeTarget)
        resizeTarget = host.firstElementChild
        if (resizeTarget) resize.observe(resizeTarget)
      }
      schedule()
    },
    stop() {
      controller.abort()
      resize.disconnect()
      clearTimeout(timer)
      clearTimeout(idle)
      cancelAnimationFrame(frame)
      reset()
    },
  }
}

export function scrollPositions(send) {
  const modifiers = new Map()
  const views = new Map()
  // A single observer per renderer, measuring each container once even
  // when hundreds of sibling cards depend on the same dimensions.
  let containers = new Set()
  const resize = new ResizeObserver(entries => {
    for (const {target,contentRect} of entries) {
      if (!containers.has(target)) continue
      target.style.setProperty('--relative-width',contentRect.width+'px')
      target.style.setProperty('--relative-height',contentRect.height+'px')
    }
  })
  function unobserve(target) {
    resize.unobserve(target)
    target.style.removeProperty('--relative-width')
    target.style.removeProperty('--relative-height')
  }
  let dirty = false
  return {
    set(el,value) {
      const kind = el.dataset.effect
      if (!kinds.has(kind) && !(kind === 'scrollID' && value.endsWith(' bound'))) {
        if (modifiers.delete(el)) dirty = true
        return
      }
      modifiers.set(el,value)
      dirty = true
    },
    remove(el) { if (modifiers.delete(el)) dirty = true },
    flush(attached=false) {
      if (!dirty && !(attached && modifiers.size)) return
      dirty = false
      const groups = new Map()
      const next = new Set()
      for (const [el,value] of modifiers) {
        const [kind,mode,x,y] = value.split(' ',4)
        if (kind === 'containerFrame') {
          const host = el.parentElement?.closest(frameContainer)
          if (host) next.add(host)
          continue
        }
        const host = ['scrollBehavior','scrollPosition','scrollAnchor','scrollObserve','scrollClip'].includes(kind)
          ? el.querySelector(container) : el.closest(container)
        if (!host) continue
        if (!groups.has(host)) groups.set(host,{effects:[],items:[],geometry:[],phase:[]})
        const group = groups.get(host)
        if (kind === 'scrollID') group.items.push(el)
        if (kind === 'scrollPosition') group.position = {id:mode,x:clamp(+x),y:clamp(+y)}
        if (kind === 'scrollAnchor') group.anchor={x:clamp(+x),y:clamp(+y)}
        if (kind === 'scrollObserve') group[mode==='phase'?'phase':'geometry'].push(el)
        if (kind === 'scrollEffect') group.effects.push({el,steps:value.split(' ').slice(2).map(Number)})
        if (kind === 'scrollLayout' && mode === 'on') group.layout = el
        if (kind === 'scrollBehavior') group.behavior = mode
        if (kind === 'scrollClip') group.clip = mode
      }
      for (const target of next) if (!containers.has(target)) resize.observe(target)
      for (const target of containers) if (!next.has(target)) unobserve(target)
      containers = next
      for (const [host,view] of views) {
        if (groups.has(host)) continue
        view.stop()
        views.delete(host)
      }
      for (const [host,group] of groups) {
        if (!views.has(host)) views.set(host, viewport(host,send))
        views.get(host).update(group)
      }
    },
    stop() {
      for (const target of containers) unobserve(target)
      containers.clear()
      resize.disconnect()
      for (const view of views.values()) view.stop()
      views.clear()
      modifiers.clear()
    },
  }
}
