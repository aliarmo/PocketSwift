import { randomBytes } from 'node:crypto'
import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { claude } from './claude.js'
import { codex } from './codex.js'
import { agentGuide, outsideGuide } from './guide.js'
import { findProject, listProjects, openProject, validId } from './projects.js'
import { newId, starter } from '../web/agent.js'

const agents = { claude, codex }
const loopback = (name) => ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(name)
const json = (res, value) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))

const transcript = (messages, name) => messages
  .filter((m) => m.text && !m.auto && m.role !== 'error')
  .map((m) => (m.role === 'user' ? 'User: ' : name + ': ') + m.text)
  .join('\n').slice(-12000)

// Rebuild enough context when the CLI no longer has the original session.
function history({ messages, dir }) {
  const text = transcript(messages, dir ? 'Agent' : 'You')
  if (dir)
    return 'The user also works on this app with another coding agent. ' +
      (text && 'This is what was asked and changed so far:\n' + text + '\n\n') +
      'Read the current files before you continue.\n\n'
  return text && 'The earlier conversation is no longer available. This is the end of its transcript:\n' + text +
    '\n\nRead the current files before you continue.\n\n'
}

// Files the user or the built-in agent changed since the outside agent last looked.
async function unseen(project) {
  const { version, files = [] } = project.state.synced ?? {}
  return [...new Set([...files, ...await project.edited(version)])]
}

export function localAgent({ host, origin }) {
  const enabled = loopback(host) && loopback(new URL(origin).hostname)
  const allowed = (req) => enabled && /^(?:::ffff:)?127\.0\.0\.1$|^::1$/.test(req.socket.remoteAddress)
  const running = new Map()
  const live = new Map() // Projects written by an outside agent: id → { pages, crash, token, finish }
  let checks

  async function turn(res, { id, prompt, auto, title, files, agent = 'claude' }) {
    const controller = new AbortController()
    running.set(id, controller)
    res.once('close', () => controller.abort())
    const send = (event) => {
      if (!res.destroyed) res.write(JSON.stringify(event) + '\n')
    }
    try {
      const project = await openProject(id)
      const { state } = project
      if (!project.exists) state.title = String(title || prompt).trim().slice(0, 60)
      // Another agent cannot resume this session. It gets the transcript instead.
      if ((state.agent ?? 'claude') !== agent) state.session = undefined
      state.agent = agent
      const session = live.get(id)
      if (state.dir) state.synced ??= { messages: state.messages.length, version: state.versions }
      if (session) session.crash = undefined // This turn deals with it.
      const edited = await project.save(files)
      if (edited.length) await project.commit() // Hand edits stay restorable.
      const guide = join(project.root, 'guide.md')
      await writeFile(guide, await agentGuide(agents[agent].shell))
      const before = history(state)
      state.messages.push({ role: 'user', text: prompt, ...(auto ? { auto: true } : {}) })
      await project.store()

      const assets = files.filter((file) => /\.(?:png|jpe?g|pdf|symbolset|colorset)$/i.test(file.name)).map((file) => file.name)
      const notes =
        (edited.length ? 'The user edited or restored these files since your last turn. Read them again before editing: ' + edited.join(', ') + '\n\n' : '') +
        (assets.length && !state.session ? 'Images and colors in the asset catalog: ' + assets.join(', ') + '\n\n' : '')

      // Completed tools belong together. Send their files once the step ends,
      // so a feature split across files does not trigger half-finished builds.
      const tools = new Map(), removed = new Set()
      let pending = false, flushing = Promise.resolve()
      const flush = (intermediate) => {
        if (!pending) return
        pending = false
        flushing = flushing.then(async () => {
          const changes = await project.collect({ intermediate })
          for (const name of changes.remove) removed.add(name)
          if (changes.write.length || changes.remove.length) send({ type: 'files', ...changes })
        })
        flushing.catch(() => {}) // Reported when the turn waits for it below.
      }
      const onEvent = (event) => {
        if (event.type === 'session') state.session = event.id
        else if (event.type === 'step') flush(true)
        else if (event.type === 'text') {
          const last = state.messages.at(-1)
          if (event.start || last.role !== 'agent') state.messages.push({ role: 'agent', text: event.text })
          else last.text += event.text
          send(event)
        } else if (event.type === 'tool') {
          const known = tools.get(event.id)
          if (known) Object.assign(known, event)
          else {
            tools.set(event.id, { ...event, role: 'tool', type: undefined })
            state.messages.push(tools.get(event.id))
          }
          send(event)
        } else if (event.type === 'tool-end') {
          const tool = tools.get(event.id)
          if (tool) tool.ok = event.ok
          if (event.ok && /^(?:Write|Edit|Delete|Run)$/.test(tool?.name)) pending = true
          send(event)
        }
      }
      const attempt = (session, text) =>
        agents[agent].run({ cwd: project.dir, guide, session, prompt: text, onEvent, signal: controller.signal })
      let result = state.session
        ? await attempt(state.session, notes + prompt)
        : await attempt(null, before + notes + prompt)
      if (result.missing && state.session && !controller.signal.aborted) {
        state.session = undefined
        result = await attempt(null, before + notes + prompt)
      }
      if (result.session && !result.missing) state.session = result.session
      pending = true // Also pick up work from an interrupted step.
      flush(false)
      await flushing
      // The guide deletes a file by emptying it. Leave no empty files in the user's folder.
      if (state.dir)
        for (const name of removed)
          if ((await readFile(join(project.dir, name), 'utf8').catch(() => null))?.trim() === '') await rm(join(project.dir, name))
      const stopped = controller.signal.aborted
      const error = stopped ? undefined : result.error
      if (error) state.messages.push({ role: 'error', text: error })
      await project.commit()
      state.messages.push({ role: 'end', version: state.versions, ...(stopped ? { stopped } : {}) })
      await project.store()
      send({ type: 'end', version: state.versions, stopped, error })
      // Other pages showing this project reload.
      const event = JSON.stringify({ type: 'hello', version: state.versions })
      for (const page of session?.pages ?? []) page.write('data: ' + event + '\n\n')
    } catch (error) {
      controller.abort()
      send({ type: 'end', error: error.message })
    } finally {
      running.delete(id)
      res.end()
    }
  }

  // An outside agent edits the files. Pages showing the project build them and
  // report back. Only mcp/server.js knows the secret for these two requests.
  async function attach(res, { directory, title }) {
    if (typeof directory !== 'string' || !isAbsolute(directory)) throw Error('Expected an absolute directory.')
    const dir = resolve(directory)
    const id = await findProject(dir) ?? newId()
    const project = await openProject(id, dir), { state } = project
    if (!live.has(id)) live.set(id, { pages: new Set() })
    if (!live.get(id).pages.size && !running.has(id)) {
      if (!project.exists) state.title = String(title || basename(dir)).trim().slice(0, 60)
      await project.prepare()
      const names = (await readdir(dir)).filter((name) => !name.startsWith('.')), empty = !names.some((name) => name.endsWith('.swift'))
      // Probably a repository root. Its other files do not belong in an app.
      if (!project.exists && empty && names.length) throw Error('This folder has other files but no Swift. Choose a new folder for the app.')
      if (empty) await writeFile(join(dir, 'App.swift'), starter)
      const files = await unseen(project)
      await project.collect()
      await project.commit()
      state.synced = { messages: state.synced?.messages ?? state.messages.length, version: state.versions, files }
      await project.store()
    }
    const guide = await outsideGuide(), guideFile = join(project.root, 'outside-guide.md')
    await writeFile(guideFile, guide)
    return json(res, { id, connected: live.get(id).pages.size > 0, guide, guideFile })
  }

  async function update(res, { id, request, summary }) {
    const session = live.get(id)
    if (!session) return res.writeHead(404).end('Unknown project.')
    if (running.has(id))
      return res.writeHead(429).end(running.get(id) instanceof AbortController
        ? 'The user is changing this app with the agent in the browser. Do not edit its files now. Wait, then call update_preview again.'
        : 'The preview is still updating.')
    running.set(id, { abort() {} })
    let timer
    try {
      const project = await openProject(id), { state } = project
      const edited = await unseen(project)
      const chat = transcript(state.messages.slice(state.synced?.messages ?? 0), 'Agent')
      if ((await project.edited()).length) await project.commit() // Hand edits stay restorable.
      const { write, remove } = await project.collect()
      const before = state.versions
      await project.commit()
      // The conversation happens elsewhere. Keep what the agent says about it.
      // Repairs often repeat the same request.
      const messages = [['user', request], ['agent', summary]]
        .filter(([role, text]) => typeof text === 'string' && text.trim() && text !== state.messages.findLast((m) => m.role === role)?.text)
        .map(([role, text]) => ({ role, text: text.slice(0, 4000) }))
      state.messages.push(...messages)
      if (state.versions > before) state.messages.push({ role: 'end', version: state.versions })
      // The next turn in the page starts a new session that knows about this.
      if (messages.length || state.versions > before) state.session = undefined
      state.synced = { messages: state.messages.length, version: state.versions }
      await project.store()
      const { crash } = session
      session.crash = undefined
      if (crash && !write.length && !remove.length) return json(res, { edited, chat, ...crash })
      if (!session.pages.size) return json(res, { edited, chat, files: project.files })
      const token = session.token = randomBytes(8).toString('hex')
      const finished = new Promise((done) => (session.finish = done))
      const event = JSON.stringify({ type: 'files', token, version: state.versions, messages, write, remove })
      for (const page of session.pages) page.write('data: ' + event + '\n\n')
      const late = new Promise((done) => (timer = setTimeout(done, 45000, { pending: true })))
      const result = await Promise.race([finished, late])
      return json(res, { edited, chat, ...result, ...session.crash })
    } finally {
      clearTimeout(timer)
      session.token = undefined
      running.delete(id)
    }
  }

  function report(res, id, { token, ok, message, crash, action }) {
    const session = live.get(id)
    const result = ok === true ? { ok } : { ok: false, message: String(message).slice(0, 8000), crash: crash === true, action: action && String(action).slice(0, 500) }
    if (session && token && token === session.token) session.finish(result)
    else if (session && !token) session.crash = result
    return res.writeHead(204).end()
  }

  return {
    async capability() {
      if (!enabled) return
      checks ??= Promise.all(Object.entries(agents).map(async ([id, { name, check }]) => [id, { name, ...(await check()) }]))
      return Object.fromEntries(await checks)
    },
    async get(req, res, pathname) {
      if (!allowed(req)) return res.writeHead(403).end()
      const [id, version] = pathname.split('/').slice(3)
      if (pathname.startsWith('/agent/live/')) {
        const session = live.get(id)
        if (!session) return res.writeHead(404).end('Unknown project.')
        const { state } = await openProject(id)
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write('data: ' + JSON.stringify({ type: 'hello', version: state.versions }) + '\n\n')
        session.pages.add(res)
        res.once('close', () => session.pages.delete(res))
        return
      }
      if (!id) return json(res, await listProjects())
      const project = await openProject(id)
      if (!project.exists) return res.writeHead(404).end('Unknown project.')
      if (version) {
        if (!/^[1-9]\d{0,6}$/.test(version) || version > project.state.versions) return res.writeHead(404).end('Unknown version.')
        return json(res, { files: await project.version(version) })
      }
      const { title, messages, agent, versions } = project.state
      return json(res, { id, title, messages, agent, version: versions, live: Boolean(project.state.dir), files: project.files })
    },
    async post(req, res, body) {
      if (!allowed(req)) return res.writeHead(403).end()
      const { id, stop, prompt, files, agent = 'claude' } = body
      if (body.attach || body.update) {
        if (!process.env.POCKET_LIVE || req.headers['x-pocket-live'] !== process.env.POCKET_LIVE) return res.writeHead(403).end()
        return body.attach ? await attach(res, body.attach) : await update(res, body)
      }
      if (!validId(id)) throw Error('Expected a project ID.')
      if (body.report) return report(res, id, body.report)
      if (stop) {
        running.get(id)?.abort()
        return res.writeHead(204).end()
      }
      if (running.has(id)) return res.writeHead(429).end('The agent is still working on this project.')
      if (prompt === undefined) {
        const project = await openProject(id)
        if (!project.exists) throw Error('Unknown project.')
        await project.save(files)
        const before = project.state.versions
        if (body.commit) await project.commit()
        return json(res, { version: project.state.versions, added: project.state.versions > before })
      }
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 40000) throw Error('Expected a message up to 40000 characters.')
      if (!Object.hasOwn(agents, agent)) throw Error('Unknown agent.')
      const { ready, reason } = (await this.capability())[agent]
      if (!ready) throw Error(reason)
      if (running.has(id)) return res.writeHead(429).end('The agent is still working on this project.')
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
      return turn(res, body)
    },
  }
}
