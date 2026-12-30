// Imported Swift can request speech, but only a user gesture on a host-owned
// control can play it. Never allow implicit remote voices or SSML markup.
function bounded(value,low,high,fallback){
  return Number.isFinite(+value)?Math.min(high,Math.max(low,Number(value))):fallback
}
const normalized=tag=>tag.toLowerCase().replaceAll('_','-')
export function localVoice(voices,language){
  const wanted=normalized(language)
  const local=voices.filter(v=>v.localService===true)
  if(!wanted)return local.find(v=>v.default)??local[0]
  return local.find(v=>normalized(v.lang)===wanted)
    ??local.find(v=>normalized(v.lang).split('-')[0]===wanted.split('-')[0])
}
export function speechRequest(value,reply){
  const end=value.indexOf('\0')
  const [,rate,pitch,volume,delay,language='',id,mode]=value.slice(0,end).split(' ')
  const text=value.slice(end+1)
  const synth=window.speechSynthesis
  const panel=document.createElement('aside')
  panel.className='preview-request preview-speech'
  panel.setAttribute('role','dialog')
  const zh=document.documentElement.lang.startsWith('zh')
  const label=zh?'本地朗读':'Local speech'
  panel.setAttribute('aria-label',label)
  const add=(parent,tag,content='')=>{
    const node=document.createElement(tag)
    node.textContent=content
    parent.append(node)
    return node
  }
  add(panel,'h3',label)
  const quote=add(panel,'p',text)
  quote.dir='auto'
  const status=add(panel,'div')
  status.setAttribute('role','status')
  const row=add(panel,'div')
  row.className='actions'
  const stop=add(row,'button',zh?'取消':'Cancel')
  const play=add(row,'button',zh?'朗读':'Play')
  let finished=false,active,voice,timer,paused=mode==='paused'
  const cleanup=()=>{
    if(finished)return
    finished=true
    clearTimeout(timer)
    panel.remove()
    synth?.removeEventListener('voiceschanged',refresh)
    window.removeEventListener('pagehide',cancel)
    if(active){
      active.onstart=active.onerror=active.onend=null
      synth.cancel()
      if(paused&&synth.paused)synth.resume()
      active=null
    }
  }
  function finish(code){
    if(finished)return
    cleanup()
    reply(code)
  }
  function cancel(){finish(0)}
  function refresh(){
    if(active||finished)return
    voice=synth&&window.SpeechSynthesisUtterance&&localVoice(synth.getVoices(),language)
    play.disabled=!voice||paused
    status.textContent=paused?(zh?'已暂停':'Paused'):voice ? voice.name+' · '+voice.lang :
      (zh?'未找到本地语音':'No local voice available')+(language?' · '+language:'')
  }
  stop.onclick=cancel
  panel.onkeydown=e=>{if(e.key==='Escape')cancel()}
  play.onclick=e=>{
    if(!e.isTrusted||finished||active||timer||paused)return
    refresh()
    if(!voice)return
    if(synth.speaking||synth.pending){
      status.textContent=zh?'正在朗读其他内容，请稍后再试':'Speech is busy. Try again shortly.'
      return
    }
    const line=new SpeechSynthesisUtterance(text)
    line.voice=voice
    line.lang=voice.lang
    line.rate=bounded(Number(rate)*2,0.1,2,1)
    line.pitch=bounded(pitch,0.5,2,1)
    line.volume=bounded(volume,0,1,1)
    line.onstart=()=>{if(!finished&&active===line)reply(1)}
    line.onend=()=>{
      if(finished||active!==line)return
      active=null
      timer=setTimeout(()=>finish(2),1000*bounded(delay,0,60,0))
    }
    line.onerror=()=>{
      if(active!==line)return
      active=null
      cancel()
    }
    active=line
    play.disabled=true
    stop.textContent=zh?'停止':'Stop'
    try{synth.speak(line)}catch{active=null;cancel()}
  }
  window.addEventListener('pagehide',cancel)
  // The app may pause the current request without replacing the approved
  // utterance or creating another prompt. A new request needs fresh consent.
  cleanup.update=next=>{
    if(!id||!next.startsWith('speech '))return false
    const split=next.indexOf('\0')
    const fields=next.slice(0,split).split(' ')
    if(fields[6]!==id||next.slice(split+1)!==text)return false
    const pause=fields[7]==='paused'
    if(paused!==pause&&!finished){
      paused=pause
      if(active){
        if(paused)synth.pause()
        else synth.resume()
        status.textContent=paused?(zh?'已暂停':'Paused'):voice.name+' · '+voice.lang
      }else refresh()
    }
    return true
  }
  synth?.addEventListener('voiceschanged',refresh)
  refresh()
  document.body.append(panel)
  return cleanup
}
