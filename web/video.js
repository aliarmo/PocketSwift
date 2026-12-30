import {bundleMedia,containerType} from './media.js'

// Keep the decoder attached when Swift redraws a timer, changes volume,
// seeks, or pauses. Only replacing the item creates a new object URL.
export function videoPlayer(el,value,downloads,files,send){
  const i=value.indexOf('\0')
  const [,id,version,rate,gain,muted,seek,time]=value.slice(0,i).split(' ').map(Number)
  const source=value.slice(i+1)
  if(el.movie?.id!==id || el.movie.source!==source){
    el.movie?.stop()
    el.movie=createPlayer(el,id,source,downloads,files,send)
  }
  el.movie.update({version,rate,gain,muted,seek,time})
}

function createPlayer(el,id,source,downloads,files,send){
  const video=document.createElement('video'),status=document.createElement('span')
  video.controls=true
  video.disableRemotePlayback=true
  video.playsInline=true
  video.preload='metadata'
  video.setAttribute('aria-label','Video player')
  status.setAttribute('role','status')
  status.textContent=source?'Loading video…':''
  el.replaceChildren(video,status)
  let stopRead,url,command,stopped=false,failed=false,seekRevision=0,generation=0
  function report(){
    if(stopped || !video.readyState && !failed)return
    send({x:video.currentTime||0,y:Number.isFinite(video.duration)?video.duration:-1,
      sx:failed?-1:video.paused?0:video.playbackRate,sy:id})
  }
  function fail(message){
    if(stopped||failed)return
    failed=true
    video.hidden=true
    status.textContent=message
    report()
  }
  function apply(){
    if(!video.readyState || stopped || failed)return
    const {rate,seek,time}=command
    if(seek!==seekRevision){
      seekRevision=seek
      video.currentTime=Math.min(video.duration||Infinity,time)
    }
    const revision=++generation
    if(!rate){video.pause();return}
    video.playbackRate=Math.min(16,Math.max(.0625,rate))
    if(video.paused)video.play().catch(()=>{
      if(stopped || revision!==generation)return
      status.textContent='Press play in the video controls.'
      report()
    })
  }
  video.onloadedmetadata=()=>{
    if(stopped)return
    status.textContent=''
    apply()
    report()
  }
  video.onplay=()=>{status.textContent='';report()}
  video.onpause=video.onended=video.onseeked=video.onratechange=report
  video.onerror=()=>fail('This video format is unavailable in this browser.')
  function load(code,bytes){
    if(stopped)return
    if(code<200 || code>=300 || !bytes?.length)return fail('Video unavailable offline.')
    const type=containerType(bytes)
    if(!type?.startsWith('video/'))return fail('Select a video file supported by this browser.')
    url=URL.createObjectURL(new Blob([bytes],{type}))
    video.src=url
  }
  if(/^https?:\/\//i.test(source))stopRead=downloads.read(source,load)
  else if(source)queueMicrotask(()=>load(200,bundleMedia(source,files)))
  else video.hidden=true
  return {
    id,source,
    update(next){
      video.muted=!!next.muted
      video.volume=Math.min(1,Math.max(0,next.gain))
      if(command?.version===next.version)return
      command=next
      apply()
    },
    stop(){
      stopped=true
      stopRead?.()
      video.pause()
      video.removeAttribute('src')
      video.load()
      if(url)URL.revokeObjectURL(url)
      el.replaceChildren()
    }
  }
}
