// Xcode symbol sets are drawings on a template artboard. Keep the template
// in the exported catalog, but never put its XML or CSS into the browser.
// Only copy path data and numeric transforms from one glyph into a new SVG.
export const symbolFile=name=>name.endsWith('.symbolset')
export const symbolPath=path=>/\.symbolset\/[^/]+\.svg$/i.test(path)
const ns='http://www.w3.org/2000/svg'
const tags=new Set('svg g path line rect text tspan style title desc defs sodipodi:namedview'.split(' '))
const editorNamespaces=new Map([
  ['xmlns:svg',ns],
  ['xmlns:inkscape','http://www.inkscape.org/namespaces/inkscape'],
  ['xmlns:serif','http://www.serif.com/'],
  ['xmlns:sodipodi','http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd'],
])
const attributes=new Set(('xmlns xmlns:xlink id class style d x y x1 y1 x2 y2 width height transform '+
  'xml:space serif:id sodipodi:docname sodipodi:insensitive sodipodi:nodetypes pagecolor bordercolor borderopacity '+
  'inkscape:current-layer inkscape:cx inkscape:cy inkscape:deskcolor inkscape:pagecheckerboard inkscape:pageopacity '+
  'inkscape:showpageshadow inkscape:version inkscape:window-height inkscape:window-maximized inkscape:window-width '+
  'inkscape:window-x inkscape:window-y inkscape:zoom '+
  'viewBox version fill fill-rule stroke stroke-width opacity font-family font-size text-anchor rx ry').split(' '))
const declaration=/^<\?xml\s+version=["']1\.0["'](?:\s+encoding=["']UTF-8["'])?(?:\s+standalone=["'](?:yes|no)["'])?\s*\?>\s*/i
const doctype=/^<!DOCTYPE\s+svg\s+PUBLIC\s+"-\/\/W3C\/\/DTD SVG 1\.1\/\/EN"\s+"http:\/\/www\.w3\.org\/Graphics\/SVG\/1\.1\/DTD\/svg11\.dtd">\s*/
const token=/\s+([a-z][\w:-]*)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/iy
const numericTransform=/^(?:\s*(?:matrix|translate|scale|rotate|skew[XY])\s*\([0-9.,+\-eE\s]+\)[,\s]*)+$/
const rank=['Regular-M','Regular-S','Regular-L','Medium-M','Semibold-M','Bold-M','Ultralight-S','Black-S','Black-L']
export function symbolPaths(source,name){
  function invalid(){throw Error('Unsupported Xcode symbol template in '+name+'. Use a static SVG with path outlines.')}
  if(source.length>1024*1024)invalid()
  const svg=source.trim().replace(/<!--[\s\S]*?-->/g,'').replace(declaration,'').trimStart().replace(doctype,'').replaceAll('&#10;','\n')
    // Earlier SF Symbols templates include empty CSS comment separators.
    // Join their tokens before checking for URLs and other active syntax.
    .replace(/<style>[^<]*<\/style>/g,s=>s.replace(/\/\*\s*\*\//g,''))
  if(/[&\\@]|url\s*\(|\/\*|<\s*[!?]/i.test(svg)) invalid()
  const stack=[],glyphs=new Map()
  let start=0,n=0
  for(const m of svg.matchAll(/<([^<>]*)>/g)){
    const gap=svg.slice(start,m.index)
    if(/[<>]/.test(gap)||++n>8000)invalid()
    start=m.index+m[0].length
    const tag=m[1]
    if(tag[0]==='/'){
      if(stack.pop()?.tag!==tag.slice(1).trim())invalid()
      continue
    }
    const key=tag.match(/^[\w:]+/)?.[0]
    if(!tags.has(key)||stack.length>64||((key==='svg')!==(n===1))||(!stack.length&&n>1))invalid()
    const attrs=Object.create(null)
    let pos=key.length
    for(;;){
      token.lastIndex=pos
      const attr=token.exec(tag)
      if(!attr)break
      const value=attr[2]??attr[3]
      if(attr[1] in attrs||(!attributes.has(attr[1])&&editorNamespaces.get(attr[1])!==value))invalid()
      attrs[attr[1]]=value
      pos=token.lastIndex
    }
    if(!/^\s*\/?$/.test(tag.slice(pos)))invalid()
    if(attrs.xmlns&&attrs.xmlns!==ns)invalid()
    if(attrs['xmlns:xlink']&&attrs['xmlns:xlink']!=='http://www.w3.org/1999/xlink')invalid()
    const parent=stack.at(-1)
    if(key==='tspan'&&parent?.tag!=='text'&&parent?.tag!=='tspan')invalid()
    let glyph=parent?.glyph
    const transform=attrs.transform||''
    if(transform && (transform.length>256||!numericTransform.test(transform)))invalid()
    let matrix=[parent?.matrix,transform].filter(Boolean).join(' ')
    if(key==='g'&&/^(?:Ultralight|Thin|Light|Regular|Medium|Semibold|Bold|Heavy|Black)-[SML]$/.test(attrs.id)){
      glyph=[]
      glyphs.set(attrs.id,glyph)
      // The top transform is only the position on the template artboard.
      matrix=''
    }
    if(key==='path'&&glyph){
      if(!/^[Mm][0-9mMzZlLhHvVcCsSqQtTaAeE+.,\s-]+$/.test(attrs.d)||glyph.length>=256)invalid()
      glyph.push({d:attrs.d,transform:matrix,even:attrs['fill-rule']==='evenodd'})
    }
    if(!tag.endsWith('/'))stack.push({tag:key,glyph,matrix})
  }
  if(stack.length || svg.slice(start).trim())invalid()
  const best=rank.map(id=>glyphs.get(id)).find(paths=>paths?.length)??[...glyphs.values()].find(paths=>paths.length)
  if(!best)invalid()
  return best
}

export function symbolURL(source,name){
  const paths=symbolPaths(source,name)
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('xmlns',ns)
  svg.style.cssText='position:absolute;visibility:hidden;width:0;height:0'
  for(const {d,transform,even} of paths){
    const path=document.createElementNS(ns,'path')
    path.setAttribute('d',d)
    if(transform)path.setAttribute('transform',transform)
    if(even)path.setAttribute('fill-rule','evenodd')
    svg.append(path)
  }
  document.body.append(svg)
  try{
    const {x,y,width,height}=svg.getBBox()
    if(!(width>0&&height>0&&Number.isFinite(width+height)))throw Error('Empty symbol '+name)
    svg.setAttribute('viewBox',[x,y,width,height].join(' '))
    svg.setAttribute('height','18')
    svg.setAttribute('width',String(Math.max(1,Math.min(72,Math.round(18*width/height)))))
    svg.removeAttribute('style')
    return 'data:image/svg+xml;base64,'+btoa(svg.outerHTML)
  }finally{svg.remove()}
}
