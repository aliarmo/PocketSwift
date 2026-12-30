import { animationOptions, reduceMotion } from './motion.js'
import {renderArticle} from './article.js'
import {setShortcut} from './shortcuts.js'
import { symbol } from './symbols.js'
import {cssGradient,paintsPath} from './gradients.js'

// Animation samples come from the app's GeometryEffect, not an approximation
// of its equation in JavaScript. Only scalar affine transforms are supported.
function animate(el,frames,options){
  el.motion?.cancel()
  if(!options || reduceMotion(el)) return
  const motion = el.motion = el.animate(frames,options)
  motion.onfinish = () => { if(el.motion === motion) el.motion = null }
}

let measure,segmenter
// A ZStack or an unsized VStack can grow to a label's intrinsic width.
// A height-only frame still limits the label, and a scroll view proposes
// its viewport on the cross axis only. Use logical points (client sizes),
// independent of the preview's zoom.
function labelProposal(host){
  let width=host.clientWidth,height=Infinity,padX=0,padY=0
  for(let n=host.parentElement;n;n=n.parentElement){
    const kind=n.dataset.view
    if(kind==='scroll'&&n.dataset.axis==='2')break
    if(kind==='padding'){
      const css=getComputedStyle(n)
      padX+=parseFloat(css.paddingLeft)+parseFloat(css.paddingRight)
      padY+=parseFloat(css.paddingTop)+parseFloat(css.paddingBottom)
    }
    if(n.clientWidth>padX)width=Math.min(width,n.clientWidth-padX)
    if(kind==='frame'&&n.style.height&&n.clientHeight>padY)height=Math.min(height,n.clientHeight-padY)
    if(kind==='scroll'||kind==='list'||n.id==='screen')break
  }
  return {width,height}
}
function fitText(host){
  const label=host.querySelector('[data-view=text]')
  if(!label || host.querySelectorAll('[data-view=text]').length!==1 || !host.clientWidth)return
  label.fitLabel=host.fitLabel
  label.fullLabel??=label.textContent
  const full=label.fullLabel
  const minimum=label.closest('[data-effect=minScale]')
  const trim=label.closest('[data-effect=truncate]')
  const style=label.style
  style.fontSize=''
  label.removeAttribute('aria-label')
  const css=getComputedStyle(label)
  measure??=document.createElement('canvas').getContext('2d')
  const fontSize=parseFloat(css.fontSize)
  measure.font=css.fontStyle+' '+css.fontWeight+' '+fontSize+'px '+css.fontFamily
  const width=value=>measure.measureText(value).width
  const lines=minimum&&!trim?full.split(/\r\n?|\n/):[full]
  const ideal=lines.reduce((longest,line)=>Math.max(longest,width(line)),0)
  const bounds=minimum?labelProposal(host):{width:host.clientWidth}
  const lineHeight=parseFloat(css.lineHeight)||fontSize*1.2
  const scale=minimum?Math.min(1,Math.max(Number(minimum.dataset.mode),
    Math.min(bounds.width/(ideal||1),bounds.height/(lines.length*lineHeight)))):1
  label.toggleAttribute('data-explicit-lines',lines.length>1)
  if(scale<1)style.fontSize=fontSize*scale+'px'
  let value=full
  if(trim && ideal*scale>bounds.width){
    const mode=trim.dataset.mode
    const letters=typeof Intl.Segmenter==='function'?
      Array.from((segmenter??=new Intl.Segmenter()).segment(full),s=>s.segment):Array.from(full)
    const shorten=n=>{
      const a=mode==='head'?0:mode==='middle'?Math.ceil(n/2):n
      return letters.slice(0,a).join('')+'…'+letters.slice(letters.length-n+a).join('')
    }
    let lo=0,hi=letters.length
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2)
      if(width(shorten(mid))*scale<=bounds.width)lo=mid
      else hi=mid-1
    }
    value=shorten(lo)
    label.setAttribute('aria-label',full)
  }
  if(label.textContent!==value)label.textContent=value
}

function measureGrid(grid){
  if(!grid || grid.pendingGrid)return
  grid.pendingGrid=true
  queueMicrotask(()=>{
    grid.pendingGrid=false
    if(grid.dataset.effect!=='matrix')return
    let count=1
    const expand=new Set(),alignments=new Map(),cells=[]
    for(const row of grid.children){
      if(row.dataset.effect!=='matrixRow') continue
      let index=0
      for(const cell of row.children){
        const span=cell.dataset.effect==='cellSpan'?Number(cell.dataset.mode):1
        if(span===1){
          cells.push([index,cell])
          const marker=cell.dataset.effect==='cellColumn'?cell:cell.querySelector('[data-effect=cellColumn]')
          if(marker?.closest('[data-effect=matrix]')===grid)
            alignments.set(index,marker.dataset.mode==='leading'?'start':marker.dataset.mode==='trailing'?'end':'center')
        }
        if(span===1 && cell.style.alignSelf==='stretch' && cell.dataset.effect!=='cellAxis')expand.add(index)
        index+=span
      }
      count=Math.max(count,index)
    }
    const columns=Array.from({length:Math.min(256,count)},(_,i)=>expand.has(i)?'minmax(0,1fr)':'auto')
    grid.style.setProperty('--matrix-columns',columns.join(' '))
    for(const [column,cell] of cells){
      const align=alignments.get(column)
      if(align)cell.style.setProperty('--matrix-cell-align',align)
      else cell.style.removeProperty('--matrix-cell-align')
    }
  })
}

// SwiftUI adds the amount to each color component. Compose two scales
// about black and white so black also lightens and white also darkens.
function brightness(amount){
  if(!amount)return ''
  const scale=1+Math.abs(amount)
  const operations='brightness('+(1/scale)+') invert(1) brightness('+scale+')'
  return amount>0?'invert(1) '+operations:operations+' invert(1)'
}
// Apply SwiftUI's channel-wise product to the complete rendered group. Keep
// the definition with its view so it is also present in captured frames.
let filterId=0
const svgTag=name=>document.createElementNS('http://www.w3.org/2000/svg',name)
function multiplyColors(el,hex,luminance=false){
  if(!luminance&&(!/^#[0-9a-f]{8}$/i.test(hex)||hex.toLowerCase()==='#ffffffff')){
    el.tintFilter?.remove()
    el.tintFilter=null
    el.style.filter=''
    return
  }
  if(!el.tintFilter){
    const svg=el.tintFilter=svgTag('svg'),filter=svgTag('filter')
    svg.style.cssText='position:absolute;width:0;height:0;pointer-events:none'
    svg.setAttribute('aria-hidden','true')
    filter.id='pocket-tint-'+(++filterId)
    filter.setAttribute('color-interpolation-filters','sRGB')
    filter.append(svgTag('feColorMatrix'))
    svg.append(filter)
    el.append(svg)
  }
  const filter=el.tintFilter.firstElementChild
  const matrix=filter.firstElementChild
  matrix.setAttribute('type',luminance?'luminanceToAlpha':'matrix')
  if(luminance)matrix.removeAttribute('values')
  else{
    const [r,g,b,a]=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255)
    matrix.setAttribute('values',[r,0,0,0,0,0,g,0,0,0,0,0,b,0,0,0,0,0,a,0].join(' '))
  }
  el.style.filter='url(#'+filter.id+')'
}

function shapeMask(value){
  const parts=value.split(' ')
  if(parts.length>193||parts.length%4!==1)return ''
  let body=''
  for(let i=1;i<parts.length;i+=4){
    const shape=parts[i],fill=parts[i+1],x=Number(parts[i+2]),y=Number(parts[i+3])
    if(!/^#[0-9a-f]{8}$/i.test(fill)||!Number.isFinite(x)||!Number.isFinite(y))return ''
    const attrs=' fill="'+fill+'" transform="translate('+x+' '+y+')"'
    if(shape==='circle'||shape==='ellipse')body+='<ellipse cx="50%" cy="50%" rx="50%" ry="50%"'+attrs+'/>'
    else{
      const radius=shape==='rect'?0:shape==='capsule'?1e5:Number(shape)
      if(!Number.isFinite(radius))return ''
      body+='<rect width="100%" height="100%" rx="'+Math.max(0,radius)+'"'+attrs+'/>'
    }
  }
  const rect='width="100%" height="100%"'
  const svg='<svg xmlns="http://www.w3.org/2000/svg" '+rect+'><mask id="m">'+body+'</mask><rect '+rect+' mask="url(#m)"/></svg>'
  return 'url("data:image/svg+xml,'+encodeURIComponent(svg)+'")'
}
function keepSearchFocus(event){
  if(event.target.closest('button'))event.preventDefault()
}
export function modifier(el, value, sizes, transaction, scopes) {
  const [kind,mode,count] = value.split(' ',3)
  if(kind==='tableHeading')queueMicrotask(()=>{
    const columns=el.firstElementChild?.style.gridTemplateColumns
    if(columns)el.closest('[data-style=table]')?.style.setProperty('--table-columns',columns)
  })
  const was = el.dataset.effect
  el.dataset.effect = kind
  if(kind==='presentationBackground'||was==='presentationBackground')
    el.sheetPaint=kind==='presentationBackground'?value.slice(kind.length+1):''
  if(kind==='redacted')el.setAttribute('aria-hidden','true')
  else if(was==='redacted')el.removeAttribute('aria-hidden')
  const shortcut=kind==='shortcut'||kind==='keyPress'
  if(shortcut||was==='shortcut'||was==='keyPress')setShortcut(el,Number(mode),shortcut?Number(count):0)
  if(kind==='suggestions'||was==='suggestions')el.onmousedown=kind==='suggestions'?keepSearchFocus:null
  if((was==='multiply'||was==='luminanceToAlpha')&&kind!==was)multiplyColors(el,'')
  if(kind==='imageScale')el.style.setProperty('--symbol-size',Number(mode)||1)
  else if(was==='imageScale')el.style.removeProperty('--symbol-size')
  if(el.layoutObserved && was!==kind) {
    sizes.unobserve(el)
    el.layoutObserved=false
    el.logicalWidth=el.logicalHeight=0
    if(el.resizeThumbnail){
      el.removeAttribute('data-ideal-size')
      el.style.height=''
    }
    el.resizeThumbnail=null
    el.removeAttribute('role')
    el.removeAttribute('aria-label')
    el.removeAttribute('inert')
    for(const field of ['width','height','left','top','translate','visibility','marginLeft','marginTop'])el.style[field]=''
  }
  if(kind==='collectionView'||kind==='collectionRow'){
    el.layoutObserved=true
    sizes.observe(el)
  }else if(kind==='layoutRoot' || kind==='slotLayout' || kind==='renderedImage' || kind==='guide'){
    if(!el.layoutObserved || was!==kind){
      el.layoutObserved=true
      if(kind!=='layoutRoot')sizes.observe(el)
    }
    if(kind==='guide'){
      // Leading/top alignment offsets also contribute to the ideal size of
      // wrapping stacks. Keep the measured child itself at its natural size.
      const flow=value.endsWith(' 1')&&value.split(' ').length===4
      const x=Number(mode)||0,y=Number(count)||0
      el.style.marginLeft=flow&&x>0?x+'px':''
      el.style.marginTop=flow&&y>0?y+'px':''
      el.style.translate=(flow?Math.min(x,0):x)+'px '+(flow?Math.min(y,0):y)+'px'
    }else if(kind==='renderedImage'){
      const [header,title]=value.split('\0')
      const [,,width,height,automatic]=header.split(' ').map(Number)
      el.dataset.idealSize=String(automatic||0)
      el.style.height=''
      el.setAttribute('role','img')
      el.setAttribute('aria-label',title||'Image')
      el.resizeThumbnail=(w,h)=>{
        const child=el.firstElementChild
        if(!child)return
        child.inert=true
        const iw=automatic&1 ? child.offsetWidth||width:width
        const ih=automatic&2 ? child.offsetHeight||height:height
        // A retained view can have an explicit width and a content-driven
        // height. Fitting the fallback phone-sized proposal creates a large
        // blank area in a scrolling gallery.
        const fitHeight=automatic&2&&mode!=='cover'
        const factor=mode==='auto'?1:fitHeight?w/iw:(mode==='cover'?Math.max:Math.min)(w/iw,h/ih)
        if(Number.isFinite(factor)&&factor>0){
          child.style.scale=String(factor)
          if(fitHeight)el.style.height=Math.min(32768,ih*factor)+'px'
        }
        const removed=Number(el.closest('[data-effect=removeTraits]')?.dataset.mode)||0
        const description=removed&16?el.querySelector('[data-view=chart]'):null
        el.setAttribute('role',description?'figure':'img')
        el.setAttribute('aria-label',description?.getAttribute('aria-label')||title||'Image')
        if(description?.hasAttribute('aria-description'))
          el.setAttribute('aria-description',description.getAttribute('aria-description'))
        else el.removeAttribute('aria-description')
      }
      if(el.logicalWidth)el.resizeThumbnail(el.logicalWidth,el.logicalHeight)
    }else if(kind==='layoutRoot'){
      el.style.width=Math.max(0,Number(mode)||0)+'px'
      el.style.height=Math.max(0,Number(count)||0)+'px'
    }else if(mode==='hidden'){
      el.style.visibility='hidden'
    }else{
      const [,x,y,anchorX,anchorY,width,height]=value.split(' ').map(Number)
      el.style.visibility=''
      el.style.left=x+'px'
      el.style.top=y+'px'
      el.style.translate=(-anchorX*100)+'% '+(-anchorY*100)+'%'
      el.style.width=Number.isFinite(width)&&width>=0?width+'px':'max-content'
      el.style.height=Number.isFinite(height)&&height>=0?height+'px':'max-content'
    }
  }
  if(kind==='rotate3D'||was==='rotate3D'){
    el.style.transform=el.style.transformOrigin=''
    if(kind==='rotate3D'){
      const [x,y,z,radians,ax,ay,az,perspective]=value.split(' ').slice(1).map(Number)
      if([x,y,z,radians,ax,ay,az,perspective].every(Number.isFinite)) {
        el.style.transformOrigin=ax*100+'% '+ay*100+'% '+az+'px'
        const camera=perspective>0?'perspective('+(390/perspective)+'px) ':''
        el.style.transform=camera+'rotate3d('+[x,y,z,radians].join(',')+'rad)'
      }
    }
  }
  if(kind==='containerFrame'||was==='containerFrame'){
    el.style.width=el.style.height=el.style.alignItems=el.style.justifyContent=''
    if(kind==='containerFrame'){
      el.style.alignItems=/leading/i.test(count)?'flex-start':/trailing/i.test(count)?'flex-end':'center'
      el.style.justifyContent=/top/i.test(count)?'flex-start':/bottom/i.test(count)?'flex-end':'center'
      if(mode&1)el.style.height='var(--relative-height)'
      if(mode&2)el.style.width='var(--relative-width)'
    }
  }
  if(kind==='secondaryInk'||was==='secondaryInk'){
    if(kind==='secondaryInk')el.style.setProperty('--symbol-cut',/^#[a-f0-9]{8}$/i.test(mode)?mode:'rgba(38,38,45,.6)')
    else el.style.removeProperty('--symbol-cut')
  }
  if(kind==='article'){
    if(renderArticle(el,value.slice(8))===false||!el.textContent)
      el.textContent='No readable text was found in this page.'
    el.setAttribute('role','article')
    return
  }else if(was==='article'){
    for(const node of [...el.childNodes])if(node.nodeType===Node.TEXT_NODE||node.classList?.contains('article-body'))node.remove()
    el.removeAttribute('role')
  }
  if(kind==='minScale'||kind==='truncate'){
    el.fitLabel=()=>{if(el.isConnected)fitText(el)}
    sizes.observe(el)
    if(was)queueMicrotask(el.fitLabel)
  }else if(el.fitLabel){
    const label=el.querySelector('[data-view=text]')
    if(label){
      label.style.fontSize=''
      label.textContent=label.fullLabel??label.textContent
      label.removeAttribute('aria-label')
      delete label.fitLabel
      label.removeAttribute('data-explicit-lines')
    }
    sizes.unobserve(el)
    delete el.fitLabel
  }
  if(kind==='lines'){
    el.style.setProperty('--min-lines',Math.max(1,Number(mode)))
    el.style.setProperty('--max-lines',Math.max(1,Number(count)))
  }
  if(kind==='scrollDismiss' || was==='scrollDismiss'){
    if(el.dismissKeyboard)el.removeEventListener('scroll',el.dismissKeyboard,true)
    if(kind==='scrollDismiss' && (mode==='immediately'||mode==='interactively')){
      el.dismissKeyboard=e=>{
        const field=document.activeElement
        if(e.target!==field && el.contains(field) && field.matches('input,textarea'))field.blur()
      }
      el.addEventListener('scroll',el.dismissKeyboard,true)
    }
  }
  if(kind==='help')el.title=value.slice(5)
  else if(was==='help')el.removeAttribute('title')
  if(kind==='separatorTint')el.style.setProperty('--separator',value.slice(14))
  else if(was==='separatorTint')el.style.removeProperty('--separator')
  if(['traits','accessible','accessValue','accessHint'].includes(kind) || ['traits','accessible','accessValue','accessHint'].includes(was)){
    for(const key of ['role','aria-level','aria-pressed','aria-description','aria-modal'])el.removeAttribute(key)
    if(kind==='traits'){
      const traits=Number(mode)
      if(traits&256)el.setAttribute('aria-live','off')
      else el.removeAttribute('aria-live')
      if(traits&128){el.setAttribute('role','dialog');el.setAttribute('aria-modal','true')}
      else if(traits&1 || traits&2)el.setAttribute('role','button')
      else if(traits&4){el.setAttribute('role','heading');el.setAttribute('aria-level',String((traits>>12)||2))}
      else if(traits&8)el.setAttribute('role','link')
      else if(traits&16)el.setAttribute('role','img')
      if(traits&2)el.setAttribute('aria-pressed','true')
    }
    if(kind==='accessible' || kind==='accessValue' || kind==='accessHint')el.setAttribute('role','group')
    if(kind==='accessHint')el.setAttribute('aria-description',value.slice(11))
    if(kind==='accessValue')el.setAttribute('aria-description',value.slice(12))
  }
  if(kind==='pulse'){
    el.hidden=true
    queueMicrotask(()=>{
      const target=el.closest('#screen')
      if(!target || reduceMotion(el))return
      const ink=mode==='success'?'#34c759':mode==='error'?'#ff383c':mode==='warning'?'#ff8d28':'#0088ff'
      target.animate({boxShadow:['inset 0 0 0 3px '+ink,'inset 0 0 0 0 transparent']},{duration:260})
    })
  }
  if(kind === 'projection'){
    if(was !== kind) sizes.observe(el)
    const frames = []
    for(const sample of value.split(' ').slice(1)){
      const matrix = sample.split(',').map(Number)
      if(matrix.length !== 6 || !matrix.every(Number.isFinite)) return
      frames.push('matrix('+matrix.join(',')+')')
    }
    el.style.transformOrigin='0 0'
    el.style.transform=frames.at(-1)
    if(frames.length>1) animate(el,{transform:frames},animationOptions(el,transaction,scopes))
    return
  }
  if(was==='projection'){
    sizes.unobserve(el)
    el.style.transform=''
    el.style.transformOrigin=''
  }
  if(kind==='tintGradient'||was==='tintGradient'){
    if(kind==='tintGradient')el.style.setProperty('--tint-gradient',cssGradient(...value.split(' ').slice(1)))
    else el.style.removeProperty('--tint-gradient')
  }
  if(kind==='inkGradient'||was==='inkGradient'){
    el.inkGradient=kind==='inkGradient'?value.split(' ').slice(1):null
    if(el.inkGradient)el.style.setProperty('--label-gradient',cssGradient(...el.inkGradient))
    else el.style.removeProperty('--label-gradient')
  }
  if(kind==='symbolVariant'||was==='symbolVariant'||kind==='inkGradient'||was==='inkGradient'){
    queueMicrotask(()=>{
      // The first commit can still be in a detached preview container.
      for(const image of el.querySelectorAll('[data-view=image]')){
        if(image.symbolValue)symbol(image,image.symbolValue)
      }
    })
  }
  if(was==='symbolAnimation' && kind!=='symbolAnimation')el.motion?.cancel()
  if(kind==='symbolAnimation'){
    const frames=mode==='pulse'?{opacity:[1,.28,1]}:mode==='scale'?{scale:[1,1.25,1]}:
      {transform:['none','translateY(-24%) scale(1.14)','scale(.93)','translateY(-5%)','none']}
    animate(el,frames,count==='off'?null:{duration:mode==='pulse'?1300:850,iterations:count==='repeat'?Infinity:1,easing:'ease-in-out'})
  }
  if(kind==='symbolEffect'){
    if(was===kind && count!==el.dataset.trigger){
      const frames=mode==='pulse'?{opacity:[1,.28,1]}:mode==='scale'?{scale:[1,1.25,1]}:
        {transform:['none','translateY(-24%) scale(1.14)','scale(.93)','translateY(-5%)','none']}
      animate(el,frames,{duration:460,easing:'ease-out'})
    }
    el.dataset.trigger=count
  }
  if(kind==='zIndex'||was==='zIndex')el.style.zIndex=kind==='zIndex' ? String(Math.round(+mode*100)) : ''
  if(kind==='scrollIndicators')el.dataset.axes=count
  if(kind==='sectionSpacing'||was==='sectionSpacing'){
    if(kind==='sectionSpacing')el.style.setProperty('--section-spacing',Math.max(0,Number(mode))+'px')
    else el.style.removeProperty('--section-spacing')
  }
  if(kind==='listHeight'||was==='listHeight') {
    if(kind==='listHeight') el.style.setProperty('--list-height',Math.max(0,Number(mode))+'px')
    else el.style.removeProperty('--list-height')
  }
  if(kind==='selection' || was==='selection'){
    if(kind==='selection')el.setAttribute('aria-selected',String(mode==='selected'))
    else el.removeAttribute('aria-selected')
  }
  el.dataset.mode=mode || ''
  if(kind==='matrix'){
    el.style.setProperty('--matrix-gap',Math.max(0,+count)+'px '+Math.max(0,+mode)+'px')
    const alignment=value.split(' ')[3]||''
    el.style.setProperty('--matrix-align',/leading/i.test(alignment)?'start':/trailing/i.test(alignment)?'end':'center')
    measureGrid(el)
  }
  if(kind==='matrixRow'||kind==='cellSpan'||kind==='cellColumn'||was==='cellColumn'){
    if(kind==='cellSpan')el.style.setProperty('--matrix-span',+mode)
    queueMicrotask(()=>measureGrid(el.closest('[data-effect=matrix]')))
  }
  if(kind==='cellAnchor'){
    const align=value=>+value===0?'start':+value===1?'end':'center'
    el.style.setProperty('--cell-x',align(mode))
    el.style.setProperty('--cell-y',align(count))
  }
  if(kind==='layoutPriority'||was==='layoutPriority'){
    el.style.flexShrink=kind==='layoutPriority'?String(Math.max(0,1-Number(mode))):''
  }
  if(kind==='dynamicType'||was==='dynamicType'){
    if(kind==='dynamicType')el.style.setProperty('--typeScale',Number(mode))
    else el.style.removeProperty('--typeScale')
    el.style.fontSize=kind==='dynamicType'?'calc(17px * var(--typeScale))':''
  }
  if (kind === 'number' && mode === 'value') {
    el.dataset.mode = Number(count) < el.previousNumber ? 'down' : 'up'
    el.previousNumber = Number(count)
  } else if (was === 'number') {
    delete el.previousNumber
  }
  if (kind === 'maskGradient' || was === 'maskGradient'||kind==='maskLuma'||was==='maskLuma') {
    el.style.maskImage = kind === 'maskGradient' ? cssGradient(...value.split(' ').slice(1)) : kind==='maskLuma'?shapeMask(value):''
  }
  if(kind==='luminanceToAlpha')multiplyColors(el,'',true)
  if(kind==='blur'||was==='blur')el.style.filter=kind==='blur'?'blur('+Math.min(128,+mode)+'px)':''
  if(kind==='invert')el.style.filter='invert(1)'
  else if(was==='invert'&&kind!=='blur')el.style.filter=''
  if(kind==='glass'||was==='glass'){
    const paint=kind==='glass' && /^#[a-f0-9]{8}$/i.test(mode)?mode:''
    el.style.backgroundColor=paint
    el.toggleAttribute('data-interactive',kind==='glass' && count==='1')
    el.toggleAttribute('data-shaped',kind==='glass' && !!mode)
    const shape=value.split(' ')[3]
    el.style.borderRadius=kind==='glass' && shape && Number.isFinite(+shape)?shape+'px':''
  }
  if(kind==='detents'){
    const values=value.split(' ').slice(1).filter(v=>/^\d+(\.\d+)?(%|px)$/.test(v))
    el.sheetStops=values
  }
  if(kind==='fit' || kind==='fill' || was==='fit' || was==='fill'){
    const ratio=(kind==='fit'||kind==='fill') && Number(mode)
    el.style.aspectRatio=ratio>0?String(ratio):''
    if(ratio>0)el.style.setProperty('--aspect',ratio)
    else el.style.removeProperty('--aspect')
    el.toggleAttribute('data-ratio',ratio>0)
  }
  if(kind==='rowInsets'||was==='rowInsets') {
    const sides=kind==='rowInsets'?value.split(' ').slice(1).map(n=>Number(n)+'px'):[]
    el.style.paddingInline=''
    el.style.padding=sides.join(' ')
    if(sides.length===4 && sides[1]!==sides[3])el.style.paddingInline=sides[3]+' '+sides[1]
  }
  if(kind==='hue'||kind==='grayscale'||was==='hue'||was==='grayscale'){
    el.style.filter=kind==='hue'?'hue-rotate('+Number(mode)+'rad)':kind==='grayscale'?'grayscale('+Number(mode)+')':''
  }
  if(kind==='brightness'||kind==='saturation'||kind==='contrast'||was==='brightness'||was==='saturation'||was==='contrast'){
    el.style.filter=kind==='brightness'?brightness(Number(mode))
      :kind==='saturation'?'saturate('+Number(mode)+')':kind==='contrast'?'contrast('+Number(mode)+')':''
  }
  if(kind==='multiply')multiplyColors(el,mode||'')
  if(paintsPath(kind)) el.gradient=value.split(' ').slice(1)
  else if(paintsPath(was))el.gradient=null
  if(kind==='blend' || was==='blend') el.style.mixBlendMode=kind==='blend' && mode!=='destinationOut' ? mode : ''
  if(kind==='feedback') el.dataset.generation=count
  if(kind==='feedback' && was===kind && Number(count)>0) {
    // Simulate the timing visually. Never trigger physical device feedback
    // or request vibration permissions from a preview.
    const color = mode === 'error' ? '#ff383c' : mode==='warning' ? '#ff8d28' : 'currentColor'
    animate(el,{color:[color,'inherit']},{duration:230,easing:'ease-out'})
  }
  if(kind==='transition') el.transitionFields = value.split(' / ')[0].split(' ').slice(1)
  if(kind==='inset') el.onmousedown = event => {
    if(event.target.closest('button') && document.activeElement?.matches('input,textarea')) event.preventDefault()
  }
}
export function appearing(el,transaction,scopes){
  const opts=animationOptions(el,transaction,scopes)
  if(!opts) return
  const keyframes = {}
  const transforms = {
    top:'translateY(-100%)',bottom:'translateY(100%)',
    leading:'translateX(-100%)',trailing:'translateX(100%)',scale:'scale(0.01)'
  }
  const fields=el.transitionFields
  const start = fields.map(key=>{
    if(key.startsWith('offset:')){
      const [,x,y]=key.split(':').map(Number)
      return Number.isFinite(x+y)?'translate('+x+'px,'+y+'px)':undefined
    }
    if(!key.startsWith('scale:'))return transforms[key]
    const [,amount,x,y]=key.split(':').map(Number)
    keyframes.transformOrigin=[x*100+'% '+y*100+'%',x*100+'% '+y*100+'%']
    return 'scale('+amount+')'
  }).filter(Boolean).join(' ')
  if(start) keyframes.transform=[start,'none']
  if(fields.includes('fade')) keyframes.opacity=[0,1]
  animate(el,keyframes,opts)
}
export function textTransition(el,transaction,scopes){
  if(!el.isConnected) return
  const parent = el.closest('[data-effect=number],[data-effect=fade]')
  if(!parent) return
  const opts=animationOptions(el,transaction,scopes)
  if(!opts) return
  const frames = { opacity:[0.3,1] }
  if(parent.dataset.effect==='number') frames.transform=[
    'translateY('+(parent.dataset.mode==='down'?'-':'')+'38%)','none'
  ]
  animate(el,frames,opts)
}
