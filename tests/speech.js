// Keep the real preview consent and event path. Never use speakers in tests.
export function mockSpeech(){
  const speech=Object.assign(new EventTarget(),{
    voices:[
      {name:'Remote',lang:'en-US',localService:false,default:true},
      {name:'US',lang:'en-US',localService:true},
      {name:'UK',lang:'en-GB',localService:true},
    ],
    played:[],
    paused:false,
    pause(){if(this.line)this.paused=true},
    resume(){this.paused=false},
    getVoices(){return this.voices},
    speak(line){
      this.line=line
      this.played.push({text:line.text,voice:line.voice.name,lang:line.lang,rate:line.rate})
      line.onstart?.()
    },
    cancel(){this.line=null},
    finish(){
      const old=this.line
      this.line=null
      old?.onend?.()
    }
  })
  class Utterance { constructor(text){this.text=text} }
  Object.defineProperties(window,{
    speechSynthesis:{value:speech,configurable:true},
    SpeechSynthesisUtterance:{value:Utterance,configurable:true},
  })
}
