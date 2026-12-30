import { profiler } from './profile.js'
import { capturePreview } from './capture.js'

// Pan the viewport, not the app. While active, pointers land on the scroll
// container instead of a Swift gesture, linked device or simulator surface.
function viewportPan(host, button) {
  let enabled = false,
    drag
  function finish() {
    if (drag && host.hasPointerCapture(drag.id)) host.releasePointerCapture(drag.id)
    drag = undefined
    host.classList.remove('dragging')
  }
  function toggle(next) {
    if (next === enabled) return
    enabled = next
    finish()
    button.setAttribute('aria-pressed', String(enabled))
    host.classList.toggle('panning', enabled)
    if (enabled) {
      host.tabIndex = 0
      host.focus({ preventScroll: true })
    } else host.removeAttribute('tabindex')
  }
  button.onclick = () => toggle(!enabled)
  host.addEventListener('pointerdown', (e) => {
    if (!enabled || drag || e.button !== 0) return
    e.preventDefault()
    drag = {
      id: e.pointerId,
      x: e.clientX + host.scrollLeft,
      y: e.clientY + host.scrollTop,
    }
    host.setPointerCapture(e.pointerId)
    host.classList.add('dragging')
  })
  host.addEventListener('pointermove', (e) => {
    if (drag?.id === e.pointerId) host.scrollTo(drag.x - e.clientX, drag.y - e.clientY)
  })
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    host.addEventListener(event, (e) => {
      if (drag?.id === e.pointerId) finish()
    })
  document.addEventListener('keydown', (e) => {
    if (!enabled || e.key !== 'Escape' || document.querySelector('dialog[open]')) return
    toggle(false)
    button.focus({ preventScroll: true })
  })
  return (fixed, overflow) => {
    button.hidden = !fixed
    button.disabled = !overflow
    if (!fixed || !overflow) toggle(false)
  }
}

// Size in logical points. Only the shell is scaled, so changing zoom does not
// make the Swift program relayout or reset gesture state.
export function deviceControls(notify) {
  let previousLayout
  const byID = (id) => document.getElementById(id)
  const host = byID('canvas'),
    screen = byID('screen'),
    shell = byID('shell')
  const pan = viewportPan(host, byID('pan'))
  let previousViewport
  const device = byID('device'),
    fold = byID('fold'),
    zoom = byID('zoom')
  const width = byID('width'),
    height = byID('height'),
    insets = byID('insets')
  function dimension(field, raw = field.value) {
    const value = Number(raw)
    return Number.isInteger(value) && value >= 240 && value <= 1600
      ? value
      : Number(field.defaultValue)
  }
  const mirror = byID('mirror'),
    glass = byID('glass')
  const profile = profiler(byID('profile'), byID('performanceReadout'))
  const menu = byID('displayMenu'),
    style = byID('theme'),
    size = byID('typeSize')
  const system = document.createElement('div')
  system.className = 'system-bar'
  system.setAttribute('aria-hidden', 'true')
  system.innerHTML =
    '<span>9:41</span><i></i><svg viewBox="0 0 48 12" width="48" height="12"><path d="M0 11V8h3v3zm5 0V6h3v5zm5 0V4h3v7zm5 0V1h3v10z" fill="currentColor"/><rect x="25" y="1" width="20" height="10" rx="3" stroke="currentColor" fill="none"/><rect x="26.5" y="2.5" width="17" height="7" rx="2" fill="currentColor"/></svg>'
  shell.append(system)
  let paired = false,
    live,
    web,
    frame,
    turns = 0,
    folded = false,
    bookFolded = true
  const directions = ['portrait', 'landscapeLeft', 'portraitUpsideDown', 'landscapeRight']
  const previewPreset = () => ['Phone', 'Tablet', 'Book'].includes(device.value)
  const isFolded = () => (device.value === 'Book' ? bookFolded : folded)
  function parameters() {
    const options = new URLSearchParams({
      device: device.value,
      orientation: previewPreset() ? directions[turns] : turns % 2 ? 'landscape' : 'portrait',
      fold: isFolded() ? 'closed' : 'open',
      zoom: zoom.value,
      theme: style.value,
      size: size.value,
    })
    if (device.value === 'Custom')
      for (const c of [width, height, insets]) options.set(c.id, c.value)
    return options
  }
  function restore() {
    const params = new URLSearchParams(location.search)
    // Swift Preview links use lowercase device names and directional rotations.
    // Keep the editor's iPhone / Foldable presets distinct from those sizes.
    const presets = new Map([
      ['phone', 'Phone'],
      ['foldable', 'Book'],
      ['tablet', 'Tablet'],
      ['window', 'Window'],
      ['iphone17pro', 'Phone'],
      ['duo', 'Book'],
      ['ipadpro11', 'Tablet'],
    ])
    const preset = presets.get(params.get('device'))
    if (preset) params.set('device', preset)
    if (params.get('zoom') === 'fit') params.set('zoom', '0')
    for (const control of [device, zoom, style, size, insets]) {
      if (!control) continue
      const value = params.get(control === size ? 'size' : control.id)
      if ([...control.options].some((item) => item.value === value)) control.value = value
    }
    for (const field of [width, height]) field.value = dimension(field, params.get(field.id))
    if (device.value === 'Book') bookFolded = params.get('fold') !== 'open'
    else folded = params.get('fold') === 'closed'
    const direction = params.get('orientation')
    turns = direction === 'landscape' ? 1 : Math.max(0, directions.indexOf(direction))
    // Lowercase Swift Preview URLs name the active panel orientation.
    // PocketSwift stores physical turns so the hinge can keep its pose.
    if (preset === 'Book' && !bookFolded && directions.includes(direction)) turns = (turns + 3) % 4
  }
  restore()
  let dimensions = [],
    traits = []
  const motion=byID('reduceMotion'),power=byID('lowPower')
  const disconnected=byID('disconnected')
  const angles=['tiltPitch','tiltRoll','tiltYaw'].map(byID)
  const stream=byID('tiltStream')
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  if(motion)motion.checked=reduced.matches
  function syncMotion() {
    const active=motion?.checked??reduced.matches
    screen.toggleAttribute('data-reduce-motion',active)
    if(active)for(const animation of screen.getAnimations({subtree:true}))animation.cancel()
  }
  syncMotion()
  reduced.addEventListener('change',()=>{
    if(motion)motion.checked=reduced.matches
    syncMotion()
    web?.settings(environment())
  })
  const environment = () => [
    ...dimensions,
    Number(style.value === 'dark'),
    size.selectedIndex,
    Number(!!navigator.mediaDevices?.getUserMedia),
    ...traits.slice(0,3),
    (traits[3]||0) | ((motion?.checked??reduced.matches)?4:0) | (power?.checked?8:0) |
      (document.hidden?16:0) | (disconnected?.checked?32:0),
    ...angles.map(control=>Number(control?.value||0)*Math.PI/180),Number(!!stream?.checked),
  ]
  // The inner panel's native upright orientation is a quarter turn away
  // from the cover panel. Use the same angle for paint, capture and HID.
  const angle = () =>
    device.value === 'Window'
      ? 0
      : device.value === 'Duo' && !folded
        ? turns % 2
          ? 0
          : 90
        : turns % 2
          ? -90
          : 0
  const current = () => ({ screen, frame, paired, angle: angle(), system })
  function resize() {
    const rotated = turns % 2 !== 0
    const custom = device.value === 'Custom'
    const full = device.value === 'Window'
    const preview = previewPreset()
    const edge = preview || full || (custom && insets.value === 'none')
    shell.classList.toggle('window', full)
    byID('rotate').hidden = zoom.hidden = full
    shell.classList.toggle('edge', edge)
    byID('editSize').hidden = byID('dimensions').hidden = !custom
    if (custom) byID('editSize').textContent = dimension(width) + ' × ' + dimension(height)
    const duo = device.value === 'Duo'
    const book = duo || device.value === 'Foldable' || device.value === 'Book'
    fold.hidden = !book
    fold.textContent = isFolded() ? 'Unfold' : 'Fold'
    let [w, h] = {
      iPhone: [390, 844],
      Phone: [400, 864],
      Tablet: [832, 1200],
      Book: bookFolded ? [480, 672] : [960, 672],
      Window: [Math.max(1, host.clientWidth), Math.max(1, host.clientHeight)],
      iPad: [820, 1180],
      Custom: [dimension(width), dimension(height)],
      Duo: folded ? [466, 678] : [669, 951],
      Foldable: folded ? [345, 780] : [690, 780],
    }[device.value]
    if (live && frame) {
      w = Math.round(frame.width / (device.value === 'iPad' ? 2 : 3))
      h = Math.round(frame.height / (device.value === 'iPad' ? 2 : 3))
      frame.style.width = w + 'px'
      frame.style.height = h + 'px'
      frame.style.transform = 'translate(-50%,-50%) rotate(' + angle() + 'deg)'
      live.angle(angle())
    }
    if (angle()) [w, h] = [h, w]
    const tablet =
      device.value === 'iPad' || device.value === 'Tablet' || (custom && insets.value === 'tablet')
    const compact = full || custom ? w < 600 : !tablet && (!book || isFolded())
    const short = full || custom ? h < 500 : compact && rotated
    // These are logical device traits. CSS zoom and the host's Retina
    // setting must not change the simulated display scale.
    const density = full ? devicePixelRatio : tablet || (preview && !compact) ? 2 : 3
    const direction = full ? (w > h ? 4 : 1) : [1, 4, 2, 3][turns]
    traits = [density, Number(tablet), direction, Number(compact) + 2 * Number(short)]
    const pads = preview
      ? [compact && !rotated ? 32 : 24, 0, 16]
      : edge
        ? [0, 0, 0]
        : duo
          ? rotated
            ? [folded ? 52 : 82, 0, 34]
            : [0, 0, 34]
          : tablet
            ? [24, 0, 20]
            : rotated
              ? [0, 54, 21]
              : [62, 0, 34]
    const right = duo && !rotated ? 84 : pads[1]
    dimensions = [w, h, pads[0], right, pads[2], pads[1]]
    byID('viewSize').textContent =
      w +
      ' × ' +
      h +
      ' pt · ' +
      (edge && !preview
        ? 'Edge to edge'
        : 'Safe area ' + pads[0] + ' / ' + right + ' / ' + pads[2] + ' / ' + pads[1])
    screen.style.setProperty('--safe-top', pads[0] + 'px')
    screen.style.setProperty('--safe-side', pads[1] + 'px')
    screen.style.setProperty('--safe-right', right + 'px')
    screen.style.setProperty('--safe-bottom', pads[2] + 'px')
    system.hidden = edge || (!!live && !paired)
    system.classList.toggle('compact', tablet)
    system.classList.toggle('landscape', rotated && !tablet && !duo)
    system.classList.toggle('duo', duo)
    system.classList.toggle('cover', duo && folded)
    system.classList.toggle('side', duo && !rotated)
    screen.style.width = w + 'px'
    screen.style.height = h + 'px'
    web?.settings(environment())
    const fitScale = (cols, rows) =>
      Math.min(
        (host.clientWidth - 18 - (cols - 1) * 21) / (cols * (w + 18)),
        (host.clientHeight - 14 - rows * 27 - (rows - 1) * 21) / (rows * (h + 18)),
      )
    const vertical = paired && fitScale(1, 2) > fitScale(2, 1)
    const cols = paired && !vertical ? 2 : 1
    const rows = vertical ? 2 : 1
    const gap = paired ? 21 : 0
    const gutter = paired ? 27 : 0
    const fit = Math.min(
      (host.clientWidth - 18 - (cols - 1) * gap) / (cols * (w + 18)),
      (host.clientHeight - 14 - rows * gutter - (rows - 1) * gap) / (rows * (h + 18)),
      1,
    )
    const scale = full ? 1 : Math.max(0.01, Number(zoom.value) || fit)
    const dx = (w + 18) * scale + gap,
      dy = (h + 18) * scale + gap + gutter
    const startX = Math.max(0, (host.clientWidth - cols * dx + gap) / 2) + ((w + 18) * scale) / 2
    const startY =
      Math.max(0, (host.clientHeight - rows * dy + gap) / 2) + ((h + 18) * scale) / 2 + gutter
    function position(node, x, y) {
      node.style.transform = 'translate(-50%,-50%) scale(' + scale + ')'
      node.style.left = x + 'px'
      node.style.top = y + 'px'
      node.style.setProperty('--inverse', 1 / scale)
    }
    position(shell, full ? w / 2 : startX, full ? h / 2 : startY)
    if (paired) {
      glass.style.width = w + 'px'
      glass.style.height = h + 'px'
      position(mirror, startX + (cols - 1) * dx, startY + (rows - 1) * dy)
    }
    const fixed = !full && zoom.value !== '0'
    host.style.overflow = fixed ? 'auto' : 'hidden'
    pan(fixed, dx * cols - gap > host.clientWidth || dy * rows - gap > host.clientHeight)
    if (notify) {
      const layout = parameters().toString()
      if (layout !== previousLayout) notify((previousLayout = layout))
    }
    const viewport = [w, h, cols, rows, scale].join('/')
    if (viewport !== previousViewport) {
      previousViewport = viewport
      host.scrollTo(0, 0)
    }
  }
  new ResizeObserver(resize).observe(host)
  byID('rotate').onclick = () => {
    turns = (turns + 1) % (previewPreset() && !live ? 4 : 2)
    live?.rotate(turns % 2 !== 0)
    resize()
  }
  fold.onclick = () => {
    if (device.value === 'Book') bookFolded = !bookFolded
    else folded = !folded
    live?.fold(folded)
    resize()
  }
  device.addEventListener('change', () => {
    if (!live) resize()
  })
  for (const field of [width, height])
    field.onchange = () => {
      field.value = dimension(field)
      resize()
    }
  insets.onchange = resize
  byID('editSize').onclick = () => {
    byID('display').click()
    width.select()
  }
  zoom.onchange = resize
  function updateSettings() {
    if (!menu) return
    const dark = web?.appearance(style.value === 'dark') ?? (style.value === 'dark')
    screen.classList.toggle('dark', dark)
    system.classList.toggle('dark', dark)
    screen.style.setProperty('--typeScale', [0.88, 1, 1.24, 1.94][size.selectedIndex])
    web?.settings(environment())
    live?.settings(style.value, size.value)
  }
  if (menu) {
    if(motion)motion.onchange=()=>{syncMotion();web?.settings(environment())}
    if(power)power.onchange=()=>web?.settings(environment())
    if(disconnected)disconnected.onchange=()=>web?.settings(environment())
    if(stream){
      const update=()=>{
        for(const angle of angles)angle.setAttribute('aria-valuetext',angle.value+'°')
        web?.settings(environment())
      }
      for(const angle of angles)angle.oninput=update
      stream.onchange=update
      byID('tiltReset').onclick=()=>{
        for(const angle of angles)angle.value='0'
        stream.checked=false
        update()
      }
    }
    byID('display').onclick = () => {
      byID('captureInfo').textContent = ''
      menu.showModal()
    }
    byID('closeDisplay').onclick = () => menu.close()
    size.onchange = style.onchange = () => {
      updateSettings()
      resize()
    }
    const stage = byID('stage')
    const reveal = document.createElement('button')
    reveal.id = 'showControls'
    reveal.hidden = true
    reveal.innerText = 'Show controls'
    stage.append(reveal)
    function focusMode(enabled) {
      menu.close()
      stage.classList.toggle('immersive', enabled)
      reveal.hidden = !enabled
      if (enabled) reveal.focus({ preventScroll: true })
      else byID('display').focus({ preventScroll: true })
      resize()
    }
    byID('hideControls').onclick = () => focusMode(true)
    reveal.onclick = () => focusMode(false)
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !reveal.hidden && !document.querySelector('dialog[open]'))
        focusMode(false)
    })
    byID('capture').onclick = async () => {
      const button = byID('capture')
      button.disabled = true
      try {
        await capturePreview(current())
        menu.close()
      } catch (e) {
        byID('captureInfo').textContent = e.message
      } finally {
        button.disabled = false
      }
    }
  }
  document.addEventListener('visibilitychange',()=>web?.settings(environment()))
  resize()
  return {
    parameters,
    current,
    environment,
    setSession(session, canvas, compare = false, browser) {
      web = browser
      const language=byID('appLanguage')
      if(language) {
        const options=web?.languages ?? []
        byID('languageRow').hidden=!options.length
        const previous=language.value
        language.replaceChildren(new Option('Automatic',''),...options.map(tag=>new Option(tag,tag)))
        language.onchange=()=>web?.language(language.value)
        if(options.includes(previous)){
          language.value=previous
          language.onchange()
        }
      }
      paired = compare
      if (byID('inspect')) byID('inspect').hidden = !paired
      if (byID('pairTools')) {
        const link = byID('linkTouches')
        byID('pairTools').hidden = !paired
        link.setAttribute('aria-pressed', 'false')
        link.textContent = 'Link touches'
        link.onclick = () => {
          if (!paired || !live) return
          const enabled = link.getAttribute('aria-pressed') !== 'true'
          link.setAttribute('aria-pressed', String(enabled))
          link.textContent = enabled ? 'Linked → iOS' : 'Link touches'
          live.link(enabled ? screen : null)
        }
      }
      if (mirror) mirror.hidden = !paired
      host.classList.toggle('comparing', paired)
      if (!paired) glass?.replaceChildren()
      live = session
      profile(web, live)
      frame?.removeEventListener('framesize', resize)
      frame = canvas
      frame?.addEventListener('framesize', resize)
      screen.classList.toggle('simulator', !!session && !paired)
      if (turns % 2 && live) live.rotate(true)
      updateSettings()
      resize()
    },
  }
}
