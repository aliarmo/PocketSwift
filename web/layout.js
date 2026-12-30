import { host, upload } from './host.js'
let engine, measure
const color = (a, i) =>
  'rgba(' + [a[i] * 255, a[i + 1] * 255, a[i + 2] * 255, a[i + 3]].join(',') + ')'

export function layer(el, description, weights) {
  const [style, label] = description.split('\0')
  const args = style.split(' ')
  const v = args.map(Number)
  el.defaults = v.slice(15, 20)
  const blur = args[20]
  const family = v[9] ? 'ui-monospace, monospace' : '-apple-system, system-ui, sans-serif'
  const font = (weights[args[8]] || 400) + ' ' + v[7] + 'px ' + family
  el.font = font
  el.size = v[7]
  Object.assign(el.style, {
    position: 'absolute',
    display: 'flex',
    justifyContent: 'center',
    alignItems: args[14] === 'center' ? 'center' : args[14] === 'right' ? 'flex-end' : 'flex-start',
    borderRadius: v[4] + 'px',
    opacity: v[5],
    overflow: v[6] ? 'hidden' : '',
    color: color(v, 10),
    backdropFilter: blur ? 'blur(18px) saturate(1.45)' : '',
    backgroundColor: blur && !v[3] ? blur === 'dark' ? '#18181c61' : '#ffffff61' : color(v, 0),
    font,
  })
  if (label) el.setAttribute('aria-label', label)
  else el.removeAttribute('aria-label')
}
export function layout(el) {
  if (!el?.logicalWidth || !el.logicalHeight || el.childElementCount === 0) return
  const { logicalWidth: w, logicalHeight: h } = el
  const views = el.children,
    n = views.length - 1
  const place = (view, x, y, width, height) => {
    Object.assign(view.style, {
      left: x + 'px',
      top: y + 'px',
      width: Math.max(0, width) + 'px',
      height: Math.max(0, height) + 'px',
    })
  }
  place(views[0], 0, 0, w, h)
  if (!n) return
  if (n > 128) throw Error('Auto Layout supports up to 128 subviews per root')
  const rows = el.constraints ? [...el.constraints] : []
  for (let i = 1; i <= n; i++) {
    const view = views[i]
    let [x, y, width, height, parent] = view.defaults
    if (view.textContent) {
      measure ??= document.createElement('canvas').getContext('2d')
      measure.font = view.font
      const button = view.firstElementChild?.tagName === 'BUTTON'
      width ||= Math.ceil(measure.measureText(view.textContent).width) + (button ? 24 : 0)
      height ||= Math.ceil(view.size * 1.22) + (button ? 16 : 0)
    }
    rows.push(i, 6, 0, 8, 0, width, 250, 0, i, 7, 0, 8, 0, height, 250, 0)
    rows.push(i, 0, parent, 0, 1, x, 1, 0, i, 2, parent, 2, 1, y, 1, 0)
  }
  engine ??= host()
  upload(engine, rows)
  const ptr = engine.layout(n, w, h)
  if (!ptr) throw Error('Invalid Auto Layout constraints')
  const result = new Float32Array(engine.memory.buffer, ptr, n * 4)
  for (let i = 1; i <= n; i++) {
    const j = (i - 1) * 4
    place(views[i], result[j], result[j + 1], result[j + 2], result[j + 3])
  }
}

// A custom Layout returns an ideal size. Observe its parent to get the
// next proposal. Observing the layout's own width prevents it from growing
// after a narrow proposal, and can make wrapping oscillate.
export function layoutParents(send) {
  const roots=new Map(), parents=new Map(), sizes=new WeakMap()
  let dirty=false
  function proposal(el){
    // A modifier such as .overlay or .padding wraps the child's returned
    // size. Asking that wrapper for the proposal creates a feedback loop.
    // Walk through wrappers to the first actual parent, keeping its insets.
    let host=el.parentElement,dx=0,dy=0
    while(host){
      const {view,effect}=host.dataset
      if(view==='padding'||view==='button'){
        const style=view==='button'?getComputedStyle(host):host.style
        dx+=(parseFloat(style.paddingLeft)||0)+(parseFloat(style.paddingRight)||0)
        dy+=(parseFloat(style.paddingTop)||0)+(parseFloat(style.paddingBottom)||0)
      }else if(!['decorated','background','clipShape','color','border','opacity','motion','radius','shadow','offset','scale','rotation','tint','font','disabled','minimum',
                 'accessibility','contentShape','buttonStyle','tap','gesture','timeline'].includes(view)
        && !(view==='effect'&&['isolate','transition','fixedSize','traits','zIndex','accessHint','localDrag','localDrop','feedback','multiply','saturation','grayscale','blur','blend','brightness','contrast','hue'].includes(effect))) break
      host=host.parentElement
    }
    return {host,dx,dy}
  }
  function update(el,rect,batch) {
    const parent=roots.get(el)
    if(!parent || !rect?.width)return
    const sized=['page','tabPage','sheet'].includes(parent.dataset.view) ||
      parent.id==='screen' || parent.dataset.view==='frame' && parent.style.height ||
      parent.dataset.view==='geometry' || parent.dataset.effect==='slotLayout' || parent.hasAttribute('data-ratio')
    const x=Math.max(0,rect.width-el.insetX)
    const y=sized?Math.max(0,rect.height-el.insetY):0
    if(x===el.proposalWidth && y===el.proposalHeight)return
    el.proposalWidth=x
    el.proposalHeight=y
    batch.push({id:el.nodeID,x,y})
  }
  const observer=new ResizeObserver(entries=>{
    const batch=[]
    for(const {target,contentRect} of entries){
      sizes.set(target,contentRect)
      for(const el of parents.get(target)??[])update(el,contentRect,batch)
    }
    if(batch.length)send({phase:6,measurements:batch})
  })
  function detach(el){
    const old=roots.get(el)
    if(!old)return
    const siblings=parents.get(old)
    siblings.delete(el)
    if(!siblings.size){
      observer.unobserve(old)
      parents.delete(old)
      sizes.delete(old)
    }
  }
  function remove(el){
    if(!roots.has(el))return
    detach(el)
    roots.delete(el)
    el.proposalWidth=el.proposalHeight=undefined
  }
  return {
    invalidate(){if(roots.size)dirty=true},
    set(el){
      if(el.dataset.effect!=='layoutRoot')return remove(el)
      if(!roots.has(el))roots.set(el,null)
      dirty=true
    },
    remove,
    flush(attached=false){
      if(!dirty && !attached)return
      dirty=false
      const batch=[]
      for(const [el,prev] of roots){
        const {host,dx,dy}=proposal(el)
        if(host===prev&&dx===el.insetX&&dy===el.insetY)continue
        el.insetX=dx
        el.insetY=dy
        if(host===prev){update(el,sizes.get(host),batch);continue}
        detach(el)
        roots.set(el,host)
        if(!host)continue
        if(!parents.has(host)) {
          parents.set(host,new Set())
          observer.observe(host)
        }
        parents.get(host).add(el)
        update(el,sizes.get(host),batch)
      }
      if(batch.length)send({phase:6,measurements:batch})
    },
    stop(){observer.disconnect();parents.clear();roots.clear()},
  }
}

// Flex items keep their natural size, so a square drawing sized from its width
// could push a stack out of .frame(height:). SwiftUI offers it the remaining
// height instead. Mark only chains that end at a fixed height. Scrolling and
// lazy containers offer unlimited height and must keep the natural size.
const passesHeight=new Set(['v','h','z','wide','flexible','frame','effect','accessibility','buttonStyle','button','contentShape',
  'padding','background','decorated','color','font','tint','opacity','shadow','radius','clipShape','disabled','tap','gesture','motion','border'])
const ownsSize=new Set(['fixedSize','layoutRoot','slotLayout','matrix','matrixRow','renderedImage'])
export function boundedRatios(){
  const ratios=new Set()
  let marked=new Set()
  return {
    set(el){
      if(el.dataset.effect==='fit'&&el.hasAttribute('data-ratio'))ratios.add(el)
      else ratios.delete(el)
    },
    remove(el){ratios.delete(el);marked.delete(el)},
    flush(){
      if(!ratios.size&&!marked.size)return
      const next=new Set()
      for(const el of ratios){
        const parent=el.parentElement
        // In a row the width is the flexible axis and needs a different rule.
        if(!parent||parent.dataset.view==='h'||(el.firstElementChild?.sceneFlags&3)!==3)continue
        const chain=[el]
        let host=parent
        while(host&&!(host.dataset.view==='frame'&&host.style.height)){
          if(!(host.sceneFlags&2)||!passesHeight.has(host.dataset.view)||ownsSize.has(host.dataset.effect)){host=null;break}
          if(host.parentElement?.dataset.view!=='h')chain.push(host)
          host=host.parentElement
        }
        if(host)for(const node of chain)next.add(node)
      }
      for(const el of marked)if(!next.has(el))el.removeAttribute('data-bounded')
      for(const el of next)if(!marked.has(el))el.setAttribute('data-bounded','')
      marked=next
    },
  }
}
