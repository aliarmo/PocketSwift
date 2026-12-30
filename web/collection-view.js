// A hosted UIKit list reuses the same DOM scroll viewport as SwiftUI. Only
// changed row frames are returned to Swift, in one measurement transaction.
export function collectionView(el,send){
  let list,frame,command,scrollFrame,disposed=false
  const previous=new WeakMap()
  const changed=()=>{
    if(!frame&&!disposed)frame=requestAnimationFrame(measure)
  }
  function scroll(){
    if(!scrollFrame)scrollFrame=requestAnimationFrame(()=>{
      scrollFrame=0
      if(list&&!disposed)send({id:el.nodeID,phase:3,x:list.scrollLeft,y:list.scrollTop})
    })
  }
  function measure(){
    frame=0
    if(!el.isConnected||!el.clientWidth||!el.clientHeight||disposed)return
    const next=el.firstElementChild
    if(list!==next){
      list?.removeEventListener('scroll',scroll)
      list=next
      list?.addEventListener('scroll',scroll,{passive:true})
    }
    if(!list||!list.offsetHeight)return
    const bounds=list.getBoundingClientRect()
    const scale=bounds.height/list.offsetHeight||1
    const measurements=[]
    let target
    for(const row of list.querySelectorAll('[data-effect=collectionRow]')){
      if(row.closest('[data-effect=collectionView]')!==el)continue
      const rect=row.getBoundingClientRect()
      const y=Math.round(((rect.top-bounds.top)/scale+list.scrollTop)*8)/8
      const height=Math.round(rect.height/scale*8)/8
      const signature=row.collectionIndex+' '+y+' '+height
      if(previous.get(row)!==signature){
        previous.set(row,signature)
        measurements.push({id:row.nodeID,x:y,y:height})
      }
      if(command?.[2]==='item' && row.collectionIndex===command[3]+' '+command[4])target={y,height}
    }
    if(measurements.length)send({phase:6,measurements})
    if(command){
      const [,animated,kind,x,y,align]=command
      const behavior=animated==='1'?'smooth':'instant'
      if(kind==='position')list.scrollTo({left:+x,top:+y,behavior})
      if(target){
        const offset=align==='top'?0:align==='centeredVertically'?.5:1
        list.scrollTo({top:target.y+(target.height-list.clientHeight)*offset,behavior})
      }
      command=null
    }
  }
  return {
    changed,
    update(value){
      command=value.slice('collectionView '.length).split(' ')
      changed()
    },
    stop(){
      disposed=true
      cancelAnimationFrame(frame)
      cancelAnimationFrame(scrollFrame)
      list?.removeEventListener('scroll',scroll)
    },
  }
}
