// Imported apps can request a picker or offer data, never start an automatic
// download or access a user's folders. Offers are local to the live preview.
export function documentDialogs(send){
  const open=new Map()
  const exporters=new Map()
  function remove(key){
    if(exporters.get(key?.nodeID)===key)exporters.delete(key.nodeID)
    const dialog=open.get(key)
    if(!dialog)return
    open.delete(key)
    dialog.close()
    dialog.remove()
  }
  function create(key,title){
    remove(key)
    const dialog=document.createElement('dialog')
    dialog.className='preview-request preview-document'
    dialog.setAttribute('aria-label',title)
    dialog.innerHTML='<h3></h3><p></p><div class="actions"><button>Cancel</button></div>'
    dialog.querySelector('h3').textContent=title
    dialog.querySelector('button').onclick=()=>remove(key)
    dialog.oncancel=e=>{e.preventDefault();dialog.querySelector('button').click()}
    open.set(key,dialog)
    document.body.append(dialog)
    return dialog
  }
  return {
    add(el,value){
      el.hidden=true
      if(value==='save'){
        exporters.set(el.nodeID,el)
        queueMicrotask(()=>{if(exporters.get(el.nodeID)===el)send({id:el.nodeID,phase:22})})
        return
      }
      const dialog=create(el,'Import into preview')
      const finish=files=>{
        if(open.get(el)!==dialog)return
        remove(el)
        send({id:el.nodeID,phase:19,files})
      }
      const label=document.createElement('label')
      const input=document.createElement('input')
      const message=dialog.querySelector('p')
      input.type='file'
      input.accept=value.slice(value.indexOf(' ')+1)
      input.multiple=value.startsWith('many ')
      label.textContent=input.multiple?'Choose files':'Choose file'
      message.textContent='Only selected files are shared with the running app. Maximum 16 MiB per selection.'
      label.append(input)
      dialog.querySelector('.actions').before(label)
      dialog.querySelector('button').onclick=()=>finish([])
      input.onchange=()=>{
        const files=Array.from(input.files)
        if(files.length>32 || files.reduce((sum,f)=>sum+f.size,0)>16*1024*1024){
          message.textContent='Choose up to 32 files totaling 16 MiB or less.'
          input.value=''
          return
        }
        finish(files)
      }
      dialog.showModal()
    },
    remove,
    offer({name,bytes,exporter}){
      const key=exporter?exporters.get(exporter):'offer'
      if(!key)return
      const dialog=create(key,'Save a copy')
      const finish=files=>{
        if(open.get(key)!==dialog)return
        remove(key)
        if(exporter)send({id:exporter,phase:19,files})
      }
      dialog.querySelector('button').onclick=()=>finish([])
      const label=dialog.querySelector('p')
      if(!bytes)label.textContent='Could not read this file. Check that it exists and is at most 16 MiB.'
      else {
        const filename=/\.(?:pdf|csv|tsv|txt|md|json|png|jpe?g|webp|xlsx?|zip)$/i.test(name)?name:name+'.bin'
        label.textContent=filename+' · '+bytes.byteLength.toLocaleString()+' bytes'
        label.dir='ltr'
        const save=document.createElement('button')
        save.textContent='Save file'
        save.onclick=()=>{
          const link=document.createElement('a')
          link.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
          link.download=filename
          link.click()
          finish(exporter?[new File([bytes],filename)]:[])
          setTimeout(()=>URL.revokeObjectURL(link.href),30000)
        }
        dialog.querySelector('.actions').append(save)
      }
      dialog.showModal()
    },
    stop(){exporters.clear();for(const key of open.keys())remove(key)}
  }
}
