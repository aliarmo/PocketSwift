import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { modelFile } from '../web/media.js'
import { fileLabel, validate } from '../web/project.js'

// <home>/<id>/App holds the plain files the agent can edit. The conversation,
// the complete project and its versions stay outside that directory. A project
// written by an agent outside PocketSwift keeps its files in state.dir instead.
const home = () => process.env.POCKET_AGENT_HOME || join(homedir(), 'PocketSwift')
const editable = /^(?!\.)[^/]+\.(?:swift|metal|json|csv|txt|md|markdown|plist|xcstrings|usdz)$/
const encoding = (name) => (modelFile(name) ? 'base64' : 'utf8')
const plain = (file) => !file.module && !file.namespace && editable.test(file.name)
export const validId = (id) => typeof id === 'string' && /^\d{8}-[\da-f]{8}$/.test(id)

const readJSON = (path) => readFile(path, 'utf8').then(JSON.parse)
async function writeJSON(path, value) {
  await writeFile(path + '.tmp', JSON.stringify(value))
  await rename(path + '.tmp', path)
}

export async function listProjects() {
  const ids = (await readdir(home()).catch(() => [])).filter(validId)
  const projects = await Promise.all(ids.map(async (id) => {
    const state = await readJSON(join(home(), id, 'state.json')).catch(() => null)
    return state && { id, title: state.title, updated: state.updated }
  }))
  return projects.filter(Boolean).sort((a, b) => b.updated - a.updated)
}

export async function findProject(dir) {
  for (const { id } of await listProjects())
    if ((await readJSON(join(home(), id, 'state.json'))).dir === dir) return id
}

export async function openProject(id, external) {
  if (!validId(id)) throw Error('Unknown project.')
  const root = join(home(), id)
  let state = await readJSON(join(root, 'state.json')).catch((error) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  const exists = Boolean(state)
  state ??= { title: 'New app', updated: Date.now(), messages: [], versions: 0, ...(external ? { dir: external } : {}) }
  const dir = state.dir ?? join(root, 'App')
  let files = exists ? await readJSON(join(root, 'project.json')) : []
  const version = (n) => readJSON(join(root, 'versions', n + '.json'))

  return {
    root, dir, state, exists, version,
    get files() { return files },
    // The editor is the source of truth between turns. Returns the names that
    // differ from what the agent last saw.
    async save(next) {
      validate(next)
      await this.prepare()
      const previous = files
      const known = new Map(previous.map((file) => [fileLabel(file), file.source]))
      const wanted = new Map(next.filter(plain).map((file) => [file.name, file.source]))
      for (const file of previous)
        if (plain(file) && !wanted.has(file.name)) await rm(join(dir, file.name), { force: true })
      for (const [name, source] of wanted) {
        // An outside agent may have edited this file since the page last saw it.
        if (state.dir && known.get(name) === source) continue
        const path = join(dir, name)
        if (await readFile(path, encoding(name)).catch(() => null) !== source) await writeFile(path, source, encoding(name))
      }
      files = next
      await this.store()
      return this.edited()
    },
    async prepare() {
      await mkdir(join(root, 'versions'), { recursive: true })
      await mkdir(dir, { recursive: true })
    },
    // Names that differ from the last version, or from an earlier one.
    async edited(since = state.versions) {
      if (!since) return []
      const seen = new Map((await version(since)).map((file) => [fileLabel(file), file.source]))
      const names = files.filter((file) => seen.get(fileLabel(file)) !== file.source).map(fileLabel)
      const current = new Set(files.map(fileLabel))
      return [...names, ...[...seen.keys()].filter((name) => !current.has(name))]
    },
    // Merge the agent's edits into the project and report what the editor needs.
    async collect({ intermediate = false } = {}) {
      const entries = await readdir(dir, { withFileTypes: true })
      const sources = new Map()
      for (const entry of entries) {
        if (!entry.isFile() || !editable.test(entry.name)) continue
        const source = await readFile(join(dir, entry.name), encoding(entry.name))
        if (source.trim()) sources.set(entry.name, source)
      }
      const write = [], remove = [], next = []
      let settings
      for (const file of files) {
        if (!plain(file)) next.push(file)
        else if (!sources.has(file.name)) {
          remove.push(fileLabel(file))
          if (file.name.endsWith('.swift')) {
            const { name, source, ...rest } = file
            settings = { ...settings, ...rest }
          }
        } else {
          const source = sources.get(file.name)
          const changed = source !== file.source
          next.push(changed ? { ...file, source } : file)
          if (changed) write.push(next.at(-1))
          sources.delete(file.name)
        }
      }
      for (const [name, source] of sources) {
        try {
          validate([{ name, source }])
        } catch {
          continue // An unusable name would block every later save.
        }
        next.push({ name, source })
        write.push(next.at(-1))
      }
      // A CLI may delete the only file in one step and add its replacement
      // in the next. Keep the editor and its build settings until then.
      if (!next.length) {
        if (intermediate) return { write: [], remove: [] }
        throw Error('The app directory has no project files to preview.')
      }
      // Build settings stay with the app when the file carrying them is gone.
      const heir = settings && next.find((file) => plain(file) && file.name.endsWith('.swift'))
      if (heir) {
        Object.assign(heir, settings)
        if (!write.includes(heir)) write.push(heir)
      }
      files = next
      return { write, remove }
    },
    // ponytail: versions are full copies, share unchanged images if disk use matters
    async commit() {
      const last = state.versions ? JSON.stringify(await version(state.versions)) : ''
      if (JSON.stringify(files) !== last) await writeJSON(join(root, 'versions', ++state.versions + '.json'), files)
      await this.store()
    },
    async store() {
      state.updated = Date.now()
      await writeJSON(join(root, 'project.json'), files)
      await writeJSON(join(root, 'state.json'), state)
    },
  }
}
