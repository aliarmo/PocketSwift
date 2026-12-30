import { download } from './files.js'

export function packageViewer(openDraft) {
  const by = (id) => document.getElementById(id)
  const dialog = by('packageViewer'),
    content = by('packageBody'),
    picker = by('openPackage')
  const start = by('startPackage'),
    extract = by('extractProject'),
    licenses = by('packageNotices'),
    info = by('packageInfo')
  let worker, frame, item
  const size = (n) =>
    n < 1048576 ? Math.round(n / 1024) + ' KiB' : (n / 1048576).toFixed(1) + ' MiB'
  function clear() {
    worker?.terminate()
    worker = undefined
    frame?.remove()
    frame = undefined
    item = undefined
    dialog.classList.remove('running')
    start.disabled = true
    extract.hidden = true
    licenses.hidden = true
  }
  by('choosePackage').onclick = () => {
    by('openProject').close()
    picker.click()
  }
  function open(file) {
    clear()
    by('packageName').textContent = file.name
    content.textContent = 'Reading the local package…'
    info.textContent = 'Checking the WASM header before launch.'
    start.textContent = 'Run locally'
    start.title = ''
    dialog.showModal()
    function failed(message) {
      clear()
      content.textContent = message
      info.textContent = 'Could not open this file.'
    }
    const reader = new Worker('/package-worker.js', { type: 'module' })
    worker = reader
    reader.onmessage = ({ data }) => {
      if (worker !== reader) return
      if (data.error) return failed(data.error)
      worker.terminate()
      worker = undefined
      item = data
      const s = data.stats
      const label = document.createElement('h3')
      label.textContent = s.format + ' · ' + size(s.bytes) + ' WASM'
      const facts = document.createElement('p')
      facts.textContent =
        s.imports +
        ' imports · ' +
        s.namespaces +
        ' namespaces · ' +
        s.exports +
        ' exports' +
        (s.scene ? ' · ' + size(s.scene) + ' scene' : '')
      const note = document.createElement('p')
      note.textContent = item.project
        ? 'Review the saved source in a new draft without running it. The isolated preview can contain different code. Only run apps you trust.'
        : 'Only run previews you trust. The app opens in an isolated frame. Its source is unavailable here.'
      content.replaceChildren(label, facts, note)
      info.textContent = s.matched
        ? 'Program digest matches this package.'
        : 'Ready to run in this browser.'
      licenses.hidden = !item.notices
      extract.hidden = !item.project
      start.disabled = false
    }
    reader.onerror = () => {
      if (reader === worker) failed('The preview reader could not start.')
    }
    worker.postMessage(file)
  }
  picker.onchange = () => {
    if (picker.files.length) open(picker.files[0])
    picker.value = ''
  }
  extract.onclick = () => {
    if (!item?.project) return
    const { files, selection } = item.project
    dialog.close()
    openDraft(files, selection)
  }
  licenses.onclick = () => {
    if (item?.notices) download('licenses.txt', new Blob([item.notices], { type: 'text/plain' }))
  }
  start.onclick = () => {
    if (!item) return
    if (frame) {
      frame.contentWindow.postMessage('pocketswift:restart', '*')
      return
    }
    frame = document.createElement('iframe')
    frame.title = 'Local package viewer'
    frame.sandbox = 'allow-scripts'
    frame.referrerPolicy = 'no-referrer'
    frame.src = '/isolated'
    content.replaceChildren(frame)
    dialog.classList.add('running')
    info.textContent = item.stats.format + ' · Local preview'
    // Reopening replays the entire package. The viewer's own Reload or
    // Restart command resets only the app, retaining the chosen layout.
    start.textContent = 'Reopen'
    start.title =
      'Reset the whole preview. Use Reload or Restart inside it to keep the device layout.'
  }
  window.addEventListener('message', (event) => {
    if (
      !frame ||
      event.source !== frame.contentWindow ||
      event.origin !== 'null' ||
      event.data !== 'pocketswift:ready'
    )
      return
    // The package stays on this device. The recipient is the
    // specific opaque shell created by the user's latest press of Run.
    if (!item?.page) return
    const page = item.page
    item.page = null
    frame.contentWindow.postMessage(page, '*', [page.buffer])
  })
  by('closePackage').onclick = () => dialog.close()
  // A dialog close event is queued. It may arrive after another file
  // was opened, in which case the new reader must stay alive.
  dialog.onclose = () => {
    if (!dialog.open) clear()
  }
  return open
}
