import { appTarget, previewOptions } from './swift.js'
import { projectCheck } from './project-check.js'
import { blockingImports } from './compatibility.js'
import { controlsFor, fromRecipe, replaceValues, swiftLiteral } from './tuning.js'
import { tunePanel } from './tune-panel.js'
import bloom from '../examples/Bloom.swift'
import { packageViewer } from './packages.js'
import { inspect } from './compare.js'
import plans from '../examples/Closet/Plans.swift'
import closet from '../examples/Closet/App.swift'
import illustration from '../examples/Closet/Illustration.swift'
import daybook from '../examples/Daybook.swift'
import relay from '../examples/Relay.swift'
import swatches from '../examples/Swatches.swift'
import fieldNotes from '../examples/FieldNotes/App.swift'
import photoSource from '../examples/FieldNotes/PhotoSource.swift'
import position from '../examples/FieldNotes/Position.swift'
import { compilerInput } from './abi.js'
import {choosePreviewConfig} from './preview-config.js'
import {launchControls} from './launch-options.js'
import queue from '../examples/Queue.swift'
import orbit from '../examples/Orbit.swift'
import prism from '../examples/Prism/App.swift'
import model from '../examples/Prism/Sculpture.swift'
import shader from '../examples/Prism/Finish.metal'
import { highlighted } from './highlight.js'
import { deviceControls } from './device.js'
import { mount } from './render.js'
import { agentPanel } from './agent.js'
import { simulator } from './simulator.js'
import { download, importProject, exportProject } from './files.js'
import { choosePackages } from './package-dialog.js'
import { repositoryPicker } from './repository-dialog.js'
import {dropTarget} from './drop.js'
import { inspectArtwork } from './catalog-art.js'
import { validate, localAsset, browserInputs, copySource, bundleFile, fileLabel } from './project.js'
import {binaryFile,inspectMedia} from './media.js'
const $ = (id) => document.getElementById(id)
const source = $('source'),
  screen = $('screen')
const single = (source) => [{ name: 'App.swift', source }]
let active,
  last,
  revision = 0,
  current,
  selected,
  importCount = 0,
  engine = 'web',
  building = false,
  waiting // Set while a run waits for the simulator. Browser can end the wait.
let capabilities = {}
let agent
let recording = false,
  clock
const drafts = new Map([
  ['Bloom', [{ name: 'Bloom.swift', source: bloom }]],
  ['Orbit', single(orbit)],
  ['Relay', single(relay)],
  ['Daybook', single(daybook)],
  ['Swatches', single(swatches)],
  ['Queue', single(queue)],
  [
    'Closet',
    [
      { name: 'App.swift', source: closet },
      { name: 'Illustration.swift', source: illustration },
      { name: 'Plans.swift', source: plans },
    ],
  ],
  [
    'FieldNotes',
    [
      { name: 'App.swift', source: fieldNotes },
      { name: 'PhotoSource.swift', source: photoSource },
      { name: 'Position.swift', source: position },
    ],
  ],
  [
    'Prism',
    [
      { name: 'App.swift', source: prism },
      { name: 'Sculpture.swift', source: model },
      { name: 'Finish.metal', source: shader },
    ],
  ],
])
const scopes = new Map()
const repositories = new Map()
const previews = new Map()
const controls = deviceControls()
const project = () => drafts.get(current)
const updateCheck=projectCheck(project,(file,{index,name,line})=>{
  tab(true)
  selectFile(file)
  source.focus({preventScroll:true})
  source.setSelectionRange(index,index+name.length)
  const height=parseFloat(getComputedStyle(source).lineHeight)||20
  source.scrollTop=Math.max(0,(line-1)*height-source.clientHeight/3)
  sync()
},async ({files,key})=>{
  openDraft(files.map(copySource),key,undefined,true)
  mode('web')
  await run()
})
const snapshot = () => validate(project().map(copySource))
const targets = new Map()
const standaloneDrafts = new Set()
const target = $('previewTarget')
const launchSettings=launchControls($('launchControls'),()=>{
  $('displayMenu').close()
  mode('web')
  run()
})
let targetTimer
function refreshTargets() {
  $('motionControls').hidden=!project().some(f=>f.name.endsWith('.swift')&&/\bimport\s+CoreMotion\b/.test(f.source))
  clearTimeout(targetTimer)
  updateCheck()
  let options
  try {
    options = previewOptions(project(),{standalone:standaloneDrafts.has(current)})
  } catch {
    return
  } // unfinished macro while typing
  const previous = targets.get(current)
  target.replaceChildren(...options.map(({ key, title }) => new Option(title, key)))
  target.hidden = options.length < 2
  if (previous && options.some((o) => o.key === previous)) target.value = previous
  targets.set(current, target.value)
  launchSettings.refresh(project(),target.value)
}
function forPreview() {
  refreshTargets()
  return appTarget(snapshot(), target.value, { forPreview: true })
}
target.onchange = () => {
  targets.set(current, target.value)
  changed()
  run()
}
function busy(flag) {
  building = flag
  flag = flag || recording
  target.disabled = flag
  $('buildMode').disabled = flag
  $('record').disabled = flag
  $('linkTouches').disabled = building
  $('livePanel').inert = flag
  for (const id of [
    'run',
    'example',
    'restart',
    'web',
    'import',
    'offline',
    'offlineZip',
    'playExport',
    'popout',
  ])
    $(id).disabled = flag
  if (waiting && !recording) $('web').disabled = false
  $('native').disabled = $('compare').disabled = flag || !capabilities.native
  $('device').disabled = flag && engine !== 'web'
  $('fold').disabled = flag
  $('restart').disabled = flag || !last
  $('launchControls').querySelector('[data-apply]').disabled=flag
  // The agent owns the files until its turn ends.
  const locked = Boolean(agent?.working)
  source.readOnly = locked
  $('addFile').disabled = $('fileMenu').disabled = locked
  if (locked) $('example').disabled = $('import').disabled = $('livePanel').inert = true
}
function tab(editing) {
  document.body.classList.toggle('editing', editing)
  $('codeTab').classList.toggle('active', editing)
  $('previewTab').classList.toggle('active', !editing)
  sync()
}
$('codeTab').onclick = () => tab(true)
$('previewTab').onclick = () => tab(false)
function sync() {
  $('numbers').scrollTop = $('highlight').scrollTop = source.scrollTop
  $('highlight').scrollLeft = source.scrollLeft
}
const marked = new Map()
function paint() {
  marked.clear()
  $('numbers').textContent =
    source.value
      .split('\n')
      .map((_, i) => i + 1)
      .join('\n') + '\n '
  if (source.value.length <= 100000) {
    $('highlight').innerHTML =
      highlighted(source.value, selected.name, !$('livePanel').hidden) + '\n '
    for (const node of $('highlight').querySelectorAll('[data-tune-line]'))
      marked.set(Number(node.dataset.tuneLine), node)
  } else $('highlight').textContent = source.value + '\n '
  sync()
}
function selectFile(file) {
  refreshTargets()
  previewAction()
  selected = file
  $('files').replaceChildren(...project().map((f) => new Option(fileLabel(f), fileLabel(f), false, f === file)))
  const asset = localAsset(file.name)
  $('resourceImage').clearMedia?.()
  $('resource').hidden = !asset
  $('code').hidden = asset
  if (asset) {
    const preview = $('resourceImage')
    preview.onload = () => {
      $('resourceCaption').textContent =
        file.name + ' · ' + preview.naturalWidth + ' × ' + preview.naturalHeight
    }
    if(binaryFile(file.name))$('resourceCaption').textContent=inspectMedia(preview,file)
    else inspectArtwork(preview,file,message=>{ $('resourceCaption').textContent=message })
  } else $('resourceImage').removeAttribute('src')
  source.value = asset ? '' : file.source
  source.scrollTop = source.scrollLeft = 0
  const multiple = project().length > 1 || asset
  $('ask').disabled = multiple
  const canDraft = capabilities.drafts !== false
  document.querySelector('form').hidden = multiple || !canDraft
  $('notice').textContent = multiple
    ? project().length + ' files · Use + to add source files or images.'
    : canDraft
      ? 'AI drafts change the editor only. Review before running.'
      : '⌘ / Ctrl + Enter to run · Download your work before leaving.'
  paint()
}
function editFile(adding) {
  $('dialogTitle').textContent = adding ? 'New source file' : 'Manage file'
  $('attach').hidden = !adding
  $('fileError').textContent = ''
  $('fileName').value = adding ? 'View.swift' : selected.name
  $('removeFile').hidden = adding || project().length === 1
  $('removeFile').onclick = () => {
    if (!confirm('Remove ' + selected.name + ' from this draft?')) return
    project().splice(project().indexOf(selected), 1)
    if(selected.info) {
      const replacement=project().find(f=>!f.module && f.name.endsWith('.swift'))
      if(replacement)replacement.info=selected.info
    }
    selectFile(project()[0])
    changed()
    $('fileDialog').close()
  }
  $('saveFile').onclick = () => {
    try {
      const name = $('fileName').value.trim()
      if (localAsset(name) && (adding || !localAsset(selected.name)))
        throw Error('Use Import files to attach an image, audio clip, video or 3D model.')
      if (!adding && localAsset(selected.name) && (!localAsset(name) ||
          name.slice(name.lastIndexOf('.'))!==selected.name.slice(selected.name.lastIndexOf('.'))))
        throw Error('Keep the original asset extension.')
      const next = {
        ...(!adding && selected.minimumIOS ? {minimumIOS:selected.minimumIOS} : {}),
        ...(!adding && selected.mainActor ? {mainActor:true} : {}),
        ...(!adding && selected.swift6 ? {swift6:true} : {}),
        ...(!adding && selected.info ? {info:selected.info} : {}),
        ...(!adding && selected.module ? {module:selected.module} : {}),
        ...(!adding && selected.namespace ? {namespace:selected.namespace} : {}),
        name,
        source: adding
          ? bundleFile(name) ? (name.endsWith('.json') ? '{}\n' : name.endsWith('.plist')?'<plist version="1.0"><dict></dict></plist>\n':'') : name.endsWith('.metal')
            ? '#include <metal_stdlib>\nusing namespace metal;\n'
            : 'import SwiftUI\n\n'
          : selected.source,
      }
      validate(adding ? [...project(), next] : project().map((f) => (f === selected ? next : f)))
      if (adding) project().push(next)
      else project()[project().indexOf(selected)] = next
      selectFile(next)
      changed()
      $('fileDialog').close()
      source.focus()
    } catch (e) {
      $('fileError').textContent = e.message
    }
  }
  $('fileDialog').showModal()
  $('fileName').select()
}
$('fileName').onkeydown = (e) => {
  if (e.key === 'Enter') $('saveFile').click()
}
$('cancelFile').onclick = () => $('fileDialog').close()
$('addFile').onclick = () => editFile(true)
$('attach').onclick = () => $('attachments').click()
$('attachments').onchange = async () => {
  try {
    const extra = await importProject($('attachments').files)
    validate([...project(), ...extra])
    project().push(...extra)
    selectFile(extra[0])
    changed()
    $('fileDialog').close()
  } catch (e) {
    $('fileError').textContent = e.message
  } finally {
    $('attachments').value = ''
  }
}
$('fileMenu').onclick = () => editFile(false)
$('files').onchange = () => selectFile(project().find((f) => fileLabel(f) === $('files').value))
function changed() {
  hidePanel()
  clearTimeout(targetTimer)
  targetTimer = setTimeout(refreshTargets, 140)
  revision++
  $('info').textContent = 'Edited'
  agent?.edited()
}
const narrow = matchMedia('(max-width:760px)')
function movePanel() {
  const anchor = narrow.matches ? $('metrics') : document.querySelector('form')
  anchor.before($('livePanel'))
}
narrow.onchange = movePanel
movePanel()
function hidePanel() {
  $('livePanel').hidden = true
  marked.clear()
  $('liveInputs').replaceChildren()
  $('shuffleTuning').onclick = $('resetTuning').onclick = null
}
function jump(control) {
  const file = project().find((f) => f.name === control.file)
  if (!file) return
  if (file !== selected) selectFile(file)
  agent?.source()
  tab(true)
  // The textarea normalizes CRLF and preceding edits can change widths.
  const match = controlsFor([{ name: file.name, source: source.value }]).find(
    (c) => c.line === control.line,
  )
  if (!match) return
  source.focus({ preventScroll: true })
  source.setSelectionRange(match.from, match.to)
  const style = getComputedStyle(source)
  const top = (match.line - 1) * parseFloat(style.lineHeight) + parseFloat(style.paddingTop)
  source.scrollTop = Math.max(0, top - source.clientHeight / 3)
  const node = marked.get(match.line)
  if (node) source.scrollLeft = Math.max(0, node.offsetLeft - source.clientWidth / 2)
  sync()
}
// Tune the running instance and keep ordinary Swift literals in the draft.
// Offsets always refer to immutable inputs, even across 9 → 10 → 9 edits.
function showPanel(build, web) {
  hidePanel()
  if (!build.tuning?.length || build.revision !== revision) return
  const panel = tunePanel(
    $('liveInputs'),
    build.tuning,
    (values) => {
      if (building || last !== build || build.revision !== revision) return
      build.values = values
      web.tune(values)
      const next = replaceValues(build.original, build.tuning, values)
      project().forEach((file, i) => (file.source = next[i].source))
      if (!localAsset(selected.name) && source.value !== selected.source) {
        const { scrollTop, scrollLeft, selectionStart, selectionEnd } = source
        source.value = selected.source
        source.setSelectionRange(selectionStart, selectionEnd)
        source.scrollTop = scrollTop
        source.scrollLeft = scrollLeft
        // Do not invoke the syntax highlighter on every pointer event.
        if (!marked.size) $('highlight').textContent = source.value + '\n '
        else
          build.tuning.forEach((control, i) => {
            if (control.file !== selected.name) return
            const node = marked.get(control.line)
            const literal =
              values[i] === control.initial
                ? build.original
                    .find((f) => f.name === control.file)
                    .source.slice(control.from, control.to)
                : swiftLiteral(control, values[i])
            if (node && node.textContent !== literal) node.textContent = literal
          })
        sync()
      }
      $('info').textContent = 'Live'
    },
    { jump },
  )
  panel.set(build.values, false)
  $('livePanel').hidden = false
  paint()
  $('shuffleTuning').onclick = panel.shuffle
  $('resetTuning').onclick = panel.reset
}
source.onscroll = sync
source.oninput = () => {
  selected.source = source.value
  changed()
  paint()
}
source.onkeydown = (e) => {
  if (e.key === 'Tab') {
    e.preventDefault()
    source.setRangeText('    ', source.selectionStart, source.selectionEnd, 'end')
    source.oninput()
  }
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault()
    $('run').click()
  }
}
function status(text) {
  $('status').textContent = text
  $('status').className = text === 'Live' ? 'live' : ''
}
function error(e) {
  $('error').hidden = false
  $('error').textContent = e.message || String(e)
  status(active ? 'Previous build' : 'Error')
  tab(true)
}
async function request(path, body, accept = '*/*') {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw Object.assign(Error((await r.text()) || r.statusText), { status: r.status })
  return r
}
async function launch(body, progress) {
  const response = await request('/native', body, 'application/x-ndjson')
  if (!response.headers.get('content-type')?.includes('ndjson')) return response.json()
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) throw Error('Simulator build disconnected. Try Run again.')
    const lines = (buffer + value).split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (!line) continue
      const item = JSON.parse(line)
      if (item.error) throw Error(item.error)
      if (item.token) return item
      progress(item.stage)
    }
  }
}
// The server finishes a launch even when nobody waits for it. Returning to the
// same app joins that launch. Different source has to wait for its turn.
let pendingIOS
async function launchIOS(body, wait, progress) {
  const key = JSON.stringify(body)
  while (pendingIOS && pendingIOS.key !== key) {
    progress('Finishing the previous iOS build')
    await pendingIOS.result.catch(() => {})
    if (wait.left) throw wait
  }
  if (!pendingIOS) {
    const job = (pendingIOS = { key, stage: 'Preparing iOS', start: performance.now() })
    job.result = launch(body, (stage) => {
      job.stage = stage
      job.progress(stage, job.start)
    }).finally(() => {
      pendingIOS = undefined
      $('native').classList.remove('pending')
    })
    job.result.catch(() => {}) // Reported to whoever still waits.
  }
  pendingIOS.progress = progress
  progress(pendingIOS.stage, pendingIOS.start)
  return pendingIOS.result
}
// Fetch the self-contained Worker only once. Restart can launch the cached
// module even when the local server is no longer reachable.
let cachedWorker
async function workerSource() {
  if (!capabilities.workerBundle) return '/worker.js'
  if (!cachedWorker)
    cachedWorker = fetch('/worker.js')
      .then(async (response) => {
        if (!response.ok) throw Error('Could not load the Swift Worker.')
        return URL.createObjectURL(
          new Blob([await response.arrayBuffer()], { type: 'text/javascript' }),
        )
      })
      .catch((error) => {
        cachedWorker = null
        throw error
      })
  return cachedWorker
}
const engines = ['web', 'native', 'compare']
function mode(value) {
  engine = value
  for (const id of engines) $(id).setAttribute('aria-pressed', String(id === value))
  const local = value !== 'web'
  const noFold = local && !capabilities.foldable
  $('device').querySelector('[value="Foldable"]').disabled = local
  const browserOnly = ['Custom', 'Window', 'Phone', 'Tablet', 'Book']
  for (const name of browserOnly)
    $('device').querySelector('[value="' + name + '"]').disabled = local
  if (local && browserOnly.includes($('device').value))
    $('device').value = { Tablet: 'iPad', Book: 'Duo' }[$('device').value] || 'iPhone'
  $('device').querySelector('[value="Duo"]').disabled = noFold
  if (local && $('device').value === 'Foldable') $('device').value = 'Duo'
  if (noFold && $('device').value === 'Duo') $('device').value = 'iPhone'
  $('fold').hidden = !['Foldable', 'Duo', 'Book'].includes($('device').value)
}
// Returns true, or the error that kept the previous build on screen. Quiet
// builds leave reporting to the caller.
async function run(restart = false, quiet = false) {
  if (recording || building || (restart && !last)) return
  const seq = revision,
    start = performance.now()
  busy(true)
  $('error').hidden = true
  $('error').textContent = ''
  status('Building…')
  let timer, web, ios, canvas, crash, wait, rerun
  const pair = engine === 'compare',
    local = engine !== 'web'
  const session = {
    stop() {
      web?.stop()
      ios?.stop()
    },
    record: (start) => ios?.record(start),
    insert: (value) => ios.insert(value),
  }
  function runtimeError(e, reject) {
    if (active === session) {
      if (building) return
      if (recording) recordingState({ error: e.message })
      active = null
      hidePanel()
      $('recordPanel').hidden = true
      $('insertPanel').hidden = true
      $('pairTools').hidden = true
      session.stop()
      error(e)
      if (e.crash) agent?.crashed(e)
    } else reject(e)
  }
  try {
    if (!restart) refreshTargets()
    const original = restart ? last.original : snapshot()
    const selection = restart ? last.selection : target.value
    const files = restart ? last.files : appTarget(original, selection, { forPreview: true })
    const device = $('device').value
    const build = {
      files,
      name: restart ? last.name : current,
      original,
      selection,
      revision: restart ? last.revision : seq,
      engine,
      device,
      scope: restart
        ? last.scope
        : (scopes.get(current) ?? current) + (target.value ? '#' + target.value : ''),
    }
    if (engine !== 'native') {
      build.fast = restart ? last.fast : capabilities.fastPreview && $('buildMode').value === 'fast'
      if(!pair)build.launch=restart?last.launch:launchSettings.read()
      if(!restart){
        const problem=blockingImports(updateCheck())
        if(problem)throw Error(problem)
      }
      // Native comparison and exports use the exact editor text. Only
      // browser-only builds need dynamic lookups in the compiled program.
      build.tuning = !local && capabilities.play ? controlsFor(original) : []
      build.values = restart ? last.values : build.tuning.map((control) => control.initial)
      const browserFiles = (build.browserFiles = build.tuning.length
        ? appTarget(replaceValues(original, build.tuning), selection, { forPreview: true })
        : files)
      if (
        last?.program &&
        build.fast === last.fast &&
        (restart ||
          (browserFiles.length === last.browserFiles.length &&
            browserFiles.every(
              (file, i) =>
                fileLabel(file) === fileLabel(last.browserFiles[i]) && file.source === last.browserFiles[i].source,
            )))
      )
        build.program = last.program
      else {
        if (!capabilities.multiFile && files.length !== 1)
          throw Error('Restart PocketSwift to enable projects with multiple source files.')
        const r = await request(
          '/compile',
          capabilities.multiFile
            ? { files: capabilities.artworkReferences && !pair ? browserInputs(browserFiles) : browserFiles,
                compare: pair, fastPreview: build.fast }
            : { source: compilerInput(files[0].source) },
        )
        build.program =
          WebAssembly.compileStreaming && r.headers.get('content-type') === 'application/wasm'
            ? await WebAssembly.compileStreaming(r)
            : await WebAssembly.compile(await r.arrayBuffer())
      }
      const workerURL = await workerSource()
      if(!pair)build.responseSet=restart?last.responseSet:await choosePreviewConfig(files,capabilities.responseSamples)
      await new Promise((resolve, reject) => {
        const staged = document.createElement('div')
        web = mount(
          staged,
          new Worker(workerURL, { type: 'module' }),
          build.program,
          resolve,
          (e) => runtimeError(e, reject),
          build.scope,
          files,
          controls.environment(),
          build.values,
          {origins:capabilities.requestOrigins,samples:capabilities.responseSamples,responseSet:build.responseSet,launch:build.launch},
        )
      })
      build.webMs = Math.round(performance.now() - start)
    }
    if (local) {
      let progress = 'Preparing iOS', since = start
      function update() {
        if (wait.left) return
        const seconds = Math.floor((performance.now() - since) / 1000)
        status(progress + (seconds > 1 ? ' · ' + seconds + 's' : '…'))
        $('iosStage').textContent = $('status').textContent
      }
      wait = waiting = {}
      const left = new Promise((_, reject) => {
        wait.leave = () => {
          wait.left = true
          reject(wait)
        }
      })
      busy(true)
      $('native').classList.remove('pending')
      $('iosLoading').hidden = false
      timer = setInterval(update, 1000)
      const { token, buildMs, launchMs, timings, canInsert } = await Promise.race([left, launchIOS(
        {
          files,
          device: device === 'Duo' ? 'Foldable' : device,
          scope: build.scope,
          preferences: {
            appearance: $('theme').value,
            size: $('typeSize').value,
            folded: controls.parameters().get('fold') === 'closed',
          },
        },
        wait,
        (stage, started = start) => {
          progress = stage
          since = started
          update()
        },
      )])
      clearInterval(timer)
      status('Connecting…')
      $('iosStage').textContent = 'Connecting…'
      Object.assign(build, { buildMs, launchMs, timings, canInsert })
      canvas = await Promise.race([left, new Promise((resolve, reject) => {
        ios = simulator(token, resolve, (e) => runtimeError(e, reject), recordingState)
      })])
    }
    active?.stop()
    active = session
    last = build
    web?.attach(screen)
    if (canvas) (pair ? $('glass') : screen).replaceChildren(canvas)
    controls.setSession(ios, canvas, pair, web)
    showPanel(build, web)
    $('recordPanel').hidden = !ios
    $('insertPanel').hidden = !build.canInsert
    $('iosText').value = ''
    status('Live')
    const elapsed = Math.round(performance.now() - start)
    const hasMetal = files.some((f) => f.name.endsWith('.metal'))
    const prefix = pair ? 'Browser ' + build.webMs + ' ms · iOS' : 'iOS Simulator'
    $('metrics').title = build.timings
      ? Object.entries(build.timings)
          .map(([step, ms]) => step + ' ' + ms + ' ms')
          .join(' · ')
      : ''
    $('metrics').textContent = local
      ? prefix +
        ' · Prepare ' +
        build.buildMs +
        ' ms · Launch ' +
        build.launchMs +
        ' ms · First frame ' +
        elapsed +
        ' ms'
      : 'Swift + Rust · WebAssembly · ' +
        elapsed +
        ' ms' +
        (build.fast ? ' · Fast preview' : '') +
        (hasMetal ? ' · Metal effects → WebGL 2' : '')
    if (revision === seq && !restart)
      $('info').textContent = pair ? 'Compare' : local ? 'iOS' : 'SwiftUI'
    if (!quiet) tab(false)
    return true
  } catch (e) {
    session.stop()
    if (active && last) {
      mode(last.engine)
      if (last.engine !== 'web') $('device').value = last.device
    }
    if (e === wait) {
      rerun = !active || last.engine !== 'web'
      if (!rerun) status(revision === last.revision ? 'Live' : 'Press Run')
      $('native').classList.toggle('pending', Boolean(pendingIOS))
    } else if (quiet) status(active ? 'Previous build' : 'Error')
    else {
      error(e)
      if (e.crash) crash = e
    }
    return e
  } finally {
    clearInterval(timer)
    waiting = undefined
    $('iosLoading').hidden = true
    busy(false)
    if (crash) agent?.crashed(crash)
    if (rerun) {
      mode('web')
      run()
    }
  }
}
$('iosText').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing) $('insertText').click()
}
$('displayMenu').onclose = () => {
  $('iosText').value = ''
}
$('insertText').onclick = async () => {
  const field = $('iosText')
  if (!active || building || !field.value) return
  $('insertText').disabled = true
  $('insertText').textContent = 'Inserting…'
  $('captureInfo').textContent = ''
  try {
    await active.insert(field.value)
    $('displayMenu').close()
  } catch (e) {
    $('captureInfo').textContent = e.message
  } finally {
    $('insertText').disabled = false
    $('insertText').textContent = 'Insert'
  }
}
function recordingState(state) {
  clearInterval(clock)
  recording = !!state.started
  busy(building)
  $('rotate').disabled = recording
  $('device').disabled = recording
  $('stopRecord').hidden = !recording
  $('stopRecord').disabled = false
  if (recording) {
    const start = performance.now()
    const tick = () =>
      ($('stopRecord').textContent =
        'Stop · ' + Math.floor((performance.now() - start) / 1000) + 's')
    tick()
    clock = setInterval(tick, 1000)
  } else if (state.url) {
    const a = document.createElement('a')
    a.href = state.url
    a.download = 'PocketSwift.mp4'
    a.click()
    $('metrics').textContent =
      'Saved MP4 · ' + state.frames + ' frames · ' + Number(state.duration).toFixed(1) + ' s'
  } else if (state.error) {
    $('metrics').textContent = 'Recording failed · ' + state.error
  }
}
$('record').onclick = () => {
  if (!active || building || recording) return
  $('displayMenu').close()
  recording = true
  busy(false)
  $('rotate').disabled = true
  $('device').disabled = true
  active.record(true)
}
$('stopRecord').onclick = () => {
  $('stopRecord').disabled = true
  active?.record(false)
}
$('closeInspection').onclick = () => $('inspector').close()
$('inspect').onclick = async () => {
  $('inspect').disabled = true
  try {
    await inspect(controls.current(), last?.name)
  } catch (e) {
    error(e)
  } finally {
    $('inspect').disabled = false
  }
}
$('run').onclick = () => run()
$('restart').onclick = () => {
  if (last) {
    mode(last.engine)
    run(true)
  }
}
for (const id of engines)
  $(id).onclick = () => {
    if (waiting) waiting.leave()
    else if (engine !== id) {
      mode(id)
      run()
    }
  }
$('device').onchange = () => {
  if (engine !== 'web') run(last?.engine === engine)
}
$('example').onchange = async () => {
  hidePanel()
  const seq = ++revision
  current = $('example').value
  showRevision()
  if (!drafts.has(current)) {
    const name = current
    const folder = name === 'Slope' || $('example').selectedOptions[0].parentElement.localName === 'optgroup'
    const r = await fetch(folder ? '/examples/' + name + '.json' : '/' + name + '.swift')
    if (!r.ok) return error(Error('Could not open example.'))
    drafts.set(name, folder ? await r.json() : single(await r.text()))
  }
  if (seq !== revision) return
  selectFile(project()[0])
  agent?.show()
  await run()
}
$('export').onclick = async () => {
  try {
    refreshTargets()
    await exportProject(snapshot(), target.value)
  } catch (e) {
    error(e)
  }
}
// Do not navigate a tab that has since moved to an unrelated page.
function openViewer(entry) {
  try {
    return (
      entry &&
      !entry.viewer.closed &&
      entry.viewer.location.origin === location.origin &&
      entry.viewer.location.pathname === entry.version.url
    )
  } catch {
    return false
  }
}
function previewAction() {
  const button = $('popout')
  const existing = openViewer(previews.get(current))
  button.textContent = existing ? '↻ Update' : '↗ Preview'
  button.title = existing
    ? 'Rebuild the open preview at its current URL. Shift-click for a separate copy.'
    : 'Open an isolated browser snapshot in a new tab'
}
window.addEventListener('focus', previewAction)
$('popout').onclick = async (event) => {
  const name = current
  const previous = previews.get(name)
  const update = !event.shiftKey && openViewer(previous)
  const viewer = update ? previous.viewer : window.open('about:blank', '_blank')
  if (!viewer) return error(Error('Allow new tabs for this site to open the preview.'))
  if (!update) {
    viewer.opener = null
    viewer.document.title = 'Building PocketSwift preview…'
  }
  busy(true)
  try {
    const r = await request('/preview', {
      files: forPreview(),
      previous: update ? previous.version : undefined,
    })
    const version = await r.json()
    previews.set(name, { viewer, version })
    if (update) {
      if (openViewer(previous)) {
        viewer.location.reload()
        viewer.focus()
      }
    } else if (!viewer.closed && viewer.location.href === 'about:blank') {
      viewer.location.replace(version.url + '?' + controls.parameters())
    }
    if (!viewer.closed) {
      $('popout').textContent = '↻ Update'
      $('popout').title = 'Rebuild this preview. Shift-click to open a separate copy.'
    }
  } catch (e) {
    if (!update) viewer.close()
    if (e.status === 409) previews.delete(name)
    previewAction()
    error(e)
  } finally {
    busy(false)
  }
}
async function downloadViewer(archive) {
  busy(true)
  try {
    const r = await request(
      '/offline',
      { files: forPreview() },
      archive ? 'application/zip' : 'text/html',
    )
    download(archive ? 'PocketSwift-Offline.zip' : 'PocketSwift.html', await r.blob())
  } catch (e) {
    error(e)
  } finally {
    busy(false)
  }
}
$('offline').onclick = () => downloadViewer(false)
$('offlineZip').onclick = () => downloadViewer(true)
$('playExport').onclick = () => {
  const count = project().length
  $('included').textContent =
    'Includes all ' +
    count +
    ' project file' +
    (count === 1 ? '' : 's') +
    ' with source and bundled assets. Check for private content before sharing.'
  $('playDialog').showModal()
}
$('cancelPlay').onclick = () => $('playDialog').close()
$('savePlay').onclick = async () => {
  $('playDialog').close()
  busy(true)
  try {
    refreshTargets()
    const r = await request('/play', { files: snapshot(), selection: target.value })
    download(current + '-Play.html', await r.blob())
  } catch (e) {
    error(e)
  } finally {
    busy(false)
  }
}
const compact = matchMedia('(max-width:1040px)')
function outputMenu() {
  $('more').hidden = !compact.matches
  $('outputs').popover = compact.matches ? 'auto' : null
}
compact.onchange = outputMenu
outputMenu()
$('outputs').onclick = () => {
  if ($('outputs').matches(':popover-open')) $('outputs').hidePopover()
}
function showRevision() {
  const source = repositories.get(current)
  const link = $('sourceRevision')
  link.hidden = !source
  if (source) {
    link.href = $('example').title = source.url
    link.textContent = 'Original source · ' + source.repo + ' @ ' + source.revision.slice(0, 12) + ' ↗'
  } else {
    link.removeAttribute('href')
    link.textContent = $('example').title = ''
  }
}
function openDraft(files, selection = '', repository, standalone = false, saved) {
  if (agent?.working) throw Error('Stop the agent before opening another project.')
  const name = 'Project ' + ++importCount
  drafts.set(name, files)
  scopes.set(name, saved ? 'agent:' + saved.id : 'import:' + Date.now() + ':' + importCount)
  if (selection) {
    if (/^\d+$/.test(selection))
      selection = previewOptions(files).filter((o) => o.key)[Number(selection) - 1]?.key
    if (selection) targets.set(name, selection)
  }
  if (standalone) standaloneDrafts.add(name)
  if (repository) repositories.set(name, repository)
  const label = saved ? saved.title : repository ? repository.repo + ' · ' + repository.revision.slice(0, 7) : name + ' · ' + files[0].name
  const option = new Option(label, name, true, true)
  if (repository) option.title = repository.url
  $('example').add(option)
  current = name
  showRevision()
  changed()
  selectFile(files[0])
  $('error').hidden = true
  status('Press Run')
  tab(true)
  agent?.show()
}
// Replace only what the agent changed. Keep the selected file, preview target and
// storage scope, so @AppStorage values survive each rebuild.
function applyChanges({ write, remove }) {
  const files = project()
  for (const label of remove) {
    const index = files.findIndex((f) => fileLabel(f) === label)
    if (index >= 0) files.splice(index, 1)
  }
  for (const next of write) {
    const file = files.find((f) => fileLabel(f) === fileLabel(next))
    if (file) Object.assign(file, next)
    else files.push(next)
  }
  const { scrollTop } = source
  const kept = files.includes(selected)
  changed()
  selectFile(kept ? selected : files[0])
  if (kept) source.scrollTop = scrollTop
}
async function agentBuild() {
  let result
  while (result === undefined) {
    while (building || recording) await new Promise((done) => setTimeout(done, 100))
    if (engine !== 'web') mode('web')
    result = await run(false, true)
  }
  return result
}
const openPackage = packageViewer(openDraft)
function chooseTarget(options){
  const dialog=$('targetDialog')
  let finish
  const chosen=new Promise(resolve=>{finish=resolve})
  const select=index=>{
    dialog.close(String(index))
    finish(index)
  }
  $('targetOptions').replaceChildren(...options.map(({name,project,minimumIOS},index)=>{
    const button=document.createElement('button')
    const detail=document.createElement('small')
    button.textContent=name
    detail.textContent=project+(minimumIOS?' · iOS '+minimumIOS+'+':'')
    button.append(detail)
    button.onclick=()=>select(index)
    return button
  }))
  $('cancelTarget').onclick=()=>select(-1)
  dialog.returnValue='-1'
  dialog.oncancel=event=>{event.preventDefault();select(-1)}
  dialog.showModal()
  return chosen
}
function importError(e){
  if(e.name!=='AbortError')error(e)
}
async function openSelection(selection,repository) {
  if(!selection.length)return
  const first=selection[0]
  if(!repository && selection.length===1 && !first.webkitRelativePath && /(?:\.html?|[-_](?:Offline|Play)\.zip)$/i.test(first.name))return openPackage(first)
  const files=await importProject(selection,chooseTarget,capabilities.packageSources?choosePackages:undefined)
  if(!files.some(f=>f.name.endsWith('.swift')))
    throw Error('Choose the folder containing the Swift files and the Xcode project.')
  openDraft(files,'',repository)
}
dropTarget(openSelection,importError)
$('import').onclick = () => $('openProject').showModal()
$('cancelOpen').onclick = () => $('openProject').close()
$('chooseFolder').hidden = !('webkitdirectory' in $('openFolder'))
for (const type of ['Files', 'Folder']) {
  $('choose' + type).onclick = () => {
    $('openProject').close()
    $('open' + type).click()
  }
  $('open' + type).onchange = async ({ target }) => {
    try {
      await openSelection(Array.from(target.files))
    } catch (e) {
      importError(e)
    } finally {
      target.value = ''
    }
  }
}
document.querySelector('form').onsubmit = async (e) => {
  e.preventDefault()
  $('ask').disabled = true
  $('error').hidden = true
  const code = source.value,
    file = selected
  try {
    const r = await request('/edit', { source: code, prompt: $('prompt').value })
    const next = await r.text()
    if (selected !== file || source.value !== code)
      throw Error('Source changed during generation. Draft discarded.')
    source.focus()
    source.select()
    document.execCommand('insertText', false, next)
    source.oninput()
    $('prompt').value = ''
  } catch (e) {
    error(e)
  } finally {
    $('ask').disabled = project().length > 1
  }
}
busy(true)
try {
  const response = await fetch('/capabilities')
  if (response.ok) capabilities = await response.json()
} catch {}
if (capabilities.native)
  $('native').title = 'Build and run in a dedicated local simulator. Use trusted code only.'
else {
  $('nativeHint').textContent = (capabilities.nativeReason || 'The iOS Simulator is not available.') + ' Browser preview works without it.'
  $('nativeHint').hidden = false
  for (const id of ['native', 'compare']) {
    $(id).removeAttribute('title')
    $(id).setAttribute('aria-describedby', 'nativeHint')
  }
}
$('offline').hidden = !capabilities.multiFile
$('compatibilityReport').hidden = !capabilities.compatibilityReport
$('buildModeRow').hidden = !capabilities.fastPreview
$('buildMode').onchange = () => {
  if (engine !== 'native' && !building && active && last?.program && revision===last.revision && $('error').hidden)
    status(last.fast === ($('buildMode').value === 'fast') ? 'Live' : 'Press Run')
}
$('offlineZip').hidden = !capabilities.offlineZip
$('popout').hidden = !capabilities.snapshots
$('tryBloom').hidden = $('playExport').hidden = !capabilities.play
const example = new URLSearchParams(location.search).get('example')
if ([...$('example').options].some((item) => item.value === example)) $('example').value = example
if (example === 'Bloom' && location.hash) {
  const files = drafts.get('Bloom')
  const tuning = controlsFor(files)
  const values = fromRecipe(tuning, location.hash)
  if (values) drafts.set('Bloom', replaceValues(files, tuning, values))
}
const openRepository = capabilities.repositories && repositoryPicker(async (files, source) => {
  busy(true)
  try {
    await openSelection(files, source)
  } catch (e) {
    importError(e)
  } finally {
    busy(false)
  }
},capabilities.testedProjects)
if (capabilities.agent)
  agent = agentPanel({
    capability: capabilities.agent,
    name: () => current,
    files: () => snapshot(),
    open: (files, saved) => {
      openDraft(files.map(copySource), '', undefined, false, saved)
      return current
    },
    select: (name) => {
      $('example').value = name
      return $('example').onchange()
    },
    rename: (title) => ($('example').selectedOptions[0].textContent = title),
    apply: applyChanges,
    build: agentBuild,
    run: () => run(),
    lock: () => busy(building),
  })
busy(false)
const initial = $('example').onchange()
const savedProject = new URLSearchParams(location.search).get('agent')
if (savedProject && agent) {
  await initial
  await agent.open(savedProject)
}
const repo = new URLSearchParams(location.search).get('repo')
if (repo && openRepository) {
  await initial
  openRepository(repo)
}
