// Extract only readable text. Never put a node, attribute or URL from the
// response into the live document. The tokenizer is bounded and also works
// when the response is plain text or contains incomplete markup.
const breaks=new Set('article section blockquote main p h1 h2 h3 h4 h5 h6 hr br li pre div tr'.split(' '))
const omit=new Set('head style script noscript template svg iframe object audio video form'.split(' '))
function unescapeText(text){
  const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',mdash:'—',ndash:'–',hellip:'…',rsquo:'’',lsquo:'‘',ldquo:'“',rdquo:'”'}
  return text.replace(/&(#\d{1,7}|#x[\da-f]{1,6}|[a-z]{2,8});/gi,(all,code)=>{
    if(code[0]!=='#')return Object.hasOwn(entities,code)?entities[code]:all
    const n=code[1]?.toLowerCase()==='x'?parseInt(code.slice(2),16):Number(code.slice(1))
    return n>0 && n<=0x10ffff && !(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'�'
  })
}
function readArticle(source,text,tag){
  let hidden='',at=0
  while(at<source.length){
    let open=source.indexOf('<',at)
    if(open<0)open=source.length
    if(!hidden && open>at)text(source.slice(at,open))
    if(open===source.length)break
    if(source.startsWith('<!--',open)){
      const end=source.indexOf('-->',open+4)
      if(end<0)break
      at=end+3
      continue
    }
    if(!/[a-z/!?]/i.test(source[open+1]??'')){
      if(!hidden)text('<')
      at=open+1
      continue
    }
    const end=source.indexOf('>',open+1)
    if(end<0)break
    const token=/^<(\/?)([a-z][\w-]*)/i.exec(source.slice(open,Math.min(end,open+64)))
    at=end+1
    if(!token)continue
    const name=token[2].toLowerCase()
    if(hidden){
      if(token[1] && name===hidden)hidden=''
    }else if(!token[1] && omit.has(name))hidden=name
    else tag(name,!!token[1])
  }
}
export function extractArticle(html){
  const source=html.slice(0,524288)
  if(!/<[a-z!][^<>]*>/i.test(source))return source
  const words=[]
  readArticle(source,value=>words.push(value.replace(/\s+/g,' ')),name=>{
    if(breaks.has(name))words.push('\n')
  })
  return unescapeText(words.join('').split('\n').map(s=>s.trim()).filter(Boolean).join('\n\n'))
}

// Recreate the structure with a fixed vocabulary of fresh, inert elements.
// No DOM parser, response attributes, resource loads or navigable links.
const tags=new Set(('p h1 h2 h3 h4 h5 h6 blockquote ul ol li em i b strong s del sup sub u '+
  'pre code kbd table thead tbody tfoot tr td th caption br hr small mark div section').split(' '))
export function renderArticle(element,html){
  const source=html.slice(0,524288)
  if(!/<[a-z!][^<>]*>/i.test(source)){
    element.textContent=source
    return
  }
  const root=document.createElement('div')
  root.className='article-body'
  let current=root,nodes=0,depth=0,inPre=0
  readArticle(source,value=>{
    if(++nodes>8192)return
    current.append(document.createTextNode(unescapeText(inPre?value:value.replace(/\s+/g,' '))))
  },(name,closing)=>{
    if(!tags.has(name)||nodes>8192)return
    if(closing){
      let parent=current
      while(parent!==root&&parent.localName!==name)parent=parent.parentNode
      if(parent===root)return
      while(current!==parent.parentNode){
        if(current.localName==='pre')inPre--
        current=current.parentNode
        depth--
      }
    }else if(depth<40){
      nodes++
      const child=document.createElement(name)
      // Retain paragraph boundaries when a reader consumes textContent
      // instead of rendering the HTML. CSS collapses the separator at the
      // boundary of two blocks, while preformatted text stays untouched.
      if(!inPre&&breaks.has(name)&&name!=='br'&&name!=='hr'&&current.lastChild){
        const previous=current.lastChild
        if(previous.nodeType===3&&!previous.data.trim())previous.data='\n\n'
        else current.append(document.createTextNode('\n\n'))
      }
      current.append(child)
      if(name==='hr'||name==='br')return
      if(name==='pre')inPre++
      current=child
      depth++
    }
  })
  if(nodes>8192)root.append(document.createTextNode('…'))
  if(!root.textContent.trim())return false
  element.replaceChildren(root)
  return true
}
