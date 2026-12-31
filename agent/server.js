import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { claude } from './claude.js'
import { codex } from './codex.js'
import { agentGuide } from './guide.js'
import { listProjects, openProject, validId } from './projects.js'

const agents = { claude, codex }
const loopback = (name) => ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(name)
const json = (res, value) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))

// Rebuild enough context when the CLI no longer has the original session.
function history(messages) {
  const text = messages
    .filter((m) => m.text && !m.auto && m.role !== 'error')
    .map((m) => (m.role === 'user' ? 'User: ' : 'You: ') + m.text)
    .join('\n').slice(-12000)
  return text && 'The earlier conversation is no longer available. This is the end of its transcript:\n' + text +
    '\n\nRead the current files before you continue.\n\n'
}

export function localAgent({ host, origin }) {
  const enabled = loopback(host) && loopback(new URL(origin).hostname)
  const allowed = (req) => enabled && /^(?:::ffff:)?127\.0\.0\.1$|^::1$/.test(req.socket.remoteAddress)
  const running = new Map()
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
      const edited = await project.save(files)
      if (edited.length) await project.commit() // Hand edits stay restorable.
      const guide = join(project.root, 'guide.md')
      await writeFile(guide, await agentGuide(agents[agent].shell))
      const before = history(state.messages)
      state.messages.push({ role: 'user', text: prompt, ...(auto ? { auto: true } : {}) })
      await project.store()

      const assets = files.filter((file) => /\.(?:png|jpe?g|pdf|symbolset|colorset)$/i.test(file.name)).map((file) => file.name)
      const notes =
        (edited.length ? 'The user edited or restored these files since your last turn. Read them again before editing: ' + edited.join(', ') + '\n\n' : '') +
        (assets.length && !state.session ? 'Images and colors in the asset catalog: ' + assets.join(', ') + '\n\n' : '')

      // Completed tools belong together. Send their files once the step ends,
      // so a feature split across files does not trigger half-finished builds.
      const tools = new Map()
      let pending = false, flushing = Promise.resolve()
      const flush = () => {
        if (!pending) return
        pending = false
        flushing = flushing.then(async () => {
          const changes = await project.collect()
          if (changes.write.length || changes.remove.length) send({ type: 'files', ...changes })
        })
        flushing.catch(() => {}) // Reported when the turn waits for it below.
      }
      const onEvent = (event) => {
        if (event.type === 'session') state.session = event.id
        else if (event.type === 'step') flush()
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
      flush()
      await flushing
      const stopped = controller.signal.aborted
      const error = stopped ? undefined : result.error
      if (error) state.messages.push({ role: 'error', text: error })
      await project.commit()
      state.messages.push({ role: 'end', version: state.versions, ...(stopped ? { stopped } : {}) })
      await project.store()
      send({ type: 'end', version: state.versions, stopped, error })
    } catch (error) {
      controller.abort()
      send({ type: 'end', error: error.message })
    } finally {
      running.delete(id)
      res.end()
    }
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
      if (!id) return json(res, await listProjects())
      const project = await openProject(id)
      if (!project.exists) return res.writeHead(404).end('Unknown project.')
      if (version) {
        if (!/^[1-9]\d{0,6}$/.test(version) || version > project.state.versions) return res.writeHead(404).end('Unknown version.')
        return json(res, { files: await project.version(version) })
      }
      const { title, messages, agent } = project.state
      return json(res, { id, title, messages, agent, files: project.files })
    },
    async post(req, res, body) {
      if (!allowed(req)) return res.writeHead(403).end()
      const { id, stop, prompt, files, agent = 'claude' } = body
      if (!validId(id)) throw Error('Expected a project ID.')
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
