import {wheel,wheelEvents} from './wheel.js'
const numbers=(n,from=0)=>Array.from({length:n},(_,i)=>String(i+from).padStart(2,'0'))
const days=n=>new Date(n.getFullYear(),n.getMonth()+1,0).getDate()

// Use local calendar components, keeping the original seconds and DST
// semantics. Clamp the day when changing from e.g. Jan 31 to February.
export function dateWheels(host,mode,disabled){
  const input=host.lastElementChild
  const current=new Date(input.seconds*1000)
  const columns=[]
  if(mode!=='time'){
    const year=current.getFullYear()
    const month=new Intl.DateTimeFormat(undefined,{month:'short'})
    const months=Array.from({length:12},(_,i)=>month.format(new Date(2000,i,1)))
    const start=host.yearBase != null && year>host.yearBase && year<host.yearBase+100 ? host.yearBase:year-50
    host.yearBase=start
    columns.push(['Month',months,current.getMonth()],['Day',numbers(days(current),1),current.getDate()-1],
      ['Year',numbers(101,start),year-start])
  }
  if(mode!=='date')columns.push(['Hour',numbers(24),current.getHours()],['Minute',numbers(60),current.getMinutes()])
  const group=host.firstElementChild
  group.removeAttribute('aria-hidden')
  group.setAttribute('role','group')
  group.setAttribute('aria-label',input.getAttribute('aria-label'))
  host.dataset.style='wheel'
  input.hidden=true
  const key=columns.map(row=>row[0]).join()
  if(group.columns!==key){
    host.cancelWheel?.()
    group.replaceChildren()
    group.columns=key
  }
  for(const [i,[name,items,choice]] of columns.entries()){
    let column=group.children[i]
    if(!column){
      column=document.createElement('span')
      column.dataset.view='wheel'
      column.nodeID=host.nodeID+'-'+i
      group.append(column)
      wheelEvents(column,column.nodeID,({x})=>host.commitDate(name,x))
    }
    wheel(column,[choice,name,...items].join('\0'),disabled)
  }
  host.alignWheel=(settled=false)=>{
    if(settled) host.requestedSeconds=undefined
    for(const column of group.children)column.alignWheel(settled)
  }
  host.cancelWheel=()=>{
    host.requestedSeconds=undefined
    for(const column of group.children)column.cancelWheel()
  }
  host.commitDate=(name,x)=>{
    const previous=host.requestedSeconds??input.seconds
    const d=new Date(previous*1000)
    if(name==='Month' || name==='Year'){
      const day=d.getDate()
      d.setDate(1)
      if(name==='Month')d.setMonth(x)
      else d.setFullYear(x+host.yearBase)
      d.setDate(Math.min(day,days(d)))
    } else if(name==='Day')d.setDate(x+1)
    else if(name==='Hour')d.setHours(x)
    else d.setMinutes(x)
    const seconds=Math.max(host.minimum,Math.min(host.maximum,d.getTime()/1000))
    if(previous===seconds) host.alignWheel(!host.wheelPending)
    else {
      host.requestedSeconds=seconds
      host.updateDate(seconds)
    }
  }
}
