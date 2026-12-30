import { host } from './host.js'

export function reduceMotion(el) {
  return !!el?.closest('#screen[data-reduce-motion]') || matchMedia('(prefers-reduced-motion: reduce)').matches
}

const animatable = {
  offset: ['transform', 'top', 'left'],
  rotation: ['transform'],
  scale: ['transform'],
  opacity: ['opacity'],
  radius: ['borderRadius'],
  size: ['fontSize'],
  padding: ['padding'],
  background: ['backgroundColor'],
  color: ['color'],
  shadow: ['filter'],
  frame: ['width', 'height'],
  flexible: ['maxWidth', 'maxHeight'],
  uiLayer: ['opacity', 'backgroundColor', 'borderRadius', 'color'],
}
const curves = ['ease-in-out', 'linear', 'ease-in', 'ease-out']
const springs = new Map()
let engine
function spring(duration, response, damping) {
  const key = duration + ',' + response + ',' + damping
  if (springs.has(key)) return springs.get(key)
  engine ??= host()
  const ptr = engine.spring_curve(duration, response, damping)
  if (!ptr) return curves[0]
  const stops = new Float32Array(engine.memory.buffer, ptr, 97)
  const value = 'linear(' + Array.from(stops, (n) => +n.toFixed(5)).join(',') + ')'
  if (springs.size >= 32) springs.delete(springs.keys().next().value)
  springs.set(key, value)
  return value
}

export function timing(values) {
  const [duration,curve,response,damping,delay=0,repeat=1,reverse=0,x1,y1,x2,y2]=values
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(delay) || !repeat) return null
  let easing = curve === 4 ? spring(duration, response, damping) : curves[curve] || curves[0]
  if(curve===5 && [x1,y1,x2,y2].every(Number.isFinite) && x1>=0&&x1<=1&&x2>=0&&x2<=1)
    easing='cubic-bezier('+[x1,y1,x2,y2].join(',')+')'
  if(curve===6&&values.length===104&&values.every(Number.isFinite))
    easing='linear('+values.slice(7).map(v=>+v.toFixed(5)).join(',')+')'
  return {
    duration,
    easing,
    delay,
    iterations: repeat < 0 ? Infinity : repeat,
    direction: reverse ? 'alternate' : 'normal',
    fill: 'backwards',
  }
}

// Read inline styles for the normal hot path. When an animation is interrupted,
// use the currently presented value as the start of its replacement.
export function animationOptions(el,transaction,scopes) {
  if(reduceMotion(el))return
  let options = transaction
  if (scopes) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (scopes.has(p)) {
        options = scopes.get(p)
        break
      }
    }
  }
  return options
}

// Capture only views that opted into a matched namespace. Read geometry as
// one batch before and after a commit, then animate transforms off the
// layout path. No DOM traversal on ordinary updates or unanimated frames.
export function matchPositions(registered,transaction,scopes) {
  if(!registered.size||!(transaction||scopes)||reduceMotion(registered.values().next().value))return
  const before=new Map()
  for(const el of registered){
    const rect=el.getBoundingClientRect()
    if(!rect.width||!rect.height)continue
    if(el.matchSource||!before.has(el.dataset.mode))before.set(el.dataset.mode,rect)
  }
  if(!before.size)return
  return current=>{
    const pairs=[]
    for(const el of registered) {
      const from=before.get(el.dataset.mode)
      if(!from)continue
      const options=animationOptions(el,transaction,current)
      if(!options)continue
      el.matched?.cancel()
      const to=el.getBoundingClientRect()
      if(!to.width||!to.height)continue
      const [fields,x,y]=el.matchFields
      const sw=fields&2?from.width/to.width:1,sh=fields&2?from.height/to.height:1
      const dx=fields&1?(from.left-to.left+(from.width-to.width)*x)*el.offsetWidth/to.width:0
      const dy=fields&1?(from.top-to.top+(from.height-to.height)*y)*el.offsetHeight/to.height:0
      if(Math.abs(dx)+Math.abs(dy)+Math.abs(sw-1)+Math.abs(sh-1)<0.001)continue
      pairs.push({el,options,origin:x*100+'% '+y*100+'%',from:'translate('+dx+'px,'+dy+'px) scale('+sw+','+sh+')'})
    }
    for(const {el,options,origin,from} of pairs){
      const motion=el.matched=el.animate({transformOrigin:[origin,origin],transform:[from,'none']},options)
      motion.onfinish=()=>{if(el.matched===motion)el.matched=undefined}
    }
  }
}

export function beforeChange(el, kind, transaction, scopes) {
  const properties = animatable[kind]
  if (!properties) return
  const options = animationOptions(el,transaction,scopes)
  const current = el.motion
  if (!options) {
    current?.cancel()
    el.motion = null
    return
  }
  const source = current ? getComputedStyle(el) : el.style
  const from = {}
  for (const key of properties) if (source[key]) from[key] = source[key]
  if (current) current.cancel()
  return () => {
    const values = {}
    for (const key of properties) {
      const end = el.style[key]
      if (from[key] && end && from[key] !== end) values[key] = [from[key], end]
    }
    if (!Object.keys(values).length) {
      el.motion = null
      return
    }
    const next = (el.motion = el.animate(values, options))
    next.onfinish = () => {
      if (el.motion === next) el.motion = null
    }
  }
}
