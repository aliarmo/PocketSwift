import {checkoutName,packageLimit} from './package-pins.js'

const find=id=>document.getElementById(id)

// Each round shows only the repos the selected app (or a previously
// approved library) needs. File selection and Escape never start a request.
export function choosePackages(pins,{bytes,remaining}){
  const dialog=find('packageSources')
  const status=find('sourceProgress')
  const download=find('downloadPackages')
  const skip=find('skipPackages')
  const controller=new AbortController()
  const disabled=pins.length>remaining||bytes<1
  status.textContent=disabled?'This selection exceeds the '+packageLimit+' package or 32 MiB ZIP limit. Open local files to inspect the project.':''
  download.disabled=disabled
  download.textContent='Download sources'
  skip.textContent='Skip these packages'
  find('sourcePins').replaceChildren(...pins.map(({repo,revision,products})=>{
    const item=document.createElement('li')
    const title=document.createElement('strong')
    const commit=document.createElement('code')
    title.textContent=repo
    commit.textContent=revision
    item.append(title,' · '+products.join(', '),commit)
    return item
  }))
  return new Promise(resolve=>{
    const finish=files=>{
      controller.abort()
      download.onclick=skip.onclick=dialog.oncancel=null
      dialog.close()
      resolve(files)
    }
    skip.onclick=()=>finish()
    dialog.oncancel=e=>{e.preventDefault();finish()}
    download.onclick=async()=>{
      download.disabled=true
      skip.textContent='Stop and skip'
      let left=bytes
      try{
        const files=[]
        for(const {repo,revision} of pins){
          status.textContent='Downloading '+repo+' ('+(files.length+1)+' of '+pins.length+')…'
          const res=await fetch('/package-source',{
            method:'POST',signal:controller.signal,
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({repo,revision,bytes:left}),
          })
          if(!res.ok)throw Error(await res.text()||res.statusText)
          const blob=await res.blob()
          if(controller.signal.aborted)return
          left-=blob.size
          if(left<0)throw Error('Combined ZIP size exceeds 32 MiB.')
          files.push(new File([blob],checkoutName({repo,revision})+'.zip'))
        }
        finish(files)
      }catch(error){
        if(controller.signal.aborted)return
        status.textContent=error.message
        download.disabled=false
        download.textContent='Retry'
        skip.textContent='Skip these packages'
      }
    }
    dialog.showModal()
    skip.focus()
  })
}
