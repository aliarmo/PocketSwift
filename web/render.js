import { coordinateReader, scrollCommand } from './coordinates.js'
import { appShortcut } from './shortcuts.js'
import { collectionView } from './collection-view.js'
import { scrollPositions } from './scroll-position.js'
import { vectorAnimation } from './lottie.js'
import {dateIntervals} from './intervals.js'
import { speechRequest } from './speech.js'
import {videoPlayer} from './video.js'
import {audioPlayback} from './audio.js'
import { windowCapture } from './capture.js'
import { localDrag } from './local-drag.js'
import { layoutParents, boundedRatios, pageBackgrounds } from './layout.js'
import { refreshControl } from './refresh.js'
import { moveHandle } from './reorder.js'
import { colorPicker } from './color-picker.js'
import {
  dateSettings,
  dateEvents,
  segments,
  segmentEvents,
  sliderFill,
  choiceKeys,
} from './controls.js'
import { presentations } from './presentation.js'
import { symbol } from './symbols.js'
import {wheel,wheelEvents} from './wheel.js'
import {pageDots,pager,navigationEdge} from './paging.js'
import {regionControl} from './regions.js'
import {swipeRow} from './swipe.js'
import {contextActions} from './context-actions.js'
import {chart} from './charts.js'
import { timing, beforeChange, matchPositions, reduceMotion } from './motion.js'
import { modifier, appearing, textTransition } from './modifiers.js'
import { imageIndex } from './assets.js'
import { artworkDecoder } from './catalog-art.js'
import { bundleFile } from './project.js'
import { mediaBytes, modelFile } from './media.js'
import { languages } from './locales.js'
import { appPreferences } from './preferences.js'
import { deviceSession } from './devices.js'
import {previewRequests} from './requests.js'
import {documentDialogs} from './documents.js'
import { createEffect } from './effects.js'
import { createScene, sceneResource } from './scene3d.js'
import { readModel } from './usd.js'
import { layer, layout } from './layout.js'
import { draw } from './graphics.js'
import {cssGradient,paintsPath} from './gradients.js'
import { gestures } from './gestures.js'
import { workerBudget } from './worker-budget.js'
import {textView} from './text-view.js'
// Point size and single-line height in thirds of a point. Measured with
// SwiftUI GeometryReader at the default content size on an iPhone 17 (3x).
// Semantic styles have more leading than Font.system(size:).
const typeMetrics = {
  largeTitle: [34, 146],
  title: [28, 125],
  title2: [22, 97],
  title3: [20, 84],
  headline: [17, 73],
  body: [17, 73],
  callout: [16, 70],
  subheadline: [15, 63],
  footnote: [13, 56],
  caption: [12, 52],
  caption2: [11, 49],
}
const weights = { ultraLight: 100, thin: 200, light: 300, regular: 400, medium: 500, semibold: 600, bold: 700, heavy: 800, black: 900 }
const px = (n) => Number(n) + 'px'

const utf8 = new TextDecoder()
const tags = {
  text: 'span',
  button: 'button',
  menu: 'button',
  toggle: 'button',
  field: 'input',
  formattedField: 'input',
  editor: 'textarea',
  slider: 'input',
  progress: 'progress',
  secure: 'input',
  picker: 'select',
  dateField: 'span',
}
const names =
  'root text button toggle v h z scroll space divider padding background color radius wide frame opacity font disabled size weight field editor slider progress secure picker page list sheet geometry canvas shape image flexible navigation buttonStyle offset rotation scale clipped hit accessibility gesture timeline lineLimit hidden tap safeArea contentShape shadow uiHost uiLayer scene3D shader photoPicker photo locationRequest tint minimum textAlign grid gradient tabs tabPage tabBar preference asset submit motion focus segments dateField spinner decorated decoration clipShape border toolbar menu dialogAnchor formattedField inputOptions inlinePicker section sectionHeader sectionFooter textStyle fitting candidate effect wheel request resign map pager pageDots chart swipeRow document probe'.split(
    ' ',
  )
const tint = (value) => (value === 'tint' ? 'var(--ink, #0088ff)' : value)

// An edit can be refused without changing any scene values. Keep the last
// Swift value until the last reply, even when Rust returns an empty diff.
function reconcileText(el) {
  const next = el.modelText
  if (el.composing || el.pending || el.value === next) return
  // A blur can finish formatting after refocus and select-all. The first
  // value from onAppear can also arrive between selecting an empty field
  // and typing. Preserve that full selection, including the empty range.
  if (el === document.activeElement && el.selectionStart != null &&
      (!el.value || el.selectionStart !== el.selectionEnd)) {
    const {selectionStart:start,selectionEnd:end,selectionDirection:direction}=el
    const throughEnd=end===el.value.length
    el.value=next
    el.setSelectionRange(start,throughEnd?next.length:end,direction)
  } else el.value = next
}

function focusTarget(el){
  if(!el.accessFocus)return el.querySelector('input,textarea,select')
  const control=el.querySelector('button,input,textarea,select,[role=button]')
  if(control)return control
  // A Label often starts with a decorative SF Symbol. Focus the complete
  // element, including any Swift accessibility label, instead of the icon.
  el.tabIndex=-1
  el.setAttribute('role','group')
  const label=el.closest('[data-view=accessibility]')?.getAttribute('aria-label')
  if(label)el.setAttribute('aria-label',label)
  else el.removeAttribute('aria-label')
  return el
}

function minimizeToolbar(el,value){
  const [effect,behavior,bar]=value.split(' ')
  if(effect!=='minimizeToolbar'||!['onScrollDown','onScrollUp'].includes(behavior))return
  let last=0,hidden=[]
  const restore=()=>{
    for(const node of hidden)node.removeAttribute('data-minimized')
    hidden=[]
  }
  function update({target}){
    const page=el.closest('[data-view=page]')
    if(!page||target.closest('[data-view=page]')!==page)return
    const y=Math.max(0,target.scrollTop)
    if(y>0&&Math.abs(y-last)<8)return
    const minimize=y>12&&((y>last)===(behavior==='onScrollDown'))
    last=y
    if(!minimize)return restore()
    if(hidden.length)return
    const scope=bar==='tab'?page.closest('[data-view=tabs]'):page
    if(!scope)return
    const selector=bar==='tab'?':scope > [data-view=tabBar]':bar==='bottom'?
      ':scope > [data-bar=bottom]':':scope > [data-bar=top],:scope > [data-bar=title]'
    hidden=[...scope.querySelectorAll(selector)]
    for(const node of hidden)node.setAttribute('data-minimized','')
  }
  el.addEventListener('scroll',update,true)
  return ()=>{el.removeEventListener('scroll',update,true);restore()}
}
function configure(el, kind, value, flags) {
  const style = el.style
  if(kind==='text' && (flags|el.sceneFlags)&512){
    // Keep compact monetary values together when the adjacent column can
    // truncate. Leave long localized descriptions and numbers wrappable.
    const amount=Boolean(flags&512) && value.length<=22 && /\p{Sc}/u.test(value) && /\p{Nd}/u.test(value) && !/\s\p{L}{4}/u.test(value)
    if(amount!==Boolean(el.amount))el.toggleAttribute('data-amount',amount)
    el.amount=amount
  }
  // Text leaves dominate lists. Avoid layout writes when only their value changed.
  if (kind === 'text' && flags === el.sceneFlags) {
    if(el.fitLabel){
      el.fullLabel=value
      queueMicrotask(el.fitLabel)
      return
    }
    if (el.firstChild) el.firstChild.data = value
    else el.textContent = value
    return
  }
  if((flags^el.sceneFlags)&512)el.toggleAttribute('data-shrink-label',Boolean(flags&512))
  if ((flags ^ el.sceneFlags) & 2048) {
    el.inert = Boolean(flags & 2048)
    el.toggleAttribute('data-transparent', el.inert)
  }
  if(kind==='v' && (flags^el.sceneFlags)&256)el.toggleAttribute('data-scroll-child',Boolean(flags&256))
  el.sceneFlags = flags
  const [a, b, c, d] = typeof value === 'string' ? value.split(' ', 4) : []
  const align = (alignment = 'center') => {
    const position = alignment.toLowerCase()
    style.alignItems = position.includes('leading')
      ? 'flex-start'
      : position.includes('trailing')
        ? 'flex-end'
        : 'center'
    style.justifyContent = position.startsWith('top')
      ? 'flex-start'
      : position.startsWith('bottom')
        ? 'flex-end'
        : 'center'
  }
  const row = flags & 4
  const disabled = Boolean(flags & 8)
  const children = flags & 16
  const z = flags & 32
  if ('disabled' in el) el.disabled = disabled
  const viewport=Boolean(flags&256 && flags&2)
  if(viewport || el.viewport)style.minHeight=viewport?'0px':''
  el.viewport=viewport
  style.flex = flags & (row ? 1 : 2) ? (row && kind!=='space' || viewport ? '1 1 0px' : '1 0 auto') : ''
  if(row && flags&1024) style.flex = '0 1 auto'
  if(row && flags&16384) style.flex = '1 1 auto'
  if(!row && viewport && flags>>>16)style.flex='0 1 '+px((flags>>>16)/4)
  style.alignSelf = flags & (row ? 2 : 1) ? 'stretch' : ''
  style.gridArea = z ? '1/1' : ''
  if (z) style.alignSelf = flags & 2 ? 'stretch' : ''
  if (z) style.justifySelf = flags & 1 ? 'stretch' : ''
  if (children) {
    style.display = 'flex'
    style.flexDirection = 'column'
    style.alignItems = 'center'
    style.justifyContent = 'center'
  } else if (el.hasLayout) {
    style.display = style.flexDirection = style.alignItems = style.justifyContent = ''
  }
  el.hasLayout = children
  switch (kind) {
    case 'text':
    case 'button':
      el.toggleAttribute('data-link',Boolean(children)&&value==='navigation')
      if (!children) {
        if (el.firstChild?.nodeType === 3) el.firstChild.data = value
        else el.textContent = value
        if(el.fitLabel){el.fullLabel=value;queueMicrotask(el.fitLabel)}
      }
      break
    case 'toggle':
      el.className = 'switch'
      el.style.width = row ? 'auto' : '100%'
      el.setAttribute('role', 'switch')
      el.setAttribute('aria-checked', String(value[0] === '1'))
      if (el.textContent !== value.slice(1)) el.textContent = value.slice(1)
      break
    case 'v':
    case 'h':
      el.toggleAttribute('data-label',kind==='h' && c==='label')
      el.toggleAttribute('data-inline-labels',kind==='h' && c==='inline')
      el.toggleAttribute('data-reader-first',Boolean(flags&32768))
      style.flexDirection = kind === 'h' ? 'row' : 'column'
      style.gap = px(kind === 'h' ? flags&32768 && c==='auto'?0:a : b)
      style.alignItems =
        {
          leading: 'flex-start',
          trailing: 'flex-end',
          top: 'flex-start',
          bottom: 'flex-end',
          firstTextBaseline: 'baseline',
          lastTextBaseline: 'last baseline',
        }[kind === 'h' ? b : a] || 'center'
      break
    case 'z':
      style.display = 'grid'
      style.gridTemplate = 'minmax(0, 1fr) / minmax(0, 1fr)'
      style.justifyItems=/leading/i.test(value)?'start':/trailing/i.test(value)?'end':'center'
      style.alignItems = value.startsWith('bottom')
        ? 'end'
        : value.startsWith('top')
          ? 'start'
          : 'center'
      break
    case 'grid': {
      const [spacing, columns, alignment, axis] = value.split('\0')
      const horizontal=axis==='horizontal'
      style.display = 'grid'
      style.alignContent = 'start'
      style.gap = spacing.split(' ').map(px).join(' ')
      style.gridAutoFlow=horizontal?'column':'row'
      style.gridAutoColumns=horizontal?'max-content':''
      style.gridTemplateColumns=horizontal?'':columns
      style.gridTemplateRows=horizontal?columns:''
      if(el.parentElement?.dataset.effect==='tableHeading')
        el.parentElement.closest('[data-style=table]')?.style.setProperty('--table-columns',style.gridTemplateColumns)
      style.alignItems = ({top:'start',bottom:'end',center:'center'})[alignment]??'stretch'
      break
    }
    case 'toolbar':
      el.dataset.bar = a
      el.toggleAttribute('data-clear-bar',a==='top'&&/^#[0-9a-f]{6}00$/i.test(c??''))
      el.dataset.scheme = b || ''
      style.backgroundColor = c ? tint(c.split('\0')[0]) : ''
      el.setAttribute('role', a === 'title' ? 'heading' : 'toolbar')
      if (a === 'title') el.setAttribute('aria-level', '1')
      else el.removeAttribute('aria-level')
      style.flexDirection = 'row'
      style.justifyContent = a === 'bottom' ? 'space-around' : 'flex-start'
      break
    case 'menu':
      el.dataset.anchor = a
      el.setAttribute('aria-haspopup', 'menu')
      if (!el.hasAttribute('aria-expanded')) el.setAttribute('aria-expanded', 'false')
      break
    case 'dialogAnchor':
      el.dataset.anchor = value
      break
    case 'tabBar': {
      const [index,...fields]=value.split('\0')
      el.selectedTab=Number(index)
      el.tabFields=fields
      el.setAttribute('role', 'tablist')
      break
    }
    case 'tabPage':
      el.setAttribute('role', 'tabpanel')
      el.hidden = value !== 'on'
      break
    case 'tabs':
      el.toggleAttribute('data-sidebar',value==='sidebar')
      style.flexDirection=value==='sidebar'?'row':'column'
      style.alignItems = 'stretch'
      break
    case 'tint':
      style.setProperty('--ink', tint(value))
      style.setProperty('--tint', tint(value))
      break
    case 'minimum':
      style.minHeight = px(a)
      style.minWidth = b ? px(b) : ''
      if(b)align(c)
      break
    case 'textAlign':
      style.textAlign = { leading: 'start', trailing: 'end', center: 'center' }[value]
      break
    case 'gradient': {
      style.backgroundImage=cssGradient(...value.split(' '))
      break
    }
    case 'uiHost':
      el.constraints = value ? value.split(' ').map(Number) : []
      break
    case 'uiLayer':
      layer(el, value, weights)
      break
    case 'shader':
      el.gpu ??= createEffect(el)
      el.gpu.update(value)
      break
    case 'scene3D':
      el.gpu ??= createScene(el)
      el.gpu.update(value)
      break
    case 'dateField':
      dateSettings(el, value, disabled)
      break
    case 'segments':
    case 'inlinePicker':
      segments(el, value, disabled)
      break
    case 'wheel':
      wheel(el,value,disabled)
      break
    case 'spinner':
      el.setAttribute('role', 'progressbar')
      el.setAttribute('aria-label', 'Loading')
      style.animationPlayState = value==='idle'?'paused':''
      break
    case 'decoration':
      el.dataset.side = a
      align(b)
      break
    case 'border':
      style.boxShadow = 'inset 0 0 0 ' + px(a) + ' ' + tint(b)
      break
    case 'clipShape':
      if(a==='path'||a==='evenodd'){
        const d=value.slice(a.length+1)
        style.clipPath=d.length<=262144&&/^[MLhvACQZ0-9 .-]+$/.test(d)?
          'path('+(a==='evenodd'?'evenodd, ':'')+'"'+d+'")':'inset(50%)'
        break
      }
      if(a.startsWith('radii:')){
        style.clipPath='inset(0 round '+a.split(':').slice(1,5).map(r=>px(Math.max(0,Number(r)))).join(' ')+')'
        break
      }
      if(a.startsWith('corners:')){
        const [,mask,x,y]=a.split(':').map(Number)
        const round=r=>[1,2,8,4].map(bit=>px(mask&bit?r:0)).join(' ')
        style.clipPath='inset(0 round '+round(x)+' / '+round(y)+')'
        break
      }
      style.clipPath =
        a === 'circle'
          ? 'circle(closest-side)'
          : a === 'ellipse'
            ? 'ellipse(50% 50%)'
            : a === 'capsule'
              ? 'inset(0 round 9999px)'
              : a === 'rect'
                ? 'inset(0)'
                : 'inset(0 round ' + px(a) + ')'
      break
    case 'picker': {
      const [index, label, ...titles] = value.split('\0')
      el.setAttribute('aria-label', label)
      for (let i = 0; i < titles.length; i++) {
        if (!el.options[i]) el.add(new Option(titles[i]))
        else if (el.options[i].text !== titles[i]) el.options[i].text = titles[i]
      }
      el.options.length = titles.length
      if (!el.pending) el.selectedIndex = Number(index)
      break
    }
    case 'page':
      el.toggleAttribute('data-pushed',value==='pushed')
      // Tall stacks of fixed-height children should remain reachable on
      // small devices, without growing through the navigation or tab bars.
      // Keep normal scroll pages in charge of their own safe-area overflow.
      style.flex='1 1 0px'
      style.overflow=viewport?'':'hidden auto'
      style.scrollbarWidth='none'
      style.alignItems = 'stretch'
      style.justifyContent = 'flex-start'
      style.gap = '12px'
      break
    case 'list':
      el.dataset.style = value
      style.alignItems = 'stretch'
      style.gap = 'var(--section-spacing,35px)'
      style.padding = '14px'
      style.backgroundColor = value === 'form' ? 'var(--grouped,#f2f2f7)' : value.startsWith('#') ? tint(value) : ''
      style.overflow = 'auto'
      style.minHeight = '0'
      style.flexBasis = '0px'
      style.justifyContent = 'flex-start'
      break
    case 'section': {
      const [background,edges]=value.split(' ')
      style.alignItems = 'stretch'
      style.backgroundColor = background ? tint(background) : ''
      style.borderTop=edges&1?'0.5px solid var(--separator,#c6c6c8)':''
      style.borderBottom=edges&4?'0.5px solid var(--separator,#c6c6c8)':''
      break
    }
    case 'sectionHeader':
    case 'sectionFooter':
      style.alignItems = 'flex-start'
      break
    case 'fitting':
      el.axes = Number(value)
      style.display = 'grid'
      style.contain = el.axes === 3 ? 'size' : el.axes === 2 ? 'inline-size' : ''
      if (el.axes & (row ? 2 : 1)) style.flexBasis = '0px'
      style.gridTemplateRows = el.axes & 1 ? 'minmax(0,1fr)' : 'auto'
      style.gridTemplateColumns = el.axes & 2 ? 'minmax(0,1fr)' : 'auto'
      break
    case 'candidate':
      el.inert = value !== '1'
      break
    case 'sheet':
      style.alignItems = 'stretch'
      style.justifyContent = 'flex-start'
      el.dataset.presentation = a
      el.setAttribute('role', a === 'menu' ? 'menu' : a === 'alert' ? 'alertdialog' : 'dialog')
      el.tabIndex = -1
      if (b) el.dataset.anchor = b
      else delete el.dataset.anchor
      el.popoverEdge = a === 'popover' ? c : undefined
      el.popoverPoint = a === 'popover' && d ? d.split(',').map(Number) : undefined
      if (a !== 'menu') el.setAttribute('aria-modal', 'true')
      break
    case 'scroll':
      el.dataset.axis=a
      if(a==='3')style.alignItems='flex-start'
      style.scrollbarWidth = b === '0' ? 'none' : ''
      style.flexDirection = a === '2' ? 'row' : 'column'
      style.minWidth = '0'
      style.overflow = 'auto'
      style.minHeight = '0'
      style.flexBasis = a === '2' ? 'auto' : '0px'
      style.justifyContent = 'flex-start'
      break
    case 'space':
      style[row ? 'minWidth' : 'minHeight'] = value==='auto'?'var(--spacer-minimum,0px)':px(value)
      break
    case 'divider':
      el.dataset.axis = row ? 'vertical' : 'horizontal'
      break
    case 'padding': {
      const sides=value.split(' ').map(Number)
      const asymmetric=sides.length===4 && sides[1]!==sides[3]
      // A pair of adjacent hairlines should leave a physical pixel between
      // opaque cells, including in a 1× browser screenshot.
      const halfPixel=.5/(globalThis.devicePixelRatio||1)
      for(let i=0;i<sides.length;i++)if(sides[i]>0&&sides[i]<halfPixel)sides[i]=halfPixel
      style.paddingInline=style.marginInline=''
      style.padding = sides.map(n=>px(Math.max(0,n))).join(' ')
      style.margin = sides.some(n=>n<0)?sides.map(n=>px(Math.min(0,n))).join(' '):''
      if(asymmetric){
        style.paddingInline=[sides[3],sides[1]].map(n=>px(Math.max(0,n))).join(' ')
        style.marginInline=[sides[3],sides[1]].map(n=>px(Math.min(0,n))).join(' ')
      }
      break
    }
    case 'background': {
      const row = value.startsWith('row ')
      const paint = tint(row ? value.slice(4) : value)
      el.toggleAttribute('data-row-background',row)
      style.backgroundColor = paint
      style.setProperty('--surface', paint)
      break
    }
    case 'color':
      style.color = tint(value)
      if (value === 'tint') style.removeProperty('--ink')
      else style.setProperty('--ink', tint(value))
      break
    case 'flexible': {
      const fillWidth = !(flags & 4096) && (flags & (128|1)) && +a >= 0
      const fillHeight = !viewport && !(flags & 4096) && (flags & (128|2)) && +b >= 0
      style.width = fillWidth ? px(a) : ''
      style.height = fillHeight ? px(b) : ''
      style.maxWidth = fillWidth ? '100%' : +a >= 0 ? px(a) : ''
      // Vertical flex growth must respect a finite SwiftUI maximum even
      // when the parent offers more space than the initial frame.
      style.maxHeight = fillHeight ? 'min(100%, '+px(b)+')' : +b >= 0 ? px(b) : ''
      if (c) align(c)
      break
    }
    case 'wide':
      style.width = !(flags & 4096) && (flags & 1) && a && +a >= 0 ? px(a) : ''
      style.maxWidth = style.width ? '100%' : a && +a >= 0 ? px(a) : ''
      if((flags&4096)&&!row&&a&&+a>=0){
        style.width='100%'
        style.alignSelf='center'
      }
      if (b) align(b)
      break
    case 'frame':
      style.width = +b >= 0 ? px(b) : flags&128 && +c>=0 ? px(c) : ''
      style.height = +c >= 0 ? px(c) : flags&128 && +b>=0 ? px(b) : ''
      if (d) align(d)
      break
    case 'radius':
      style.borderRadius = px(value)
      style.overflow = 'hidden'
      break
    case 'opacity':
      style.opacity = Number(value)
      break
    case 'size':
      style.fontSize = px(value)
      style.lineHeight = '1.2'
      break
    case 'weight':
      style.fontWeight = weights[value]
      break
    case 'textStyle':
      style.letterSpacing=a==='tracking'?px(b):''
      style.lineHeight=a==='lineSpacing'?'calc(1.2em + '+px(b)+')':''
      style.verticalAlign=a==='baseline'?px(b):''
      style.translate=a==='baseline' && !el.closest('[data-effect=inlineText]')?'0 '+px(-b):''
      style.fontFamily = a === 'design' ? {
        rounded: 'ui-rounded, system-ui, sans-serif',
        serif: 'ui-serif, Georgia, serif',
        monospaced: 'ui-monospace, monospace',
      }[b] || '' : ''
      style.fontVariantNumeric = a === 'digits' ? 'tabular-nums' : ''
      style.fontStyle = a === 'italic' ? 'italic' : ''
      style.textTransform = a === 'case' ? b : ''
      style.textDecorationLine = a === 'strike' ? 'line-through' : a === 'underline' ? 'underline' : ''
      style.textDecorationColor = a === 'strike' || a === 'underline' ? tint(b) : ''
      break
    case 'font': {
      const [points, height] = typeMetrics[value] ?? typeMetrics.body
      style.fontSize = 'calc(' + px(points) + ' * var(--typeScale,1))'
      style.lineHeight = height / (3 * points)
      style.fontWeight = value === 'headline' ? '600' : ''
      break
    }
    case 'submit':
      el.editingChanged = value === 'editing'
      el.submitScope = value === 'scope'
      el.submitTriggers = value === '' ? 1 : Number(value)
      break
    case 'inputOptions':
      el.option = [a,b]
      break
    case 'field':
    case 'formattedField':
    case 'secure':
    case 'editor': {
      const split = value.indexOf('\0')
      const next = value.slice(split + 1)
      const [title, prompt] = value.slice(0, split).split('\u001f')
      el.placeholder = prompt ?? title
      el.setAttribute('aria-label', title || el.placeholder || 'Text editor')
      el.modelText = next
      reconcileText(el)
      break
    }
    case 'slider':
      el.min = a
      el.max = b
      el.step = c
      el.tracksEditing = value.endsWith(' editing')
      if (!el.pending) el.value = d
      sliderFill(el)
      break
    case 'progress':
      el.max = b
      el.value = a
      break
    case 'buttonStyle':
      el.dataset.style = a
      if(a==='shape-roundedRectangle'&&Number.isFinite(+b))el.style.setProperty('--button-radius',b+'px')
      else el.style.removeProperty('--button-radius')
      break
    case 'canvas':
    case 'shape':
      el.instanced = Boolean(flags & 64)
      el.drawing = value
      if(kind==='shape'){
        // A solid rectangle behind the top inset can have a different
        // appearance from the rest of the app. No pixel readback needed.
        const rect=/^rect #([0-9a-f]{6})ff 0(?:\.0+)?$/i.exec(value)
        if(rect){
          const rgb=parseInt(rect[1],16)
          const luma=0.299*(rgb>>16)+0.587*(rgb>>8&255)+0.114*(rgb&255)
          el.dataset.surface=luma<130?'dark':'light'
        }else if(el.dataset.surface)delete el.dataset.surface
      }
      draw(el, tint)
      el.closest('[data-view=shader]')?.gpu?.request()
      break
    case 'image':
      symbol(el, value)
      break
    case 'offset':
      if (c === 'absolute') {
        style.position = 'absolute'
        // SwiftUI positions the center of the measured content. Browsers
        // otherwise wrap the label to the small area right of its center.
        style.width=flags&1?'100%':'max-content'
        style.maxWidth='100%'
        style.height=flags&2?'100%':''
        style.left = px(a)
        style.top = px(b)
        style.transform = 'translate(-50%,-50%)'
      } else {
        if(style.position==='absolute') style.position=style.width=style.maxWidth=style.height=style.top=style.left=''
        style.transform = 'translate(' + px(a) + ',' + px(b) + ')'
      }
      break
    case 'safeArea': {
      const edges=value===''?15:Number(value)
      el.toggleAttribute('data-under-top',!!(edges&1))
      el.toggleAttribute('data-under-bottom',!!(edges&4))
      style.margin=['top','right','bottom','side'].map((edge,i)=>edges&[1,8,4,2][i]?
        'calc(-1 * var(--safe-'+edge+', 0px))':'0').join(' ')
      break
    }
    case 'map':
      el.configureRegion(value,disabled)
      break
    case 'chart':
      chart(el,value)
      break
    case 'swipeRow':
      el.deleteTitle=value
      el.inert=disabled
      style.alignItems='stretch'
      break
    case 'pager':
      el.dataset.axis=value
      break
    case 'rotation':
    case 'scale':
      style.transformOrigin=b==null?'':Number(b)*100+'% '+Number(c)*100+'%'
      style.transform = kind==='scale' ? 'scale(' + Number(a) + (d ? ','+Number(d):'') + ')' : 'rotate(' + Number(a) + 'rad)'
      break
    case 'clipped':
      style.overflow = 'hidden'
      break
    case 'hit':
      el.toggleAttribute('data-no-hit',value!=='true')
      style.pointerEvents = value === 'true' ? '' : 'none'
      break
    case 'accessibility':
      if (value.startsWith('identifier ')) {
        el.dataset.identifier = value.slice(11)
        break
      }
      if (value.startsWith('label ')) {
        el.removeAttribute('aria-hidden')
        el.setAttribute('aria-label', value.slice(6))
      } else {
        el.removeAttribute('aria-label')
        el.setAttribute('aria-hidden', value)
      }
      break
    case 'lineLimit':
      el.toggleAttribute('data-single-line',value==='1')
      style.display = '-webkit-box'
      style.webkitBoxOrient = 'vertical'
      style.webkitLineClamp = value === 'none' ? 'none' : String(Math.max(1,Number(value)||1))
      style.setProperty('--line-limit',style.webkitLineClamp)
      style.overflow = value === 'none' ? '' : 'hidden'
      break
    case 'shadow':
      style.filter = 'drop-shadow(' + px(c) + ' ' + px(d) + ' ' + px(b) + ' ' + tint(a) + ')'
      break
    case 'hidden':
      style.visibility = 'hidden'
      break
    case 'gesture':
      el.simultaneous = value.endsWith(' simultaneous')
      el.gesturePriority = value.endsWith(' priority')
      el.recognizer = b === undefined ? ['drag', Number(a)] : [a, Math.max(0, Number(b)), Number(c)]
      el.toggleAttribute('data-drag-threshold',['drag','tapDrag'].includes(el.recognizer[0]) && el.recognizer[1]>0)
      el.toggleAttribute('data-two-finger',['zoom','turn'].includes(el.recognizer[0]))
      break
    case 'contentShape':
      style.clipPath = value === 'circle' ? 'circle(closest-side)' : ''
      break
    case 'probe':
      el.coordinate = value
      style.display = 'none'
      break
    case 'geometry':
      style.position = 'relative'
      style.alignItems = style.justifyContent = 'flex-start'
      style.contain = 'size'
      break
  }
}

// One outstanding frame per worker. Coalesce pointer samples, measurements and animation
// ticks under load, but never drop a button click, a drag boundary, or a field commit.
export function mount(
  screen,
  worker,
  bytes,
  onReady,
  onFailure,
  scope = 'offline:' + location.pathname,
  files = [],
  environment,
  tuning,
  {origins,samples,responseSet:initialResponses,launch} = {},
) {
  const images = imageIndex(files,devicePixelRatio,artworkDecoder())
  const onShortcut=event=>appShortcut(event,send)
  screen.addEventListener('keydown',onShortcut)
  const strings = languages(files)
  const stringTable=locale=>{
    const table=strings.table(locale)
    return table&&strings.available.length?table+'\0\x1flanguages\0'+strings.available.join(','):table
  }
  let scheme = -1
  const dark = () => scheme < 0 ? Boolean(environment?.[6]) : Boolean(scheme)
  function syncAppearance(){
    screen.classList.toggle('dark',dark())
    screen.parentElement?.querySelector('.system-bar')?.classList.toggle('dark',dark())
    if (images.size)
      for (const img of screen.querySelectorAll('[data-view=asset] img')) {
        const asset = resolveAsset(img.alt)
        if (asset && img.src !== asset.url) {
          setAsset(img,asset)
          if(img.parentElement.dataset.template) img.parentElement.style.maskImage = 'url("'+asset.url+'")'
        }
      }
    for (const shape of screen.querySelectorAll('[data-view=shape],[data-view=canvas]')) draw(shape, tint)
    for (const plot of screen.querySelectorAll('[data-view=chart]')) plot.repaintChart?.()
    backgrounds.attach(screen)
  }
  function setAsset(image, {url,ratio}) {
    const surface=image.parentElement
    const effect=surface?.closest('[data-view=shader]')
    if(effect)image.addEventListener('load',()=>effect.gpu?.request(),{once:true})
    if(surface?.dataset.fit==='tile'){
      surface.style.backgroundImage='url("'+url+'")'
      image.style.opacity='0'
    }else if(surface){
      surface.style.backgroundImage=''
      surface.style.backgroundSize=''
    }
    // Native asset catalog dimensions are measured in points. For an
    // unscaled Image, @2x artwork must occupy only half as many CSS pixels.
    if (image.parentElement?.dataset.fit === 'auto') {
      image.onload=()=>{ image.width=Math.round(image.naturalWidth/ratio) }
    }else{
      // A scroll view proposes an unconstrained height. Absolutely positioned
      // content has no intrinsic size there. Restore the decoded aspect ratio
      // unless a row, frame, overlay or explicit aspect already sizes it.
      image.onload=()=>{
        const asset=image.parentElement
        if(!asset||!image.naturalHeight)return
        if(asset.dataset.fit==='tile')asset.style.backgroundSize=(image.naturalWidth/ratio)+'px '+(image.naturalHeight/ratio)+'px'
        asset.style.setProperty('--image-ratio',image.naturalWidth+'/'+image.naturalHeight)
        let parent=asset.parentElement
        while(parent && parent!==screen){
          const {view}=parent.dataset
          if(view==='scroll'){
            if(parent.dataset.axis==='1')asset.setAttribute('data-ideal-height','')
            break
          }
          if(view==='h'||view==='z'||view==='grid'||view==='list'||view==='button'||view==='geometry'||
             view==='decorated'||parent.style.aspectRatio||parent.style.height)break
          parent=parent.parentElement
        }
      }
    }
    image.src=url
  }
  const resolveAsset = (name) =>
    (dark() && images.get(name + '@dark')) ||
    images.get(name) ||
    images.get(name + '@dark')
  // Decode only on first use. A static Canvas needs a repaint after the
  // asynchronous decode, even when no Swift state or timer changes.
  const redraws=new Set()
  let repaint
  function resolveImage(name,host){
    const asset=resolveAsset(name)
    if(!asset)return
    if(!asset.image){
      const image=asset.image=new Image()
      asset.waiters=new Set()
      image.onload=image.onerror=()=>{
        image.onload=image.onerror=null
        if(!stopped && image.naturalWidth){
          for(const el of asset.waiters)redraws.add(el)
          repaint??=requestAnimationFrame(()=>{
            repaint=undefined
            for(const el of redraws)if(el.isConnected && nodes.has(el.nodeID)){
              if(el.dataset.view==='shader'||el.dataset.view==='scene3D')el.gpu?.request()
              else draw(el,tint)
            }
            redraws.clear()
          })
        }
        asset.waiters=null
      }
      image.src=asset.url
    }
    if(asset.image.complete && asset.image.naturalWidth)return asset
    asset.waiters?.add(host)
  }
  const preferences = appPreferences(scope)
  let ready = false,
    busy = false,
    stopped = false,
    request
  const budget=workerBudget(()=>fail('Swift stopped responding. Check for an infinite loop.'))
  const devices = deviceSession(send)
  const sounds=audioPlayback(screen)
  const downloads=previewRequests(send,origins,files,(responseSet,images)=>{
    if(!WebAssembly.Suspending||!WebAssembly.promising)worker.postMessage({responseSet,images})
  },samples,initialResponses)
  downloads.setDisconnected(!!(environment?.[12]&32))
  const documents=documentDialogs(send)
  const queue = []
  const intervals=dateIntervals()
  const clocks = new Map()
  let stats, sent
  let alarm,
    wakeQueued = false
  function scheduleAlarm(ms) {
    if (ms === undefined || wakeQueued) return
    clearTimeout(alarm)
    if (ms >= 0)
      alarm = setTimeout(
        () => {
          wakeQueued = true
          send({ id: 0, phase: 14 })
        },
        Math.min(2147483647, Math.ceil(ms)),
      )
  }
  let frame = 0,
    delayedFrame = 0,
    lastTime = -Infinity,
    interval = Infinity
  function requestFrame(){
    if(stopped||!Number.isFinite(interval)||frame||delayedFrame)return
    const remaining=lastTime+interval-performance.now()
    // Sleeping periodic timelines (e.g. a minute clock behind a paused
    // animation) do not need a requestAnimationFrame callback at 60/120 Hz.
    if(remaining>65){
      delayedFrame=setTimeout(()=>{
        delayedFrame=0
        requestFrame()
      },Math.min(2147483647,remaining-16))
    }else frame=requestAnimationFrame(tick)
  }
  function tick(now) {
    frame = 0
    if (stopped || !Number.isFinite(interval)) return
    if (!busy && screen.offsetWidth && now - lastTime + 0.5 >= interval) {
      lastTime = now
      send({ id: 0, phase: 7, x: (performance.timeOrigin + now) / 1000 - 978307200 })
    }
    requestFrame()
  }
  function schedule(id, seconds) {
    if (seconds >= 0) clocks.set(id, seconds * 1000)
    else clocks.delete(id)
  }
  function refreshClocks() {
    interval = Infinity
    for (const [id, ms] of clocks) {
      if (!nodes.get(id)?.closest('[hidden],[data-view=candidate][inert],[data-view=page]:not(:last-child)'))
        interval = Math.min(interval, ms)
    }
    clearTimeout(delayedFrame)
    delayedFrame=0
    requestFrame()
  }
  const nodes = new Map([[0, document.createElement('div')]])
  // Inspect unscaled CSS pixels after layout. Hidden alternatives participate
  // in measurement but never take focus. At most one index crosses the worker
  // boundary per ViewThatFits, even when every child has changed size.
  function measureFits(groups, measurements) {
    for (const group of groups) {
      // Only the proposed axes are constrained. The unselected candidates
      // are out of flow, so the other axis can start at zero.
      if (!group?.isConnected || (group.axes&2 && !group.clientWidth) || (group.axes&1 && !group.clientHeight)) continue
      let index = 0
      for (const child of group.children) {
        if (child.dataset.view !== 'candidate') continue
        if ((!(group.axes & 2) || child.offsetWidth <= group.clientWidth + 1)
          && (!(group.axes & 1) || child.offsetHeight <= group.clientHeight + 1)) break
        index++
      }
      index = Math.min(index, group.childElementCount - 1)
      if (index >= 0 && group.choice !== index) {
        group.choice = index
        measurements.push({id:group.nodeID,x:index,y:0})
      }
    }
  }
  const coordinates = coordinateReader(screen, send)
  const positions = scrollPositions(send)
  let stopDrag=localDrag(screen,send)
  const layouts = layoutParents(send)
  const ratios = boundedRatios()
  const backgrounds = pageBackgrounds()
  const sizes = new ResizeObserver((records) => {
    coordinates.schedule()
    const measurements = []
    let fit
    for (const {
      target,
      contentRect: { width, height },
    } of records) {
      if (!nodes.has(target.nodeID)) continue
      const emptyReader=target.dataset.view==='geometry'&&(!width||!height)&&target.getClientRects().length
      const singleAxis=target.dataset.view==='fitting' &&
        (target.axes===2&&width || target.axes===1&&height)
      if ((!width || !height) && !emptyReader && !singleAxis) {
        // Hidden pages do not need a GPU frame loop. Repaint on the next reveal.
        target.logicalWidth = target.logicalHeight = 0
        continue
      }
      if (width === target.logicalWidth && height === target.logicalHeight) continue
      target.logicalWidth = width
      target.logicalHeight = height
      if(target.dataset.effect==='collectionRow'){
        target.closest('[data-effect=collectionView]')?.hostedList?.changed()
        continue
      }
      target.hostedList?.changed()
      if(target.resizeThumbnail){
        target.resizeThumbnail(width,height)
        continue
      }
      if(target.fitLabel){
        target.fitLabel()
        continue
      }
      if(target.repaintChart){
        target.repaintChart()
        continue
      }
      if(target.repaintRegion) {
        target.repaintRegion()
        continue
      }
      if (target.dataset.view==='wheel'||target.dataset.view==='dateField'){
        target.alignWheel?.()
        continue
      }
      if (target.dataset.view === 'fitting' || target.dataset.view === 'candidate') {
        ;(fit ??= new Set()).add(target.dataset.view === 'fitting' ? target : target.parentElement)
        continue
      }
      if (target.dataset.view === 'uiHost') {
        layout(target)
        continue
      }
      if (target.gpu?.resize) {
        target.gpu.resize(width, height)
        continue
      }
      if (target.drawing !== undefined) {
        draw(target, tint)
        target.closest('[data-view=shader]')?.gpu?.request()
      }
      if (target.dataset.view !== 'shape')
        measurements.push({ id: target.nodeID, x: width, y: height })
    }
    if (fit) measureFits(fit,measurements)
    if (measurements.length) send({ phase: 6, measurements })
  })
  function stop() {
    stopped = true
    screen.removeEventListener('keydown',onShortcut)
    clearTimeout(alarm)
    budget.pause()
    clearTimeout(delayedFrame)
    cancelAnimationFrame(frame)
    sizes.disconnect()
    intervals.stop()
    coordinates.stop()
    positions.stop()
    stopDrag()
    layouts.stop()
    backgrounds.stop()
    cancelAnimationFrame(repaint)
    redraws.clear()
    for (const el of nodes.values()) {
      el.cancelKeyboard?.()
      el.movie?.stop()
      el.stopVector?.()
      el.stopSpeech?.()
      el.stopCapture?.()
      el.hostedList?.stop()
      el.visibilityObserver?.disconnect()
      el.cancelGesture?.()
      el.cancelWheel?.()
      el.gpu?.dispose()
      el.motion?.cancel()
    }
    modals.stop()
    downloads.stop()
    sounds.stop()
    documents.stop()
    devices.stop()
    worker.terminate()
  }
  function fail(message) {
    if (stopped) return
    stop()
    onFailure(Object.assign(Error(message),{crash:true,action:lastAction}))
  }
  let reads,latestFocus,lastAction
  function pump() {
    if (busy || stopped || !queue.length) return
    request = queue.shift()
    busy = true
    if((request.phase===0||request.phase===1)&&nodes.has(request.id)){
      const el=nodes.get(request.id)
      // Describe the control for crash reports, never the text typed into it.
      const label=(el.getAttribute('aria-label')||el.placeholder||(request.phase===0?el.innerText:'')||'').replace(/\s+/g,' ').trim().slice(0,80)
      lastAction=(request.phase===0?'activated ':'edited ')+(label?'"'+label+'"':'an unlabeled control')
    }
    reads=0
    budget.start()
    if (stats) {
      sent = performance.now()
      request.trace = true
    }
    if(request.phase===17 && request.bytes) worker.postMessage(request,[request.bytes.buffer])
    else worker.postMessage(request)
  }
  function send(msg) {
    if (stopped) return
    const tail = queue.at(-1)
    if (
      (msg.phase === 3 || msg.phase === 6 || msg.phase === 7 || msg.phase === 16 ||
       msg.phase === 24 || msg.phase === 28) &&
      tail?.phase === msg.phase &&
      tail.id === msg.id
    ) {
      if (msg.phase === 6) {
        const combined = new Map(tail.measurements.map((item) => [item.id, item]))
        for (const item of msg.measurements) combined.set(item.id, item)
        msg.measurements = Array.from(combined.values())
      }
      queue[queue.length - 1] = msg
    } else queue.push(msg)
    pump()
  }
  const pendingPlots=new Map()
  function reportPlot(id,plot){
    if(!pendingPlots.size)queueMicrotask(()=>{
      const measurements=[]
      for(const [id,plot] of pendingPlots)if(nodes.has(id))measurements.push({id,plot})
      pendingPlots.clear()
      if(measurements.length)send({phase:6,measurements})
    })
    pendingPlots.set(id,plot)
  }
  function create(id, kind) {
    const el = document.createElement(tags[kind] || 'div')
    el.nodeID = id
    el.dataset.view = kind
    nodes.set(id, el)
    if (kind === 'probe') coordinates.add(el)
    if(kind==='pager') pager(el,id,send)
    if(kind==='chart'){
      sizes.observe(el)
      el.selectChart=x=>send({id,phase:0,x})
      el.setChartPose=(x,y)=>send({id,phase:0,x,y})
      el.measureChart=plot=>{
        if(!plot.every(Number.isFinite)||plot.every((n,i)=>el.plotMetrics?.[i]===n))return
        el.plotMetrics=plot
        reportPlot(id,plot)
      }
    }
    if(kind==='swipeRow')swipeRow(el,id,send)
    if(kind==='buttonStyle'){
      // Press state belongs to the label. Only a click invokes the Swift action.
      let pressed
      function down(event){
        if(pressed || el.dataset.style!=='custom')return
        const button=event.target.closest('button')
        if(button?.parentElement!==el || button.disabled)return
        pressed=button.nodeID
        send({id:pressed,phase:20,x:1})
      }
      function up(){
        if(!pressed)return
        send({id:pressed,phase:20,x:0})
        pressed=undefined
      }
      el.onpointerdown=e=>{if(e.isPrimary && e.button===0)down(e)}
      el.onpointerup=el.onpointercancel=el.onlostpointercapture=el.onpointerleave=el.onfocusout=up
      el.onkeydown=e=>{if(e.key===' '||e.key==='Enter')down(e)}
      el.onkeyup=e=>{if(e.key===' '||e.key==='Enter')up()}
    }
    if(kind==='map'){
      regionControl(el,id,send)
      sizes.observe(el)
    }
    if (kind === 'button' || kind === 'toggle') {
      // A blur can rebuild a filtered collection with new row IDs before
      // the click reaches Swift. Dispatch the selection before ending search.
      el.onmousedown = event => {
        if (event.button===0 && document.activeElement?.closest('[data-effect="search"]') &&
            event.target.closest('button')===el) event.preventDefault()
      }
      el.onclick = event => {
        // Controls in a custom NavigationLink label handle their own tap.
        if(event.target.closest('button')!==el)return
        send({id,phase:0})
        const field=document.activeElement
        if(field?.closest('[data-effect="search"]') && !el.closest('[data-effect="search"]'))field.blur()
      }
    }
    if(kind==='tap') el.onclick=(event)=>{
      if(event.target.closest('button,input,textarea,select,[role=listbox],[data-view=tap],[data-view=gesture]')===el)
        send({id,phase:0})
    }
    if (kind === 'field' || kind === 'formattedField' || kind === 'editor' || kind === 'slider' || kind === 'secure') {
      if (kind === 'formattedField') {
        el.onblur = () => send({ id, phase: 17 })
        el.onkeydown = (e) => {
          if (e.key === 'Enter' && !e.isComposing) el.blur()
        }
      }
      if (kind === 'slider') {
        el.type = 'range'
        const editing=active=>{
          if(!el.tracksEditing||!!el.editing===active)return
          el.editing=active
          send({id,phase:active?2:4,x:el.valueAsNumber})
        }
        el.addEventListener('pointerdown',()=>editing(true))
        el.addEventListener('keydown',event=>{
          if(/^(Arrow|Home|End|Page)/.test(event.key))editing(true)
        })
        for(const type of ['keyup','blur','pointerup','pointercancel','lostpointercapture'])
          el.addEventListener(type,()=>editing(false))
      }
      if (kind === 'secure') el.type = 'password'
      el.pending = 0
      el.oncompositionstart = () => {
        el.composing = true
      }
      el.oncompositionend = () => {
        el.composing = false
        el.oninput()
      }
      el.oninput = () => {
        if (el.composing) return
        if (kind === 'slider') sliderFill(el)
        el.pending++
        send(
          kind === 'slider'
            ? { id, phase: 1, x: el.valueAsNumber, text: '' }
            : { id, phase: 1, text: el.value },
        )
      }
    }
    // Multiple keyboard/wheel edits may be ahead of Swift. Keep using the
    // newest requested value until its reply, even across layout passes or
    // a binding that rejects an edit and sends an empty patch.
    function sendWheel(msg){
      el.wheelPending=(el.wheelPending||0)+1
      send(msg)
    }
    if (kind === 'dateField') dateEvents(el, id, msg=>msg.phase===0?sendWheel(msg):send(msg))
    if(kind==='wheel'){
      wheelEvents(el,id,sendWheel)
      sizes.observe(el)
    }
    if (kind === 'segments' || kind === 'inlinePicker') segmentEvents(el, id, send)
    if (kind === 'toolbar')
      el.onmousedown = (e) => {
        // Focus-driven buttons can disappear between mousedown and click.
        if (el.closest('[data-view=page],#screen')?.contains(document.activeElement)
          && document.activeElement?.matches('input,textarea')) e.preventDefault()
      }
    if (kind === 'tabBar'){
      choiceKeys(el)
      el.addEventListener('keydown',e=>{
        if(!e.altKey||!/^Arrow(Left|Right|Up|Down)$/.test(e.key))return
        const button=e.target.closest('button[data-movable]')
        if(!button)return
        e.preventDefault()
        e.stopPropagation()
        send({id,phase:0,x:[...el.children].indexOf(button),y:/Up|Left/.test(e.key)?-1:1})
      })
    }
    if (kind === 'picker') {
      el.pending = 0
      el.onchange = () => {
        el.pending++
        send({ id, phase: 1, x: el.selectedIndex, text: '' })
      }
    }
    if (kind === 'submit') {
      el.addEventListener('focusin', () => {
        if (el.editingChanged) send({ id, phase: 15, x: 1 })
      })
      el.addEventListener('focusout', (event) => {
        if (el.editingChanged && !el.contains(event.relatedTarget)) send({ id, phase: 15, x: 0 })
      })
      el.onkeydown = (event) => {
        if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229 && event.target.tagName === 'INPUT') {
          event.preventDefault()
          if (el.editingChanged) {
            // Let a surrounding onCommit receive Return before ending this editing session.
            const input = event.target
            queueMicrotask(() => { if (document.activeElement === input) input.blur() })
            return
          }
          if (el.submitScope) return event.stopPropagation()
          const trigger = event.target.closest('[data-effect="search"]') ? 2 : 1
          if (el.submitTriggers & trigger) send({ id, phase: 0 })
        }
      }
    }
    if (kind === 'focus') {
      // The browser has already moved focus when this event is queued.
      // Do not let a Swift frame for an earlier field steal the next key.
      const change=x=>{
        latestFocus={id,phase:15,x}
        send(latestFocus)
      }
      el.addEventListener('focusin', () => {
        if (!el.focusTarget || latestFocus) change(1)
      })
      el.addEventListener('focusout', (e) => {
        if (!el.contains(e.relatedTarget)) change(0)
      })
    }
    if (kind === 'sheet') el.onclick = (event) => event.stopPropagation()
    if (kind === 'menu') {
      el.onclick = (event) => {
        event.stopPropagation()
        send({ id, phase: el.stopPrimary ? 1:0 })
      }
      el.onkeydown = (event) => {
        if (event.key !== 'ArrowDown' || el.closest('[role=menu]')) return
        event.preventDefault()
        send({id,phase:0})
      }
    }
    if (kind === 'gesture') gestures(el, send)
    if (kind === 'navigation') navigationEdge(el,send)
    if (kind === 'canvas'||kind==='shader'||kind==='scene3D') el.resolveImage=resolveImage
    if (['canvas', 'shape', 'scene3D', 'shader'].includes(kind))
      el.append(document.createElement('canvas'))
    if (['geometry', 'canvas', 'shape', 'uiHost', 'scene3D', 'shader','fitting','candidate'].includes(kind))
      sizes.observe(el)
    return el
  }
  const modals = presentations(send)
  const implicitMotions=new Map()
  const matched=new Set()
  function apply(buffer, transaction) {
    const ops = new Uint32Array(buffer)
    let scopes=implicitMotions.size?new Map(implicitMotions):undefined,
      dirty,
      tabs,
      resized,
      focus,
      labels,
      inputOptions,
      fit,
      checkModal = false,
      clockChanged = false
    const match=matchPositions(matched,transaction,scopes)
    function invalidate(el) {
      if (el?.dataset.view === 'uiLayer') el = el.parentElement
      if (el?.dataset.view === 'uiHost') (dirty ??= new Set()).add(el)
    }
    let i = 0
    while (i < ops.length) {
      const op = ops[i++],
        id = ops[i++]
      if (op === 1) {
        const tag = ops[i++],
          kind = names[tag & 0x3fffffff],
          flags = ops[i++],
          len = ops[i++]
        const value =
          kind === 'canvas'
            ? new Uint32Array(buffer, i * 4, len / 4)
            : utf8.decode(new Uint8Array(buffer, i * 4, len))
        i += Math.ceil(len / 4)
        const el = nodes.get(id) || create(id, kind)
        if (kind === 'effect' && /^scene(?:Mesh|Model|Clip|Image [a-z]+)\0/.test(value)) {
          el.sceneResource = sceneResource(value, model)
          el.style.display = 'none'
          continue
        }
        if(tag>>>30 || el.explicitDirection){
          el.explicitDirection=tag>>>30
          if(el.explicitDirection)el.dir=tag>>>31?'rtl':'ltr'
          else el.removeAttribute('dir')
        }
        if (kind === 'motion' && !value) {
          implicitMotions.delete(el)
          scopes?.delete(el)
        } else if (kind === 'motion') {
          const fields = value.split(' ').slice(1).map(Number)
          const options=timing(fields)
          if(value.startsWith('always ')) implicitMotions.set(el,options)
          else implicitMotions.delete(el)
          ;(scopes ??= new Map()).set(el, options)
        }
        const animate =
          (transaction || scopes || el.motion) && beforeChange(el, kind, transaction, scopes)
        if(kind==='text' && (transaction||scopes)) textTransition(el,transaction,scopes)
        configure(el, kind, value, flags)
        if(kind==='clipShape'){
          if(value.startsWith('path ')||value.startsWith('evenodd '))sizes.observe(el)
          else sizes.unobserve(el)
        }
        if(kind==='image'||kind==='asset')el.closest('[data-view=shader]')?.gpu?.request()
        if(kind==='toolbar'){
          const pattern=value.split('\0')[1]
          const asset=pattern&&resolveAsset(pattern)
          el.style.backgroundImage=asset?'url("'+asset.url+'")':''
        }
        if(kind==='menu'){
          const primary=value.endsWith(' primary')
          if(primary&&!el.stopPrimary)el.stopPrimary=contextActions(el,id,send)
          else if(!primary&&el.stopPrimary){el.stopPrimary();el.stopPrimary=null}
        }
        if(kind==='dateField'&&el.alignWheel)sizes.observe(el)
        if(kind==='pageDots') pageDots(el,value,id,send,Boolean(flags&8))
        if(kind==='effect') {
          const prev=el.dataset.effect
          if(prev==='video' && !value.startsWith('video ')){el.movie?.stop();el.movie=undefined}
          if(prev==='interval')intervals.remove(el)
          if(value.startsWith('interval '))intervals.set(el,value)
          if(prev==='lottie'){el.stopVector?.();el.stopVector=undefined}
          if(prev==='speech'&&!el.stopSpeech?.update(value)){el.stopSpeech?.();el.stopSpeech=undefined}
          if(prev==='captureWindow'){el.stopCapture?.();el.stopCapture=undefined}
          if(prev==='colorPicker' && !value.startsWith('colorPicker '))el.replaceChildren()
          if (el.removeHandle) {
            el.removeHandle()
            el.removeHandle=undefined
          }
          if(prev==='refresh' && !value.startsWith('refresh ')){
            el.removeRefresh?.()
            el.removeRefresh=undefined
          }
          modifier(el,value,sizes,transaction,scopes)
          ratios.set(el)
          if(prev==='scrollVisibility'&&el.dataset.effect!=='scrollVisibility'){
            el.visibilityObserver?.disconnect()
            el.visibilityObserver=null
          }
          if(el.dataset.effect==='scrollVisibility'){
            const threshold=Number(value.split(' ')[1])
            if(!el.visibilityObserver||el.visibilityThreshold!==threshold){
              el.visibilityObserver?.disconnect()
              el.visibilityThreshold=threshold
              let last
              const observer=el.visibilityObserver=new IntersectionObserver(entries=>{
                if(stopped||el.visibilityObserver!==observer||!el.isConnected)return
                const latest=entries.at(-1)
                const visible=latest.isIntersecting&&latest.intersectionRatio>=threshold
                if(last===visible)return
                last=visible
                send({id,phase:0,x:visible?1:0})
              // The first render can be assembled in a detached staging
              // container. Use the scroll ancestor when already mounted.
              // Otherwise the viewport accounts for all clipping ancestors.
              },{root:el.closest('[data-view="scroll"],[data-view="list"]'),threshold})
              observer.observe(el)
            }
          }
          if(prev==='textView'&&el.dataset.effect!=='textView'){
            el.textInput?.stop()
            el.textInput=null
          }
          if(el.dataset.effect==='textView'){
            el.textInput??=textView(el,id,send,devices,weights)
            el.textInput.update(value)
          }
          if(el.dataset.effect==='inputAccessory')el.onmousedown=e=>{
            if(e.target.closest('button,[data-view=tap]'))e.preventDefault()
          }
          else if(prev==='inputAccessory')el.onmousedown=null
          if(el.dataset.effect==='visualEffect')sizes.observe(el)
          else if(prev==='visualEffect')sizes.unobserve(el)
          if(el.dataset.effect==='video')videoPlayer(el,value,downloads,files,event=>send({id,phase:31,...event}))
          if(el.dataset.effect==='lottie')el.stopVector=vectorAnimation(el,value,files,reduceMotion)
          if(el.dataset.effect==='speech'&&!el.stopSpeech)el.stopSpeech=speechRequest(value,x=>send({id,phase:0,x}))
          if(el.dataset.effect==='captureWindow'){
            el.style.display='none'
            el.stopCapture=windowCapture(screen,()=>send({id,phase:0}))
          }
          if(el.hostedList&&el.dataset.effect!=='collectionView'){
            el.hostedList.stop()
            el.hostedList=null
          }
          if(el.dataset.effect==='collectionView'){
            el.hostedList??=collectionView(el,send)
            el.hostedList.update(value)
          }
          if(el.dataset.effect==='collectionRow'){
            el.collectionIndex=value.slice('collectionRow '.length)
            queueMicrotask(()=>el.closest('[data-effect=collectionView]')?.hostedList?.changed())
          }
          if(prev==='layoutRoot'||el.dataset.effect==='layoutRoot')layouts.set(el)
          if (el.dataset.effect.startsWith('scroll') || prev?.startsWith('scroll') ||
              el.dataset.effect==='containerFrame' || prev==='containerFrame') positions.set(el,value)
          if(el.dataset.effect==='colorPicker')colorPicker(el,value,Boolean(flags&8),send)
          if(el.dataset.effect==='moveHandle'){
            el.removeHandle=moveHandle(el,id,send,value,Boolean(flags&8))
          }
          if(el.dataset.effect==='minimizeToolbar'||prev==='minimizeToolbar'){
            el.stopMinimize?.()
            el.stopMinimize=minimizeToolbar(el,value)
          }
          if(el.dataset.effect==='refresh'){
            el.removeRefresh??=refreshControl(el,id,send)
            el.setAttribute('aria-busy',String(el.dataset.mode==='busy'))
          }
          if((prev==='accessDefault'||prev==='adjustable')&&el.dataset.effect!==prev){
            el.onclick=null
            el.onkeydown=null
            for(const name of ['tabindex','aria-keyshortcuts','aria-label','aria-description','aria-pressed','aria-disabled','aria-valuenow','aria-valuetext'])el.removeAttribute(name)
            if(['button','spinbutton'].includes(el.getAttribute('role')))el.removeAttribute('role')
          }
          if(el.dataset.effect==='adjustable'){
            el.tabIndex=flags&8?-1:0
            el.setAttribute('role','spinbutton')
            el.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown')
            el.setAttribute('aria-disabled',String(Boolean(flags&8)))
            el.onkeydown=event=>{
              if(event.target!==el||flags&8||!['ArrowUp','ArrowDown'].includes(event.key))return
              event.preventDefault()
              event.stopPropagation()
              send({id,phase:0,x:event.key==='ArrowUp'?1:-1})
            }
          }else if(el.dataset.effect==='accessDefault'){
            el.tabIndex=flags&8?-1:0
            el.setAttribute('aria-disabled',String(Boolean(flags&8)))
            el.onkeydown=event=>{
              if(event.target!==el||event.repeat||!['Enter',' '].includes(event.key)||flags&8)return
              event.preventDefault()
              event.stopPropagation()
              send({id,phase:0})
            }
            // A physical click is already handled by the inner tap gesture.
            el.onclick=event=>{
              if(event.target===el&&!(flags&8))send({id,phase:0})
            }
          } else if(el.dataset.effect === 'accessAction') {
            // Keep the ordinary controls inside the group independently
            // focusable. Only Enter on the group invokes the custom action.
            el.tabIndex=flags&8 ? -1 : 0
            el.setAttribute('role','group')
            el.setAttribute('aria-label',value.slice(13))
            el.setAttribute('aria-keyshortcuts','Enter')
            el.onkeydown=event=>{
              if(event.target!==el || event.repeat || event.key!=='Enter' || flags&8)return
              event.preventDefault()
              event.stopPropagation()
              send({id,phase:0})
            }
          }else if(prev==='accessAction'){
            el.onkeydown=null
            for(const name of ['tabindex','aria-label','aria-keyshortcuts'])el.removeAttribute(name)
            if(el.getAttribute('role')==='group' && !['accessible','accessValue','accessHint'].includes(el.dataset.effect))el.removeAttribute('role')
          }
          if(el.dataset.effect==='announcement'){
            el.setAttribute('role','status')
            el.setAttribute('aria-live','polite')
            el.setAttribute('aria-atomic','true')
            const text=value.slice(value.indexOf(' ',13)+1)
            queueMicrotask(()=>{if(el.isConnected && el.dataset.effect==='announcement')el.textContent=text})
          }else if(prev==='announcement'){
            el.removeAttribute('aria-live')
            el.removeAttribute('aria-atomic')
            if(el.getAttribute('role')==='status')el.removeAttribute('role')
            if(el.firstChild?.nodeType===3)el.firstChild.remove()
          }
          if (el.dataset.effect === 'scrollReader') scrollCommand(el, value)
          if (el.dataset.effect === 'hostWindow' && prev !== 'hostWindow') {
            const editing = target => target?.matches?.('textarea,input:not([type=range],[type=checkbox])')
            el.onpointerdown = event => {
              if (el.dataset.mode==='1' && !editing(event.target)) send({id,phase:22})
            }
          } else if (prev === 'hostWindow' && el.dataset.effect !== prev) {
            el.onpointerdown = null
          }
          if(el.dataset.effect==='matched'){
            matched.add(el)
            const [, ,fields,x,y,source]=value.split(' ')
            el.matchFields=[+fields,+x,+y]
            el.matchSource=source==='1'
          }else if(prev==='matched'){
            matched.delete(el)
            el.matched?.cancel()
          }
          if(el.dataset.effect==='contextMenu'){
            if(prev!=='contextMenu')el.stopMenu=contextActions(el,id,send)
          }else if(prev==='contextMenu'){
            el.stopMenu?.()
            delete el.stopMenu
          }
          if (prev && (paintsPath(prev)||paintsPath(el.dataset.effect))){
            for(const child of el.querySelectorAll('[data-view=canvas],[data-view=shape]'))draw(child,tint)
          }
        }
        backgrounds.changed(el)
        if (kind === 'candidate') clockChanged = true
        if (kind === 'fitting' && el.isConnected) (fit ??= new Set()).add(el)
        if (animate) animate()
        if (kind === 'accessibility' || el.tagName === 'BUTTON' || kind === 'photoPicker' || kind==='slider' || el.dataset.effect==='traits' || el.dataset.effect==='accessValue' || el.dataset.effect==='accessDefault' || el.dataset.effect==='adjustable' || el.dataset.effect==='accessHint') {
          ;(labels ??= new Set()).add(el)
        }
        if (kind === 'focus') {
          el.accessFocus = value.startsWith('access ')
          el.focusTarget = value === '1' || value === 'access 1'
          ;(focus ??= new Set()).add(el)
        }
        if (kind === 'inputOptions') (inputOptions ??= new Set()).add(el)
        if (kind === 'textStyle' || kind === 'color' || el.dataset.effect==='inkGradient' || el.dataset.effect==='localScheme') {
          if (el.isConnected)
            for (const shape of el.querySelectorAll('[data-view=shape]'))
              if (shape.drawing?.includes('currentColor')) draw(shape, tint)
        }
        if (kind === 'padding' || el.dataset.effect==='slotLayout')layouts.invalidate()
        if (kind === 'sheet' || kind === 'page' || kind === 'tabPage' || el.dataset.effect==='detents' || el.dataset.effect==='dragIndicator' || el.dataset.effect==='presentationBackground' || el.dataset.effect==='sheetRadius') checkModal = true
        // A GeometryReader can change an explicit frame after the initial
        // observer pass. Resolve its existing native subviews in this commit.
        if (kind === 'frame' && el.isConnected) {
          for (const host of el.querySelectorAll('[data-view=uiHost]'))
            (resized ??= new Set()).add(host)
        }
        if (kind === 'asset') {
          const [mode, name] = value.split('\0')
          const [fit,template] = mode.split(' ')
          const asset = resolveAsset(name)
          if (!asset) throw Error('Image not found in this project: ' + name)
          const image = document.createElement('img')
          image.alt = name
          el.dataset.fit = fit
          el.removeAttribute('data-ideal-height')
          el.style.removeProperty('--image-ratio')
          el.dataset.template = asset.symbol ? 'template' : template ?? ''
          el.style.maskImage = el.dataset.template ? 'url("'+asset.url+'")' : ''
          image.style.objectFit = fit === 'auto' ? 'contain' : fit
          el.replaceChildren(image)
          setAsset(image,asset)
        }
        if(kind==='request') downloads.add(el,value)
        if(kind==='document') documents.add(el,value)
        if (kind==='resign') {
          el.hidden=true
          if(value==='watch' && !el.cancelKeyboard){
            // Observe focus only inside this preview. A transfer between
            // fields starts another edit without hiding the keyboard.
            const editing=field=>screen.contains(field) && field?.matches?.('textarea,input:not([type=range],[type=checkbox])')
            const begin=({target,relatedTarget})=>{
              if(editing(target))send({id,phase:21,x:editing(relatedTarget)?2:1,y:target.value.length})
            }
            const end=({target,relatedTarget})=>{
              if(editing(target)&&!editing(relatedTarget))send({id,phase:21,x:0})
            }
            screen.addEventListener('focusin',begin)
            screen.addEventListener('focusout',end)
            el.cancelKeyboard=()=>{
              screen.removeEventListener('focusin',begin)
              screen.removeEventListener('focusout',end)
            }
          }else if(value!=='watch'&&screen.contains(document.activeElement)){
            const field=document.activeElement
            if(value.startsWith('select ')){
              const [,start,end]=value.split(' ').map(Number)
              if(field.selectionStart!=null)field.setSelectionRange(start,end)
            }else field.blur()
          }
        }
        if (kind === 'preference') {
          el.hidden = true
          preferences.save(value)
        }
        if (kind === 'tabBar') (tabs ??= new Set()).add(el)
        if (kind === 'photoPicker' || kind === 'locationRequest' || kind === 'photo')
          devices.update(el, kind, value)
        if (kind === 'uiLayer' || kind === 'uiHost') invalidate(el)
        if (kind === 'text' || kind === 'button') invalidate(el.parentElement)
        if (kind === 'timeline') {
          schedule(id, Number(value))
          clockChanged = true
        }
      } else if (op === 2) {
        const parent = nodes.get(ops[i++]),
          previous = nodes.get(ops[i++])
        const el = nodes.get(id)
        invalidate(parent)
        if (el.dataset.view === 'candidate' && parent.isConnected) (fit ??= new Set()).add(parent)
        if (modals.active) checkModal = true
        if (parent.dataset.view === 'tabBar') (tabs ??= new Set()).add(parent)
        const anchor =
          previous === nodes.get(0) ? parent.firstElementChild : previous.nextElementSibling
        if (anchor !== el) {
          const fresh = !el.parentElement
          if (parent.moveBefore && parent.isConnected && el.isConnected)
            parent.moveBefore(el, anchor)
          else parent.insertBefore(el, anchor)
          if(fresh && el.transitionFields) appearing(el,transaction,scopes)
        }
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          const group = el.closest('[data-view=inputOptions]')
          if (group) (inputOptions ??= new Set()).add(group)
        }
      } else if (op === 3) {
        const el = nodes.get(id)
        if(el.dataset.view==='candidate') (fit ??= new Set()).add(el.parentElement)
        if (clocks.has(id)) {
          schedule(id, -1)
          clockChanged = true
        }
        sizes.unobserve(el)
        el.hostedList?.stop()
        el.visibilityObserver?.disconnect()
        el.textInput?.stop()
        if(el.dataset.effect==='interval')intervals.remove(el)
        coordinates.remove(el)
        positions.remove(el)
        layouts.remove(el)
        ratios.remove(el)
        backgrounds.changed(el)
        el.removeHandle?.()
        el.stopVector?.()
        el.movie?.stop()
        el.stopSpeech?.()
        el.stopCapture?.()
        if(el.dataset.view==='motion')implicitMotions.delete(el)
        if(matched.delete(el))el.matched?.cancel()
        el.stopMenu?.()
        el.stopPrimary?.()
        el.stopMinimize?.()
        if(el.dataset.view==='request') downloads.remove(el)
        if(el.dataset.view==='document') documents.remove(el)
        el.cancelWheel?.()
        if (el.dataset.view === 'sheet' || el.dataset.view === 'page') checkModal = true
        el.cancelGesture?.()
        el.motion?.cancel()
        devices.clear(el)
        el.cancelKeyboard?.()
        el.gpu?.dispose()
        invalidate(el.parentElement)
        el.remove()
        nodes.delete(id)
      } else throw Error('Unknown scene operation')
    }
    if (checkModal) modals.sync(nodes.get(0))
    if (fit) {
      const measurements=[]
      measureFits(fit,measurements)
      if(measurements.length) send({phase:6,measurements})
    }
    // Swift modifiers wrap their controls. Name the actual interactive element
    // once the patch has connected its ancestors, including on relabel.
    let defaultActions
    if (labels)
      for (const item of labels) {
        if(item.dataset.view==='accessibility'||item.dataset.effect){
          const action=item.closest('[data-effect=accessDefault],[data-effect=adjustable]')
          if(action)(defaultActions??=new Set()).add(action)
        }
        if(item.dataset.view==='slider'||item.dataset.effect==='accessValue'){
          const field=item.dataset.view==='slider'?item:item.querySelector('input[type=range]')
          if(field){
            const title=field.closest('[data-view=accessibility][aria-label]')?.getAttribute('aria-label')
            if(title)field.setAttribute('aria-label',title)
            const text=field.closest('[data-effect=accessValue]')?.getAttribute('aria-description')
            if(text)field.setAttribute('aria-valuetext',text)
            else field.removeAttribute('aria-valuetext')
          }
        }
        // A SwiftUI accessibility modifier around an actual Button describes
        // that button, not a second nested control.
        const trait=item.closest('[data-effect=traits]')
        if(trait){
          const controls=trait.querySelectorAll('button[data-view]')
          if(controls.length===1 && controls[0].closest('[data-effect=traits]')===trait){
            if(Number(trait.dataset.mode)&3){
              trait.removeAttribute('role')
              trait.removeAttribute('aria-pressed')
            }
            if(Number(trait.dataset.mode)&2)controls[0].setAttribute('aria-pressed','true')
            else controls[0].removeAttribute('aria-pressed')
          }
        }
        const wrapper =
          item.dataset.view === 'accessibility'
            ? item
            : item.closest('[data-view=accessibility][aria-label]')
        if (!wrapper) continue
        const buttons = wrapper.querySelectorAll(
          'button[data-view],[data-view=photoPicker][role=button]',
        )
        if (buttons.length === 1) {
          const label = buttons[0].closest('[data-view=accessibility][aria-label]')
          if (label) buttons[0].setAttribute('aria-label', label.getAttribute('aria-label'))
          else buttons[0].removeAttribute('aria-label')
        }
      }
    if(defaultActions)
      for(const action of defaultActions){
        const label=action.querySelector('[data-view=accessibility][aria-label]')?.getAttribute('aria-label')
        const state=action.querySelector('[data-effect=accessValue]')?.getAttribute('aria-description')
        const hint=action.querySelector('[data-effect=accessHint]')?.getAttribute('aria-description')
        const traits=action.querySelector('[data-effect=traits]')
        const separate=action.querySelector('button,input,select,textarea,a[href]')
        if(action.dataset.effect==='adjustable'){
          const number=state?.match(/[-+]?\d+(?:\.\d+)?/)?.[0]
          if(number)action.setAttribute('aria-valuenow',number)
          else action.removeAttribute('aria-valuenow')
          if(state)action.setAttribute('aria-valuetext',state)
          else action.removeAttribute('aria-valuetext')
        }else action.setAttribute('role',separate?'group':'button')
        if(label)action.setAttribute('aria-label',label)
        else action.removeAttribute('aria-label')
        if(state||hint)action.setAttribute('aria-description',[state,hint].filter(Boolean).join('. '))
        else action.removeAttribute('aria-description')
        if(traits&&!separate&&action.dataset.effect!=='adjustable'){
          const mode=Number(traits.dataset.mode)
          if(mode&3)traits.removeAttribute('role')
          traits.removeAttribute('aria-pressed')
          action.setAttribute('aria-pressed',String(Boolean(mode&2)))
        }else action.removeAttribute('aria-pressed')
      }
    if(labels)
      for (const el of labels) {
        if(el.tagName!=='BUTTON') continue
        for (const icon of el.querySelectorAll('[data-effect=label] [role=img]')) {
          if(icon.closest('[data-effect=label]').querySelector('[data-view=text]')) icon.setAttribute('aria-hidden','true')
        }
      }
    if (inputOptions)
      for (const wrapper of inputOptions) {
        for (const field of wrapper.querySelectorAll('input:not([type=range]),textarea')) {
          const applied = new Set()
          for (let group = field.parentElement; group; group = group.parentElement) {
            if (!group.option) continue
            const [key, value] = group.option
            if (!['inputmode','autocapitalize','autocorrect','enterkeyhint','data-content-type'].includes(key) || applied.has(key)) continue
            applied.add(key)
            field.setAttribute(key, value === 'never' ? 'off' : value)
            if (key === 'autocorrect') field.spellcheck = value !== 'off'
          }
        }
      }
    if (focus && !latestFocus)
      for (const el of focus) {
        const field = focusTarget(el)
        if (!field) continue
        if (el.focusTarget) field.focus({ preventScroll: !el.accessFocus })
        else if (document.activeElement === field) field.blur()
      }
    if (clockChanged || (checkModal && clocks.size)) refreshClocks()
    if (resized)
      for (const host of resized) {
        host.logicalWidth = host.clientWidth
        host.logicalHeight = host.clientHeight
        invalidate(host)
      }
    if (dirty) for (const el of dirty) layout(el)
    if (tabs)
      for (const bar of tabs)
        [...bar.children].forEach((el, i) => {
          const sidebar=bar.parentElement.hasAttribute('data-sidebar')
          bar.style.flexDirection=sidebar?'column':'row'
          bar.setAttribute('aria-orientation',sidebar?'vertical':'horizontal')
          const [role,movable,collapsed,section]=(bar.tabFields?.[i]??'').split('\t')
          const first=section&&section!==bar.tabFields?.[i-1]?.split('\t')[3]
          if(first)el.dataset.section=section
          else delete el.dataset.section
          if(role)el.dataset.tabRole=role
          else delete el.dataset.tabRole
          el.toggleAttribute('data-movable',movable==='1')
          if(movable==='1')el.setAttribute('aria-keyshortcuts','Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown')
          else el.removeAttribute('aria-keyshortcuts')
          el.hidden=!!(sidebar&&collapsed==='1'&&!first&&i!==bar.selectedTab&&
            section!==bar.tabFields?.[bar.selectedTab]?.split('\t')[3])
          el.setAttribute('role', 'tab')
          el.setAttribute('aria-selected', String(i === bar.selectedTab))
          el.tabIndex = i === bar.selectedTab ? 0 : -1
        })
    ratios.flush()
    backgrounds.flush(screen)
    match?.(scopes)
    positions.flush()
    layouts.flush()
    coordinates.schedule()
  }
  worker.onerror = (e) => fail(e.message)
  worker.onmessage = ({ data }) => {
    if (stopped) return
    const remaining=budget.pause()
    if (data.error) return fail(data.error)
    try {
      if(data.readURL!==undefined){
        // Time spent in the permission dialog is not Swift execution time.
        // Keep the original budget across every read in this scene pass.
        if(++reads>128||remaining<=0)return fail('Too many blocking reads. Use asynchronous URLSession requests.')
        downloads.read(data.readURL,(status,bytes)=>{
          if(stopped)return
          budget.resume()
          worker.postMessage({readReply:data.ticket,status,bytes},bytes?[bytes.buffer]:[])
        })
        return
      }
      if(request===latestFocus)latestFocus=undefined
      const editing=request.phase===1 && nodes.get(request.id)
      if (editing?.pending) editing.pending--
      if (request.phase === 14) wakeQueued = false
      if (data.images) devices.load(data.images)
      if(data.audio)sounds.schedule(data.audio)
      if(data.document)documents.offer(data.document)
      if(data.storage)preferences.replaceDocuments(data.storage)
      if(data.scheme !== undefined && data.scheme !== scheme){
        scheme=data.scheme
        syncAppearance()
      }
      scheduleAlarm(data.wake)
      const t = stats && data.cost ? performance.now() : undefined
      apply(data.patch, data.duration ? timing(data.motion || [data.duration, 0]) : null)
      if (editing && editing.modelText!==undefined && editing.isConnected) reconcileText(editing)
      if(request.phase===0){
        const host=nodes.get(request.id)
        if(host?.wheelPending && --host.wheelPending===0) host.alignWheel?.(true)
      }
      if (t !== undefined) {
        const now = performance.now()
        stats.commit(now - sent, data.cost[0], data.cost[1], now - t, data.patch.byteLength)
      }
      if (!ready) {
        onReady()
        screen.replaceChildren(...nodes.get(0).children)
        nodes.set(0, screen)
        backgrounds.attach(screen)
        if (modals.active) modals.sync(screen)
        ready = true
        if (!environment && navigator.mediaDevices?.getUserMedia) send({ id: 0, phase: 12, x: 1 })
      }
      busy = false
      pump()
    } catch (error) {
      fail(error.message)
    }
  }
  // A model file by its path in the app, read when a scene first shows it.
  const models=new Map()
  function model(path) {
    if (!models.has(path)) {
      const file = files.find((f) => modelFile(f.name) && '/Pocket' + (f.module ? '.' + f.module : '') + '.bundle/' + f.name === path)
      if (!file) throw Error('Missing model ' + path)
      models.set(path, readModel(mediaBytes(file.source)))
    }
    return models.get(path)
  }
  const resources=files.filter(f=>bundleFile(f.name)).map(f=>[f.name,f.source,f.module])
  for(const [name,text] of downloads.bundleDefaults){
    if(!resources.some(([file,,module])=>!module&&file.toLowerCase()===name.toLowerCase()))
      resources.push([name,text])
  }
  send({ program:bytes,defaults:preferences.read(),environment,tuning,strings:stringTable(navigator.language),
    resources,storage:preferences.documents(),launch:launch??downloads.launch })
  return {
    stop,
    languages:strings.available,
    language(locale){
      const table=stringTable(locale||navigator.language)
      if(table) send({strings:table})
    },
    tune(values) {
      // Re-evaluate body in the current Swift instance. Only the last pending
      // slider position matters, but never coalesce across a user action.
      send({ id: 0, phase: 16, tuning: values.slice() })
    },
    profile(sink) {
      stats = sink
    },
    appearance(fallback) {
      return scheme < 0 ? fallback : Boolean(scheme)
    },
    settings(next) {
      if (environment && next.every((v, i) => v === environment[i])) return
      const changed = next[6] !== environment?.[6]
      downloads.setDisconnected(!!(next[12]&32))
      environment = next
      send({ environment })
      if (!changed) return
      syncAppearance()
    },
    attach(target) {
      target.replaceChildren(...screen.childNodes)
      stopDrag()
      screen.removeEventListener('keydown',onShortcut)
      screen = target
      screen.addEventListener('keydown',onShortcut)
      stopDrag=localDrag(screen,send)
      coordinates.attach(target)
      positions.flush(true)
      layouts.flush(true)
      backgrounds.attach(target)
      nodes.set(0, target)
      if (scheme >= 0 || screen.classList.contains('dark') !== dark()) syncAppearance()
      if (modals.active) modals.sync(target)
      for (const container of target.querySelectorAll('[data-view=focus]')) {
        if (container.focusTarget)
          focusTarget(container)?.focus({ preventScroll: !container.accessFocus })
      }
    },
  }
}
