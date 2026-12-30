import {program,dimensions} from './host.js'
import {drawSymbolGlyph} from './symbols.js'

const vertex = `#version 300 es
out vec2 uv;
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.-1.,0.,1.);
  uv=vec2(p.x,1.-p.y);
}`

function fragment(mode,signature,body){
  const declarations=[],args=['uv*size']
  if(mode==='color')args.push('texture(paint,uv)')
  for(const [i,dimension] of [...signature].entries()){
    const name='arg'+i
    const type=dimension==='T'?'sampler2D':dimension==='1'?'float':'vec'+dimension
    declarations.push('uniform '+type+' '+name+';')
    args.push(name)
  }
  const call='effect('+args.join(',')+')'
  return `#version 300 es
precision highp float;
uniform sampler2D paint;
uniform vec2 size;
in vec2 uv;
out vec4 pixel;
${declarations.join("\n")}
vec4 sampleLayer(vec2 point){
  vec2 q=point/size;
  if(any(lessThan(q,vec2(0.)))||any(greaterThan(q,vec2(1.))))return vec4(0.);
  return texture(paint,q);
}
${body}
void main(){pixel=${mode==='distortion'?'sampleLayer('+call+')':call};}`
}

// A single effect renders directly into its own WebGL canvas. Pages with
// many independent examples share a scratch drawing buffer beyond this cap,
// so a long list cannot exhaust the browser's active context limit.
let direct=0,pool
function renderer(canvas){
  const shared=direct>=4
  const surface=shared?(pool??={canvas:document.createElement('canvas'),refs:0}).canvas:canvas
  const gl=surface.getContext('webgl2',{antialias:false,premultipliedAlpha:true})
  if(!gl)throw Error('Metal effects require WebGL 2 or the iOS Simulator.')
  if(shared)pool.refs++
  else direct++
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
  return {
    gl,
    prepare(){
      if(shared){
        if(surface.width<canvas.width)surface.width=canvas.width
        if(surface.height<canvas.height)surface.height=canvas.height
      }
      gl.viewport(0,surface.height-canvas.height,canvas.width,canvas.height)
    },
    finish(){
      if(!shared)return
      const ctx=canvas.getContext('2d')
      ctx.globalCompositeOperation='copy'
      ctx.drawImage(surface,0,0,canvas.width,canvas.height,0,0,canvas.width,canvas.height)
    },
    dispose(){
      if(shared){
        if(--pool.refs)return
        pool=undefined
      }else direct--
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

function makeTexture(gl,repeat=false){
  const texture=gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  const wrap=repeat?gl.REPEAT:gl.CLAMP_TO_EDGE
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrap)
  return texture
}

function readArgument(text){
  if(text==='bounds')return null
  if(text[0]==='@'){
    if(!/^@(?:[0-9a-f]{2}){1,1024}$/.test(text))throw Error('Shader images must be project assets.')
    return new TextDecoder().decode(Uint8Array.from(text.slice(1).match(/../g),s=>parseInt(s,16)))
  }
  const values=text.split(' ').map(Number)
  if(!values.every(Number.isFinite))throw Error('Invalid shader value.')
  return values
}

export function createEffect(el){
  const canvas=el.firstElementChild
  let backend,gl,linked,source,values,uniforms,target,frame,offscreen,sourceKey,disposed=false
  const textures=[]
  function restore(){
    if(target)target.style.visibility=''
    target=sourceKey=undefined
  }
  function inputSurface(child){
    if(child.tagName==='CANVAS')return child.width&&child.height?child:null
    if(child.tagName==='IMG'&&(!child.complete||!child.naturalWidth))return
    const symbol=child.symbolValue
    const ink=symbol?getComputedStyle(child).color:''
    const fit=child.parentElement?.dataset.fit
    const w=canvas.width,h=canvas.height
    const key=[symbol||child.currentSrc,ink,fit,w,h].join('\0')
    if(key!==sourceKey){
      sourceKey=key
      offscreen??=document.createElement('canvas')
      offscreen.width=w
      offscreen.height=h
      const ctx=offscreen.getContext('2d')
      if(symbol){
        ctx.strokeStyle=ctx.fillStyle=ink
        drawSymbolGlyph(ctx,child.getAttribute('aria-label')||symbol.split('\0')[1],w/2,h/2,w,h)
      }else{
        const sx=w/child.naturalWidth,sy=h/child.naturalHeight
        const ratio=fit==='cover'?Math.max(sx,sy):Math.min(sx,sy)
        const width=fit==='fill'?w:child.naturalWidth*ratio
        const height=fit==='fill'?h:child.naturalHeight*ratio
        ctx.drawImage(child,(w-width)/2,(h-height)/2,width,height)
      }
    }
    return offscreen
  }
  function draw(){
    frame=0
    if(disposed||!linked||canvas.hidden||!el.logicalWidth||!el.logicalHeight)return
    const child=el.querySelector('[data-view=shape] canvas,[data-view=canvas] canvas,[data-view=asset] img,[data-view=image],[data-view=photo] canvas')
    if(!child)return
    if(child!==target)restore()
    const input=inputSurface(child)
    if(!input)return
    backend.prepare()
    gl.useProgram(linked)
    gl.activeTexture(gl.TEXTURE0)
    const base=textures[0]??={texture:makeTexture(gl)}
    gl.bindTexture(gl.TEXTURE_2D,base.texture)
    if(input===child||base.key!==sourceKey){
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,input)
      base.key=sourceKey
    }
    gl.uniform2f(uniforms.size,el.logicalWidth,el.logicalHeight)
    let unit=0
    for(const [i,v] of values.entries()){
      const location=uniforms.values[i]
      if(v===null)gl.uniform4f(location,0,0,el.logicalWidth,el.logicalHeight)
      else if(typeof v==='string'){
        const image=el.resolveImage(v,el)?.image
        if(!image)return
        gl.activeTexture(gl.TEXTURE0+(++unit))
        const item=textures[unit]??={texture:makeTexture(gl,true)}
        gl.bindTexture(gl.TEXTURE_2D,item.texture)
        if(image!==item.image){
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
          item.image=image
        }
        gl.uniform1i(location,unit)
      }else gl['uniform'+v.length+'fv'](location,v)
    }
    child.style.visibility='hidden'
    target=child
    gl.drawArrays(gl.TRIANGLES,0,3)
    backend.finish()
  }
  function request(){
    if(!frame&&!disposed)frame=requestAnimationFrame(draw)
  }
  return {
    update(info){
      canvas.hidden=!info
      if(!info){restore();return}
      const [name,args,code]=info.split('\0')
      if(!code||code.startsWith('!'))throw Error(name+': '+code?.slice(1)+'. Try iOS Simulator.')
      const split=code.indexOf('\n')
      const mode=code.startsWith('L')?'layer':code.startsWith('D')?'distortion':'color'
      const signature=code.slice(mode==='color'?0:1,split)
      values=args?args.split(',').map(readArgument):[]
      if(values.map(v=>typeof v==='string'?'T':v?.length??4).join('')!==signature)
        throw Error('Shader argument mismatch: '+name)
      if(source!==code){
        backend??=renderer(canvas)
        gl=backend.gl
        if(linked)gl.deleteProgram(linked)
        linked=program(gl,vertex,fragment(mode,signature,code.slice(split+1)))
        source=code
        uniforms={
          size:gl.getUniformLocation(linked,'size'),
          values:values.map((_,i)=>gl.getUniformLocation(linked,'arg'+i)),
        }
      }
      request()
    },
    request,
    snapshot:draw,
    resize(w,h){dimensions(canvas,w,h);request()},
    dispose(){
      disposed=true
      cancelAnimationFrame(frame)
      if(linked)gl.deleteProgram(linked)
      for(const item of textures)gl.deleteTexture(item.texture)
      backend?.dispose()
    },
  }
}
