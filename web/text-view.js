// UIKit stores selection and attributes in UTF-16 units. The DOM's text
// offsets use the same units, even when a run contains several emoji.
function color(words,at){
  return 'rgba('+[0,1,2].map(i=>Math.round(Number(words[at+i])*255)).join(',')+','+Number(words[at+3])+')'
}
const points=n=>Math.min(8192,Math.max(0,Number(n)||0))+'px'
const distance=n=>Math.min(8192,Math.max(-8192,Number(n)||0))+'px'
const alignment=value=>value==='natural'?'start':value==='justified'?'justify':value

// UIKit often draws bullets, numbers or backgrounds on a sibling CALayer.
// Keep them out of the editable text and anchor them to actual line boxes.
// A long paragraph then wraps without moving all later decorations.
function paintLayers(rows,layers){
  if(!layers)return
  const offsets=Array.from(rows.keys())
  const positions=new Map(offsets.map((offset,i)=>[offset,i]))
  let budget=8192
  for(const record of layers.split(';')){
    if(!record||budget<=0)break
    const a=record.split(' ')
    const first=positions.get(Number(a[0])),last=positions.get(Number(a[1]))
    const stretch=Number(a[7]),ink=color(a,8)
    if(first==null||last==null)continue
    for(let i=first;i<=last&&budget-->0;i++){
      const row=rows.get(offsets[i])
      const set=(key,value)=>row.style.setProperty('--layer-'+key,value)
      set('x',distance(a[2]))
      set('y',i===first?distance(a[3]):'0px')
      set('width',points(a[4]))
      set('height',stretch?'100%':points(a[5]))
      set('radius',[first===i,first===i,last===i,last===i].map(edge=>points(edge?a[6]:0)).join(' '))
      row.dataset.layer=''
      if(a[14]){
        try{row.dataset.layer=new TextDecoder().decode(Uint8Array.from(atob(a[14]),c=>c.charCodeAt(0)))}
        catch{continue}
        set('color',ink)
        set('size',points(a[12]))
        set('align',alignment(a[13]))
      }else set('fill',ink)
    }
  }
}

function selected(el){
  const s=el.ownerDocument.getSelection()
  if(!s?.rangeCount||!el.contains(s.anchorNode)||!el.contains(s.focusNode))return
  const range=s.getRangeAt(0)
  const before=el.ownerDocument.createRange()
  before.selectNodeContents(el)
  before.setEnd(range.startContainer,range.startOffset)
  return [before.toString().length,range.toString().length]
}

function restore(el,start,length){
  const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
  const range=document.createRange()
  let offset=0,found=false
  for(let n=walk.nextNode();n;n=walk.nextNode()){
    const end=offset+n.length
    // At a wrapped paragraph boundary place the caret at the start of
    // the following run. WebKit otherwise inserts before the line break.
    const next=!found&&start===end&&n.data.endsWith('\n')&&end<el.textContent.length
    if(!found && start<=end && !next){range.setStart(n,start-offset);found=true}
    if(found&&start+length<=end){range.setEnd(n,start+length-offset);break}
    offset=end
  }
  if(!found){range.selectNodeContents(el);range.collapse(false)}
  if(!length&&el.lastElementChild?.classList.contains('insertion-line')&&start===el.textContent.length){
    range.setStart(el.lastElementChild,0)
    range.collapse(true)
  }
  const sel=el.ownerDocument.getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
}

// Keep data on the Swift side. Only the display spans, optional image
// tokens and the app's selection cross the worker boundary.
export function textView(host,id,send,devices,weights){
  const input=document.createElement('div')
  input.setAttribute('role','textbox')
  input.setAttribute('aria-multiline','true')
  input.spellcheck=false
  host.replaceChildren(input)
  let sequence=0,marked=false,closed=false,prior='',buffer='',focus=false,anchor=0,length=0,flags=0
  let before=0,scrollFrame=0,images=[],priorLayers=''
  const events=new AbortController()
  const listen=(el,key,f)=>el.addEventListener(key,f,{signal:events.signal})
  const emit=(phase,values={})=>send({id,phase,sx:++sequence,...values})
  function selection(){
    if(marked||closed||document.activeElement!==input)return
    const span=selected(input)
    if(!span || span[0]===anchor&&span[1]===length)return
    ;[anchor,length]=span
    emit(31,{x:anchor,y:length})
  }
  function changed(){
    if(marked||closed)return
    const text=input.textContent
    if(text===buffer)return
    const span=selected(input)??[text.length,0]
    anchor=span[0]
    length=span[1]
    buffer=text
    prior=null
    emit(1,{text,x:anchor,y:length,vx:before})
    before=anchor
  }
  listen(input,'focus',()=>{
    if(!focus){focus=true;emit(15,{x:1})}
  })
  listen(input,'blur',()=>{
    if(focus){focus=false;emit(15,{x:0})}
  })
  listen(input,'compositionstart',()=>{before=selected(input)?.[0]??anchor;marked=true})
  listen(input,'compositionend',()=>{marked=false;changed()})
  listen(input,'beforeinput',event=>{
    if(marked||event.isComposing)return
    before=selected(input)?.[0]??anchor
    if(event.inputType==='historyUndo'||event.inputType==='historyRedo'){
      event.preventDefault()
      emit(32,{x:event.inputType==='historyUndo'?4:5})
      return
    }
    // Let UIKit apply the ordered operations. The app can veto, transform
    // or undo individual keystrokes even if several arrive before a paint.
    // Composition, paste, autocorrection and accessibility edits still go
    // through the native DOM, then reconcile using a UTF-16 range diff.
    if(!event.cancelable||!(flags&2))return
    const type=event.inputType
    const enter=type==='insertParagraph'||type==='insertLineBreak'
    const insertion=type==='insertText'&&event.data!=null
    if(enter||insertion||type==='deleteContentBackward'||type==='deleteContentForward'){
      selection()
      event.preventDefault()
      emit(1,{vy:enter||insertion?1:type==='deleteContentBackward'?2:3,text:enter?'\n':event.data??''})
    }
  })
  listen(input,'input',event=>{if(!event.isComposing)changed()})
  listen(input,'keydown',event=>{
    if(!marked&&!event.isComposing&&!event.altKey){
      const enter=event.key==='Enter'&&event.shiftKey&&!event.ctrlKey&&!event.metaKey&&(flags&32)&&(flags&2)
      const find=event.key.toLowerCase()==='f'&&(event.metaKey||event.ctrlKey)&&(flags&64)
      if(enter||find){
        selection()
        event.preventDefault()
        event.stopPropagation()
        emit(32,{x:enter?6:7})
        return
      }
    }
    if(marked||event.isComposing||!(event.metaKey||event.ctrlKey)||event.altKey)return
    const key=event.key.toLowerCase()
    const action=key==='z'?(event.shiftKey?5:4):key==='y'?5:flags&16?({b:1,i:2,u:3})[key]:0
    if(!action||!(flags&2))return
    selection()
    event.preventDefault()
    event.stopPropagation()
    emit(32,{x:action})
  })
  listen(document,'selectionchange',selection)
  listen(input,'scroll',()=>{
    if(!scrollFrame)scrollFrame=requestAnimationFrame(()=>{
      scrollFrame=0
      if(!closed)send({id,phase:3,x:input.scrollLeft,y:input.scrollTop})
    })
  })
  const size=new ResizeObserver(()=>{
    if(!closed&&input.clientWidth)
      send({id,phase:33,x:input.clientWidth,y:input.clientHeight,sx:input.scrollWidth,sy:input.scrollHeight})
  })
  size.observe(input)
  function releaseImages(){
    for(const el of images)devices.clear(el)
    images=[]
  }
  function render(text,runs,layers){
    releaseImages()
    const fragment=document.createDocumentFragment()
    const rows=new Map()
    let parent=fragment
    let offset=0
    for(const record of runs.split(';')){
      if(!record)continue
      const args=record.split(' '),n=Number(args[0]),traits=Number(args[3])
      if(!Number.isSafeInteger(n)||n<=0||offset+n>text.length)break
      const part=document.createElement('span')
      part.style.fontSize=points(args[1])
      part.style.fontWeight=weights[args[2]]??400
      if(traits&1)part.style.fontStyle='italic'
      if(traits&2)part.style.fontFamily='ui-monospace,monospace'
      if(traits&12)part.style.textDecoration=[traits&4?'underline':'',traits&8?'line-through':''].join(' ').trim()
      part.style.color=color(args,4)
      if(Number(args[15]))part.style.backgroundColor=color(args,12)
      const end=offset+n
      const split=Boolean(layers||Number(args[9])||Number(args[10])||Number(args[11])||args[8]!=='natural')
      while(offset<end){
        if(!offset||text[offset-1]==='\n'){
          parent=fragment
          if(rows.size<8192&&split){
            parent=document.createElement('span')
            parent.className='text-paragraph'
            rows.set(offset,parent)
            parent.style.paddingInlineStart=points(args[9])
            parent.style.paddingTop=points(args[10])
            parent.style.paddingBottom=points(args[11])
            if(args[8]!=='natural')parent.style.textAlign=alignment(args[8])
            fragment.append(parent)
          }
        }
        const newline=!split||rows.size>=8192?-1:text.slice(offset,end).indexOf('\n')
        const next=newline<0?end:offset+newline+1
        const span=next===end?part:part.cloneNode()
        const value=text.slice(offset,next)
        span.textContent=value
        // Positive tokens are chosen files. Reencoded thumbnails and
        // restored NSData are assigned negative tokens by the worker.
        if(Number(args[16]) && value==='\ufffc'){
          const image=document.createElement('span')
          span.style.fontSize='0'
          span.contentEditable='false'
          span.className='inline-attachment'
          image.style.width=points(args[17])
          image.style.height=points(args[18])
          span.append(image)
          images.push(image)
          devices.update(image,'photo',Number(args[16])+' contain')
        }
        parent.append(span)
        offset=next
      }
    }
    const trailing=text.endsWith('\n')&&!!layers
    if(trailing){
      const blank=document.createElement('span')
      blank.className='text-paragraph insertion-line'
      blank.append(document.createElement('br'))
      fragment.append(blank)
      rows.set(text.length,blank)
    }
    paintLayers(rows,layers)
    if(offset<text.length)fragment.append(text.slice(offset))
    input.replaceChildren(fragment)
    input.classList.toggle('trailing-break',!trailing&&text.endsWith('\n'))
  }
  return {
    update(value){
      const [config,prompt,label,runs,layers,...parts]=value.split('\0')
      const args=config.split(' '),revision=Number(args[1])
      if(marked||revision<sequence)return
      sequence=revision
      flags=Number(args[2])
      anchor=Number(args[3])
      length=Number(args[4])
      const text=parts.join('\0')
      const editable=!!(flags&2),scroll=!!(flags&8)
      const mode=editable?'plaintext-only':'false'
      if(input.contentEditable!==mode)input.contentEditable=mode
      input.setAttribute('aria-readonly',String(!editable))
      input.setAttribute('aria-label',label||prompt||'Text editor')
      input.dataset.placeholder=prompt
      input.style.userSelect=flags&4?'text':'none'
      input.style.padding=args.slice(5,9).map(points).join(' ')
      input.style.fontSize=points(args[9])
      input.style.fontWeight=weights[args[10]]??400
      input.style.color=color(args,11)
      input.style.textAlign=alignment(args[15])
      host.dataset.scroll=scroll?'1':'0'
      if(prior!==runs || priorLayers!==layers || buffer!==text || input.textContent!==text){
        render(text,runs,layers)
        priorLayers=layers
        prior=runs
        buffer=text
      }
      focus=!!(flags&1)
      // Never reselect stale text or steal a newer focus while Swift is
      // still processing input sent before this frame.
      queueMicrotask(()=>{
        if(closed||marked||sequence!==revision||!input.isConnected)return
        if(!focus){
          if(document.activeElement===input)input.blur()
          return
        }
        if(document.activeElement!==input)input.focus({preventScroll:true})
        const range=selected(input)
        if(!range||range[0]!==anchor||range[1]!==length)restore(input,anchor,length)
      })
    },
    stop(){
      closed=true
      events.abort()
      cancelAnimationFrame(scrollFrame)
      size.disconnect()
      releaseImages()
      input.remove()
    },
  }
}
