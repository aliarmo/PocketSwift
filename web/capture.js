import { vector } from './graphics.js'

// Play vector commands back at the output density. A 1x laptop or headless
// browser should not lower the resolution of a 3x simulator comparison.
function drawingURL(node, density) {
  const host = node.parentElement
  const { logicalWidth: w, logicalHeight: h, drawing } = host
  if (
    host.dataset.view !== 'canvas' ||
    host.instanced ||
    !drawing ||
    !w ||
    !h ||
    Math.max(w, h) * density > 4096
  )
    return node.toDataURL()
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * density))
  canvas.height = Math.max(1, Math.round(h * density))
  const ctx = canvas.getContext('2d')
  ctx.scale(canvas.width / w, canvas.height / h)
  vector(ctx, drawing)
  return canvas.toDataURL()
}

// Rasterize the displayed preview only. No desktop capture permission, external
// service or live page navigation is needed. Exclude secrets and camera feeds.
async function webFrame(screen, system, w, h, density) {
  const copy = screen.cloneNode(true)
  copy.style.borderRadius = '0'
  const originals = screen.querySelectorAll('*')
  const clones = copy.querySelectorAll('*')
  const css = [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules].map((r) => r.cssText))
    .join('\n')
  for (let i = 0; i < originals.length; i++) {
    const node = originals[i],
      target = clones[i]
    if (node.dataset.view === 'scroll' || node.dataset.view === 'list')
      target.style.scrollbarWidth = 'none'
    if (node.scrollTop && target.firstElementChild)
      target.firstElementChild.style.marginTop = -node.scrollTop + 'px'
    if (node.tagName === 'CANVAS') {
      if (node.parentElement.dataset.view === 'canvas' && node.parentElement.instanced)
        node.parentElement.gpu?.paint(
          node.parentElement.drawing,
          node.parentElement.logicalWidth,
          node.parentElement.logicalHeight,
        )
      else node.parentElement.gpu?.snapshot?.()
      const image = document.createElement('img')
      image.style.cssText = target.style.cssText
      Object.assign(image.style, {
        position: 'absolute',
        inset: '0',
        height: '100%',
        width: '100%',
      })
      image.src = drawingURL(node, density)
      target.replaceWith(image)
    }
    if (node.tagName === 'VIDEO') target.remove()
    if (node.tagName === 'INPUT')
      target.setAttribute(
        'value',
        node.type === 'password' || node.type === 'file' ? '' : node.value,
      )
    if (node.tagName === 'TEXTAREA') target.textContent = node.value
    if (node.tagName === 'SELECT')
      for (const option of target.options)
        option.toggleAttribute('selected', option.index === node.selectedIndex)
  }
  const stage = document.createElement('div')
  stage.style.cssText = 'position:relative;width:' + w + 'px;height:' + h + 'px'
  // Zoom before layout so fractional origins snap to device pixels, not
  // whole points. Scaling the already laid out SVG loses subpixel offsets.
  stage.style.zoom = density
  const sheet = document.createElement('style')
  sheet.textContent = css
  stage.append(sheet, copy, system.cloneNode(true))
  const serialized = new XMLSerializer().serializeToString(stage)
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w * density +
    '" height="' +
    h * density +
    '"><foreignObject width="100%" height="100%">' +
    serialized +
    '</foreignObject></svg>'
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await image.decode()
  return image
}

// Freeze the native framebuffer synchronously, before the DOM snapshot yields.
// Either preview may keep running while its captured frame is inspected.
export async function frames({ screen, frame, paired, angle, system }, logical = false) {
  const w = screen.offsetWidth,
    h = screen.offsetHeight
  if (!w || !h) throw Error('Open the preview before saving.')
  const scale = frame ? (angle ? frame.height : frame.width) / w : 2
  const ratio = logical ? Math.min(1, Math.sqrt(1048576 / (w * h))) : scale
  function bitmap() {
    const image = document.createElement('canvas')
    image.width = Math.floor(w * ratio)
    image.height = Math.floor(h * ratio)
    return image
  }
  let web, ios
  if (frame) {
    ios = bitmap()
    const ctx = ios.getContext('2d', { alpha: false })
    if (angle) {
      if (angle === 90) ctx.translate(ios.width, 0)
      else ctx.translate(0, ios.height)
      ctx.rotate((angle * Math.PI) / 180)
    }
    ctx.drawImage(frame, 0, 0, angle ? ios.height : ios.width, angle ? ios.width : ios.height)
  }
  if (!frame || paired) {
    web = bitmap()
    const image = await webFrame(screen, system, w, h, Math.max(1, Math.round(scale)))
    let source = image
    if (logical && image.width * image.height <= 9 * 1024 * 1024) {
      // Resample both sides from physical bitmaps with the same drawImage call.
      source = document.createElement('canvas')
      source.width = image.width
      source.height = image.height
      source.getContext('2d', { alpha: false }).drawImage(image, 0, 0)
    }
    web.getContext('2d', { alpha: false }).drawImage(source, 0, 0, web.width, web.height)
  }
  return { web, ios, ratio }
}
export async function downloadPNG(canvas, name, stamp) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve))
  if (!blob) throw Error('Could not encode the screenshot.')
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(stamp ? stamp(blob) : blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

// A UIKit app can request a copy of its own preview window. Only the
// explicit Save button starts a download. Dismiss a stale request on rerun.
export function windowCapture(screen,finish){
  const dialog=document.createElement('dialog')
  dialog.className='preview-request window-capture'
  dialog.setAttribute('aria-label','Save preview image')
  dialog.innerHTML='<h3>Save preview image</h3><p>Save a PNG of this app to your device. The preview cannot write to Photos.</p>'+
    '<div role="status">Preparing image…</div><div class="actions"><button>Cancel</button><button disabled>Save PNG</button></div>'
  const [cancel,save]=dialog.querySelectorAll('button')
  const status=dialog.querySelector('[role=status]')
  document.body.append(dialog)
  let active=true
  const dismiss=()=>{
    active=false
    dialog.close()
    dialog.remove()
  }
  const reply=()=>{
    if(!active)return
    dismiss()
    finish()
  }
  cancel.onclick=reply
  dialog.oncancel=reply
  dialog.showModal()
  requestAnimationFrame(async()=>{
    if(!active)return
    try{
      const {web}=await frames({screen,system:document.createElement('div')})
      if(!active)return
      status.replaceChildren(web)
      save.disabled=false
      save.onclick=async()=>{
        save.disabled=cancel.disabled=true
        try{await downloadPNG(web,'Preview.png');reply()}
        catch(e){status.textContent=e.message;cancel.disabled=false}
      }
    }catch(e){status.textContent=e.message}
  })
  return dismiss
}

export async function capturePreview(view) {
  const { web, ios, ratio } = await frames(view)
  if (!view.paired) return downloadPNG(web || ios, 'PocketSwift.png')
  const canvas = document.createElement('canvas')
  const gap = Math.round(18 * ratio)
  canvas.width = web.width * 2 + gap
  canvas.height = web.height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(web, 0, 0)
  ctx.drawImage(ios, web.width + gap, 0)
  await downloadPNG(canvas, 'PocketSwift-Compare.png')
}
