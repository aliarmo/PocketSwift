// Only the innermost recognizer captures the pointer. Events bubble through
// simultaneous recognizers using the same captured start bounds at any zoom.
export function gestures(el, send) {
  const points = new Map()
  let suppressClick=false
  // A row can contain both tap targets and a drag gesture. Keep the
  // button's ordinary click unless the drag actually won recognition.
  el.addEventListener('click',event=>{
    if(suppressClick && event.detail){
      event.preventDefault()
      event.stopPropagation()
      suppressClick=false
    }
  },true)
  let box,
    kind,
    limit,
    distance,
    tracking,
    start,
    press,
    taps = 0,
    lastTap = 0
  let mirror, initial, angle, previous, anchor, sample
  function point(event) {
    return {
      x: ((event.clientX - box.left) * box.w) / box.width,
      y: ((event.clientY - box.top) * box.h) / box.height,
    }
  }
  function update(event) {
    const p = point(event)
    if(kind==='drag'||kind==='tapDrag'||kind==='holdDrag'){
      // Estimate in logical points with input timestamps before the
      // render queue coalesces pointer events for the WASM worker.
      const time=event.timeStamp
      if(event.type==='pointerdown')sample=null
      const dt=sample?time-sample.time:0
      let vx=0,vy=0
      if(sample && dt>=0 && dt<110){
        const bound=v=>Math.max(-9000,Math.min(9000,v))
        const weight=sample.moving?Math.min(1,dt/35):1
        const rate=1000/Math.max(dt,4)
        vx=sample.vx*(1-weight)+bound((p.x-sample.x)*rate)*weight
        vy=sample.vy*(1-weight)+bound((p.y-sample.y)*rate)*weight
      }
      p.vx=vx
      p.vy=vy
      sample={...p,time,moving:vx!==0||vy!==0}
    }
    points.set(event.pointerId, p)
    if (mirror) points.set(-1, { x: box.w - p.x, y: box.h - p.y })
    return p
  }
  const emit = (phase, p, origin = start) =>
    send({ id: el.nodeID, phase, ...p, sx: origin.x, sy: origin.y })
  function pair(phase) {
    const [a, b] = points.values()
    if (!b) return
    const dx = b.x - a.x,
      dy = b.y - a.y
    const span = Math.hypot(dx, dy)
    const current = Math.atan2(dy, dx)
    if (phase === 2) {
      initial = Math.max(1, span)
      anchor = { x: (a.x + b.x) / (2 * box.w), y: (a.y + b.y) / (2 * box.h) }
      previous = current
      angle = 0
    }
    // Unwrap at ±pi so a full turn remains continuous.
    const delta = current - previous
    angle += Math.atan2(Math.sin(delta), Math.cos(delta))
    previous = current
    const p = { x: span / initial, y: angle }
    if (!tracking && phase !== 5 && Math.abs(kind === 'zoom' ? p.x - 1 : angle) >= limit) {
      tracking = true
      emit(2, p, anchor)
      if (phase < 4) return
    }
    if (tracking) emit(phase, p, anchor)
  }
  function single(phase, p) {
    const moved = Math.hypot(p.x - start.x, p.y - start.y)
    if (kind === 'tap') {
      if (moved > 10 || phase === 5) tracking = false
      if (phase === 4 && tracking) {
        const now = performance.now()
        taps = now - lastTap > 350 ? 1 : taps + 1
        lastTap = now
        if (taps >= limit) {
          emit(4, p)
          taps = 0
        }
      }
    } else if(kind==='tapDrag'&&!tracking&&moved<Math.max(1,limit)){
      if(phase===4){
        const now=performance.now()
        taps=now-lastTap>350?1:taps+1
        lastTap=now
        if(taps>=distance){emit(30,p);taps=0}
      }
    } else if (kind === 'holdDrag') {
      if(phase===2){
        press=setTimeout(()=>{
          if(!el.isConnected||!points.size)return
          tracking=true
          start=points.values().next().value
          emit(2,start)
        },limit*1000)
      }else if(tracking){
        emit(phase,p)
      }else if(moved>distance||phase>=4){
        clearTimeout(press)
      }
    } else if (kind === 'hold'||kind === 'press') {
      if (phase === 2) {
        // A SwiftUI infinite long press is often used to track the pressed
        // state of an inner Button. Never pass infinity to setTimeout.
        if (kind==='press') emit(2,p)
        if (!Number.isFinite(limit) || limit>2147483) return
        press = setTimeout(() => {
          if (el.isConnected && points.size && tracking) {
            if (kind==='hold') emit(2, p)
            emit(4, p)
            if (kind==='press'||el.gesturePriority) suppressClick=true
          }
          tracking = false
        }, limit * 1000)
      } else if (moved > distance || phase >= 4) {
        clearTimeout(press)
        if (kind==='press' && tracking) emit(5,p)
        tracking = false
      }
    } else {
      if (!tracking && phase !== 5 && moved >= limit) {
        tracking = true
        emit(2, p)
        if (phase < 4) return
      }
      if (tracking) emit(phase, p)
    }
  }
  const dual = () => kind === 'zoom' || kind === 'turn'
  el.onpointerdown = (e) => {
    if (e.button !== 0 || points.size >= (dual() ? 2 : 1)) return
    if (!points.size) {
      suppressClick=false
      const bounds = el.getBoundingClientRect()
      box = {
        left: bounds.left,
        top: bounds.top,
        width: bounds.width || 1,
        height: bounds.height || 1,
        w: el.offsetWidth || 1,
        h: el.offsetHeight || 1,
      }
      ;[kind, limit, distance] = el.recognizer
      // The mouse normally represents a finger in a phone preview. A pen
      // and a real touchscreen still expose their own pointer types.
      if(kind==='tap'&&Number.isFinite(distance)&&!(distance&(e.pointerType==='pen'?4:e.pointerType==='touch'?1:3)))return
      tracking = kind === 'hold' || kind === 'press' || kind === 'tap'
      mirror = dual() && e.altKey && e.pointerType === 'mouse'
      start = point(e)
    }
    if (e.target.closest('[data-view=gesture]') === el) {
      // Capturing on the wrapper retargets the generated click and loses the
      // Button's action. The child's captured events still bubble to us.
      const share=dual() || el.simultaneous || el.gesturePriority || kind==='tap' || kind==='holdDrag' || kind==='press' || ((kind==='drag'||kind==='tapDrag') && limit>0)
      const control = share && e.target.closest('button,input,select,textarea,[data-view=tap]')
      ;(control && el.contains(control) ? control : el).setPointerCapture(e.pointerId)
    }
    const p = update(e)
    if (dual()) pair(2)
    else single(2, p)
  }
  el.onpointermove = (e) => {
    if (!points.has(e.pointerId)) return
    const p = update(e)
    if (dual()) pair(3)
    else single(3, p)
  }
  el.onpointerup =
    el.onpointercancel =
    el.onlostpointercapture =
      (e) => {
        if (!points.has(e.pointerId)) return
        const phase = e.type === 'pointerup' ? 4 : 5
        const p = phase === 4 ? update(e) : points.get(e.pointerId)
        if (dual()) pair(phase)
        else single(phase, p)
        if(kind==='drag'||kind==='holdDrag'||kind==='tapDrag')suppressClick=phase===4 && tracking && !el.simultaneous
        if(dual() && tracking && !el.simultaneous)suppressClick=true
        tracking = false
        points.delete(e.pointerId)
        if (mirror) points.clear()
      }
  el.cancelGesture = () => {
    clearTimeout(press)
    points.clear()
  }
}
