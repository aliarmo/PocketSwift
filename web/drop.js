import { excluded } from './imports.js'
import {binaryFile} from './media.js'
import {licensePath} from './modules.js'
import {inPods,podMetadata} from './pods.js'

// The data store is readable only during the drop callback. Capture every
// root now, then enumerate directory batches without reading any file bodies.
export async function droppedFiles(transfer) {
  const files=Array.from(transfer.files || [])
  const roots=Array.from(transfer.items || []).filter(item=>item.kind==='file').map(item=>({
    entry:item.webkitGetAsEntry?.() ?? item.getAsEntry?.(),
    file:item.getAsFile?.()
  }))
  if(!roots.some(root=>root.entry?.isDirectory)) return files
  const result=[]
  let count=0
  async function visit(entry,base,depth) {
    if(++count>30000 || depth>64) throw Error('Select a smaller project folder.')
    const path=base+entry.name
    if(excluded(path,true))return
    if(entry.isFile){
      if(inPods(path)&&!podMetadata(path)&&!licensePath(path)&&!path.endsWith('.swift'))return
      if(!podMetadata(path)&&!licensePath(path)&&!binaryFile(path)&&!/(?:^contents$|\.(?:swift|metal|png|jpe?g|pdf|strings|stringsdict|xcstrings|pbxproj|ya?ml|json|csv|txt|plist|resolved|xccurrentversion)$)/i.test(entry.name)) return
      const file=await new Promise((resolve,reject)=>entry.file(resolve,reject))
      result.push({
        name:file.name,webkitRelativePath:path,size:file.size,arrayBuffer:()=>file.arrayBuffer()
      })
    } else if(entry.isDirectory){
      const reader=entry.createReader()
      let pods,locked=false
      while(true) {
        const batch=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject))
        if(!batch.length)break
        for(const child of batch){
          if(child.isDirectory&&child.name==='Pods'){pods=child;continue}
          if(child.isFile&&child.name==='Podfile.lock')locked=true
          await visit(child,path+'/',depth+1)
        }
      }
      if(pods&&locked)await visit(pods,path+'/',depth+1)
    }
  }
  for(const {entry,file} of roots){
    if(entry?.isDirectory)await visit(entry,'',0)
    else if(file)result.push(file)
  }
  return result
}

export function dropTarget(open,onError) {
  const overlay=document.getElementById('dropTarget')
  const picker=document.getElementById('openProject')
  const files=event=>Array.from(event.dataTransfer?.types??[]).includes('Files')
  const allowed=()=>!document.getElementById('import').disabled &&
    !document.querySelector('dialog[open]:not(#openProject)')
  let loading=false
  function clear(){
    overlay.hidden=true
    picker.classList.remove('dropping')
  }
  window.addEventListener('dragover',event=>{
    if(!files(event) || event.target.closest?.('input[type=file]'))return
    event.preventDefault()
    if(!allowed() || loading){
      event.dataTransfer.dropEffect='none'
      return clear()
    }
    event.dataTransfer.dropEffect='copy'
    if(picker.open)picker.classList.add('dropping')
    else overlay.hidden=false
  })
  window.addEventListener('dragleave',event=>{if(!event.relatedTarget)clear()})
  window.addEventListener('dragend',clear)
  window.addEventListener('blur',clear)
  window.addEventListener('drop',async event=>{
    clear()
    if(!files(event)||event.target.closest?.('input[type=file]'))return
    event.preventDefault()
    if(!allowed() || loading) return
    if(picker.open)picker.close()
    loading=true
    try{
      const selection=await droppedFiles(event.dataTransfer)
      if(!selection.length)throw Error('Drop a project folder, ZIP, or Swift files.')
      await open(selection)
    }catch(error){onError(error)}
    finally{loading=false}
  })
}
