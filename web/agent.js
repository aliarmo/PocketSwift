import { fileLabel } from './project.js'

const $ = (id) => document.getElementById(id)
const REPAIRS = 3
const buildReport = 'Automatic build report from PocketSwift, not written by the user. The project does not build or start:'
const crashReport = 'Automatic crash report from PocketSwift, not written by the user. The app built, then crashed while running:'
function report(error) {
  if (!error.crash)
    return buildReport + '\n\n' + error.message.slice(0, 8000) + '\n\nFix this using only supported APIs and keep all requested features.'
  return crashReport + '\n\n' + error.message.slice(0, 8000) +
    '\nLast user action before the crash: ' + (error.action || 'none, it happened during launch or from a timer or task') +
    '\n\nA message without a "Fatal error" line usually means integer overflow, an index out of range, or an invalid conversion or range. "Maximum call stack" means endless recursion.' +
    ' A path under Swift/ is the standard library, so find the call in this project that led there.' +
    ' Data saved by earlier versions may still be loaded. Find the cause in the code, fix it and any similar case, and keep all features. Do not hide the feature or ignore the action.'
}
export const starter = `import SwiftUI

@main
struct MyApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}

struct ContentView: View {
    var body: some View {
        Text("New app")
    }
}
`
export const newId = () =>
  new Date().toISOString().slice(0, 10).replaceAll('-', '') + '-' +
  Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => n.toString(16).padStart(2, '0')).join('')
const verbs = { Write: 'Writing', Edit: 'Editing', Read: 'Reading', Glob: 'Looking through files', Grep: 'Searching', Delete: 'Deleting', Run: 'Running a command' }

async function post(body) {
  const response = await fetch('/agent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw Error((await response.text()) || response.statusText)
  return response
}

// Chat with the local Claude Code or Codex CLI. The host owns files, builds and the
// preview. This module owns the conversation and the repair loop.
export function agentPanel(host) {
  const threads = new Map() // draft name → { id, title, messages, agent, started, nodes, live, version }
  const log = $('agentLog'), prompt = $('agentPrompt')
  // Start with the conversation unless a link asks for specific source.
  const query = new URLSearchParams(location.search)
  // Claude Code is the default. Codex takes over only when it is the one installed.
  const agents = host.capability, picker = $('agentName')
  if (!agents.claude.ready && agents.codex.ready) picker.value = 'codex'
  const selected = () => agents[picker.value]
  const short = () => (picker.value === 'claude' ? 'Claude' : 'Codex')
  let visible = selected().ready && !query.has('example') && !query.has('repo')
  let updating = false // An outside agent's files are being built.
  let working = false, stopped = false, shown, saveTimer
  let repairs = 0 // Automatic turns since the last message from the user.
  let crash // The newest build crashed while its turn was still running.
  const thread = () => threads.get(host.name())
  let opening = query.has('agent')

  // Stay at the newest message unless the user scrolled up, also when the
  // live controls below take some of the space.
  let follow = true
  const stick = () => {
    if (follow) log.scrollTop = log.scrollHeight
  }
  log.onscroll = () => (follow = log.scrollHeight - log.scrollTop - log.clientHeight < 60)
  new ResizeObserver(stick).observe(log)
  function scroll(change) {
    change()
    stick()
  }
  function add(kind, text) {
    const node = document.createElement('div')
    node.className = kind
    node.textContent = text
    scroll(() => log.append(node))
    return node
  }
  function toolText({ name, file, ok }) {
    return (verbs[name] || name) + (file ? ' ' + file : '') + (ok === undefined ? '…' : ok ? ' ✓' : ' · not allowed or failed')
  }
  function repairNote(text) {
    const crash = text.startsWith(crashReport)
    const node = document.createElement('details')
    const summary = document.createElement('summary'), errors = document.createElement('pre')
    summary.textContent = (crash ? 'The app crashed.' : 'Build failed.') + ' Asked the agent to fix it.'
    errors.textContent = text.replace(crashReport, '').replace(buildReport, '').trim()
    node.append(summary, errors)
    scroll(() => log.append(node))
  }
  function versionNote(id, version, text) {
    const node = add('note', text), button = document.createElement('button')
    button.textContent = 'Restore'
    button.title = 'Return all files to this version'
    button.onclick = () => restore(id, version)
    node.append(button)
  }
  async function restore(id, version) {
    const current = thread()
    if (working || current?.id !== id) return
    try {
      const response = await fetch('/agent/projects/' + id + '/' + version)
      if (!response.ok) throw Error(await response.text())
      const { files } = await response.json()
      // Hand edits made after the last turn stay reachable as a version.
      const saved = await (await post({ id, files: host.files(), commit: true })).json()
      current.version = saved.version
      if (saved.added) versionNote(id, saved.version, 'Your edits · Version ' + saved.version)
      const kept = new Set(files.map(fileLabel))
      host.apply({ write: files, remove: host.files().map(fileLabel).filter((label) => !kept.has(label)) })
      add('note', 'Restored version ' + version + '.')
      current.touched = false
      await save()
      await host.run()
    } catch (e) {
      add('error', e.message)
    }
  }

  function render(messages, id) {
    log.replaceChildren()
    for (const message of messages) {
      if (message.role === 'end') {
        if (message.version) versionNote(id, message.version, (message.stopped ? 'Stopped' : 'Version ' + message.version))
      } else if (message.role === 'tool') add('note', toolText({ ok: false, ...message }))
      else if (message.auto) repairNote(message.text)
      else if (message.text) add(message.role, message.text)
    }
    log.scrollTop = log.scrollHeight
  }
  function show() {
    const current = thread()
    $('editorMode').hidden = false
    $('sourceMode').setAttribute('aria-pressed', String(!visible))
    $('agentMode').setAttribute('aria-pressed', String(visible))
    $('editor').classList.toggle('agent', visible)
    log.hidden = $('agentComposer').hidden = $('agentNew').hidden = !visible
    $('agentProjects').hidden = !visible || $('agentProjects').options.length < 2
    $('agentStart').hidden = Boolean(current)
    if (shown !== current && current?.agent) picker.value = current.agent
    $('agentNew').disabled = $('agentProjects').disabled = working
    picker.disabled = working
    $('agentSend').hidden = working
    $('agentStop').hidden = !working || updating
    $('agentSend').disabled = prompt.disabled = !selected().ready
    $('agentNote').textContent = updating
      ? 'Updating the preview…'
      : selected().ready
      ? working ? short() + ' is working…'
        : current?.live ? 'Continues in a new ' + short() + ' session' : 'Files and messages go to ' + short()
      : selected().reason
    prompt.placeholder = current?.live && !selected().ready ? 'Continue in the agent where you started this app.' : current ? 'What should change?' : 'Describe the iOS app you want…'
    if (shown !== current) {
      if (shown) shown.nodes = [...log.childNodes]
      shown = current
      if (current?.nodes) log.replaceChildren(...current.nodes)
      else render(current?.messages ?? [], current?.id)
      log.scrollTop = log.scrollHeight
    }
    // A reload returns to the same conversation.
    const url = new URL(location.href)
    if (current?.started) url.searchParams.set('agent', current.id)
    else if (!opening) url.searchParams.delete('agent')
    if (url.href !== location.href) history.replaceState(null, '', url)
    $('agentProjects').value = current?.started ? current.id : ''
  }
  async function refresh() {
    try {
      const projects = await (await fetch('/agent/projects')).json()
      const label = new Option('Open a project…', '')
      label.disabled = true // Names the menu. It is not a project.
      $('agentProjects').replaceChildren(
        label,
        ...projects.map(({ id, title }) => new Option(title, id)),
      )
    } catch {}
    show()
  }

  async function open(id) {
    opening = false
    const existing = [...threads].find(([, value]) => value.id === id)
    if (existing) return host.select(existing[0])
    try {
      const response = await fetch('/agent/projects/' + encodeURIComponent(id))
      if (!response.ok) throw Error(await response.text())
      const saved = await response.json()
      const current = { id, messages: saved.messages, agent: saved.agent ?? (saved.live ? picker.value : 'claude'), started: true, live: saved.live, version: saved.version }
      const name = host.open(saved.files, saved)
      threads.set(name, current)
      visible = true
      show()
      if (current.live) subscribe(name, current)
      await host.run()
    } catch (e) {
      visible = true
      show()
      add('error', e.message)
    }
  }

  // An agent outside PocketSwift writes this project. Build its edits here and
  // report the result to it.
  function subscribe(name, current) {
    let queue = Promise.resolve()
    new EventSource('/agent/live/' + current.id).onmessage = ({ data }) => {
      const event = JSON.parse(data)
      if (event.type === 'files') queue = queue.then(() => receive(event)).catch((e) => add('error', e.message))
      // This page missed an update. Its own turn reports the version itself.
      else if (!(working && current.web) && event.version !== current.version) location.reload()
    }
    async function receive({ token, version, messages, ...changes }) {
      // The page may still be between two automatic fixes.
      while (working) await new Promise((done) => setTimeout(done, 100))
      if (thread() !== current) await host.select(name)
      clearTimeout(saveTimer)
      working = updating = true
      current.web = false
      host.lock()
      show()
      for (const { role, text } of messages) add(role, text)
      let result
      try {
        host.apply(changes)
        const added = version !== current.version
        current.version = version
        result = await host.build()
        if (added) versionNote(current.id, version, 'Version ' + version)
        if (result !== true) add('error', result.message)
      } catch (e) {
        result = e
      } finally {
        working = updating = false
        host.lock()
        show()
      }
      await tell(current, result, token)
      await save() // Hand edits made just before the update.
    }
  }
  const tell = ({ id }, result, token) =>
    post({ id, report: result === true ? { token, ok: true } : { token, message: result.message, crash: Boolean(result.crash), action: result.action } })

  // Keep hand edits on disk so a reload does not lose them.
  async function save() {
    clearTimeout(saveTimer)
    const current = thread()
    if (!current?.started || working) return
    try {
      await post({ id: current.id, files: host.files() })
    } catch {} // Unfinished edits can be invalid. The next change retries.
  }

  // One CLI turn. Builds run alongside it and only ever use the newest files.
  async function turn(body) {
    let latest, dirty = false, building, answer
    const tools = new Map()
    const build = () => {
      dirty = true
      building ??= (async () => {
        while (dirty) {
          dirty = false
          crash = undefined
          const start = performance.now()
          latest = await host.build()
          if (latest === true) add('note', 'Preview updated · ' + ((performance.now() - start) / 1000).toFixed(1) + ' s')
        }
        building = undefined
      })()
    }
    let end
    const receive = (event) => {
      if (event.type === 'text') {
        if (event.start || !answer) answer = add('agent', '')
        scroll(() => (answer.textContent += event.text))
      } else if (event.type === 'tool') {
        const tool = { ...tools.get(event.id), ...event }
        tool.node ??= add('note', '')
        tool.node.textContent = toolText(tool)
        tools.set(event.id, tool)
      } else if (event.type === 'tool-end') {
        const tool = tools.get(event.id)
        if (tool) tool.node.textContent = toolText({ ...tool, ok: event.ok })
      } else if (event.type === 'files') {
        host.apply(event)
        build()
      } else if (event.type === 'end') end = event
    }
    const reader = (await post(body)).body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        const lines = (buffer + value).split('\n')
        buffer = lines.pop()
        for (const line of lines) if (line) receive(JSON.parse(line))
      }
    } finally {
      reader.cancel().catch(() => {}) // Leaving early also stops the CLI.
    }
    await building
    if (!end) throw Error('The connection to PocketSwift ended. Send your message again to continue.')
    return { ...end, build: latest }
  }

  function begin(files = [{ name: 'App.swift', source: starter }]) {
    const saved = { id: newId(), title: 'New app' }
    threads.set(host.open(files, saved), { id: saved.id, messages: [] })
    show()
  }

  function send() {
    const text = prompt.value.trim()
    if (!text || working || !selected().ready) return
    repairs = 0
    prompt.value = ''
    return converse(text)
  }

  // Runs one message and the automatic fixes that follow from it. A crash
  // starts here without a message from the user.
  async function converse(text, failure) {
    const title = text.replace(/\s+/g, ' ').slice(0, 40)
    clearTimeout(saveTimer)
    let current
    try {
      if (!thread()) {
        begin($('agentStart').value === 'new' ? undefined : host.files())
      }
      current = thread()
      if (!current.started) host.rename(title)
      current.started = true
      current.agent = picker.value
      current.web = true // Later crashes belong to this conversation.
      working = true
      stopped = false
      crash = undefined
      current.touched = false
      host.lock()
      show()
      let body = { prompt: text, title }
      if (failure) {
        repairs++
        body = { prompt: text, auto: true }
        repairNote(text)
      } else add('user', text)
      while (true) {
        let { version, error, stopped: ended, build } = await turn({ ...body, id: current.id, agent: current.agent, files: host.files() })
        if (build === true && crash) build = crash
        if (version) current.version = version
        if (error) {
          add('error', error)
          break
        }
        if (version) versionNote(current.id, version, ended ? 'Stopped' : 'Version ' + version)
        if (stopped || ended || build === true) break
        if (build === undefined) {
          if (body.auto) add('error', short() + ' made no changes, so the problem is not fixed.')
          break
        }
        // A busy server or lost connection is not something the agent can fix.
        if (build instanceof TypeError || (build.status && build.status !== 400)) {
          add('error', 'The preview could not be built: ' + build.message)
          break
        }
        if (repairs++ >= REPAIRS) {
          add('error', 'Still failing after ' + REPAIRS + ' automatic fixes. Send a message to continue.\n' + build.message)
          break
        }
        body = { auto: true, prompt: report(build) }
        repairNote(body.prompt)
      }
    } catch (e) {
      add('error', e.message)
    } finally {
      working = false
      host.lock()
      await refresh()
    }
  }

  $('agentSend').onclick = send
  prompt.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      send()
    }
  }
  $('agentStop').onclick = () => {
    stopped = true
    $('agentNote').textContent = 'Stopping…'
    post({ id: thread().id, stop: true }).catch((e) => add('error', e.message))
  }
  for (const [id, value] of [['sourceMode', false], ['agentMode', true]])
    $(id).onclick = () => {
      visible = value
      show()
      if (visible) prompt.focus()
    }
  picker.onchange = show
  $('agentNew').onclick = () => {
    begin()
    prompt.focus()
  }
  $('agentProjects').onchange = () => {
    if ($('agentProjects').value) open($('agentProjects').value)
  }
  refresh()

  return {
    get working() { return working },
    show,
    open,
    source() {
      visible = false
      show()
    },
    // Fix a crash right away unless the user is editing the code by hand or
    // earlier automatic fixes did not help. Then leave the decision to them.
    crashed(error) {
      const current = thread()
      const outside = current?.live && !current.web
      if (outside) tell(current, error).catch((e) => add('error', e.message))
      if (outside && !selected().ready) add('note', 'The app crashed. Ask your coding agent to fix it.')
      if (!current?.started || !selected().ready) return
      if (working && !outside) {
        crash = error
        return
      }
      if (!outside && !current.touched && repairs < REPAIRS) {
        converse(report(error), true)
        return
      }
      const node = add('note', outside ? 'The app crashed. Ask your coding agent, or fix it here.' : 'The app crashed.'), button = document.createElement('button')
      const agent = picker.value
      button.textContent = 'Fix with ' + short()
      button.onclick = () => {
        if (working || thread() !== current) return
        button.remove()
        picker.value = agent
        repairs = 0
        converse(report(error), true)
      }
      node.append(button)
    },
    edited() {
      if (working || !thread()) return
      thread().touched = true
      clearTimeout(saveTimer)
      saveTimer = setTimeout(save, 800)
    },
  }
}
