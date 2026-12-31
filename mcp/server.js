#!/usr/bin/env node
// MCP server over stdio. Lets a coding agent use PocketSwift as its live preview.
// Uses only Node.js itself: it must answer before the dependencies are installed.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const secret = randomBytes(18).toString('hex')
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
// Some clients give up on a tool after 60 seconds. Answer earlier.
const PATIENCE = 40000

// The preview belongs to this session: always loopback, on the first free port.
const env = { ...process.env, POCKET_LIVE: secret }
for (const name of ['HOST', 'PORT', 'ORIGIN', 'POCKET_KEY']) delete env[name]

let starting, server, progress = 'npm ci'
function run(command, args) {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    const read = (data) => {
      process.stderr.write(data) // stdout carries the protocol.
      output = (output + data).slice(-4000)
      progress = output.split(/[\r\n]+/).filter((line) => /[a-z]{3}/i.test(line)).at(-1)?.trim() ?? progress
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.on('error', fail)
    child.on('close', (code) => (code ? fail(Error(command + ' ' + args.join(' ') + ' failed:\n' + output)) : done()))
  })
}

async function launch() {
  // npm writes this file last, so an interrupted installation starts over.
  if (!existsSync(root + 'node_modules/.package-lock.json')) await run('npm', ['ci', '--include=dev'])
  await run('npm', ['run', 'build'])
  return new Promise((done, fail) => {
    server = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: ['pipe', 'pipe', 'inherit'] })
    let output = ''
    server.stdout.on('data', (data) => {
      output += data
      const origin = /^PocketSwift\s+(http:\/\/[^\s/]+)/m.exec(output)?.[1]
      if (origin) done(origin)
    })
    server.on('error', fail)
    server.on('exit', () => {
      server = starting = undefined
      fail(Error('PocketSwift stopped during startup.'))
    })
  })
}

// Resolves to undefined while the first installation is still running.
function start() {
  starting ??= launch().catch((error) => {
    starting = undefined
    throw error
  })
  let timer
  const late = new Promise((done) => (timer = setTimeout(done, PATIENCE)))
  return Promise.race([starting, late]).finally(() => clearTimeout(timer))
}

async function request(origin, path, body) {
  const response = await fetch(origin + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin, 'x-pocket-live': secret },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw Error(await response.text() || 'HTTP ' + response.status)
  return response
}

function openBrowser(url) {
  if (process.env.POCKET_BROWSER === 'none') return
  const attempts = process.platform === 'darwin' ? [['open', '-a', 'Google Chrome', url], ['open', url]] : [['xdg-open', url]]
  const next = () => {
    const [command, ...args] = attempts.shift() ?? []
    if (command) spawn(command, args, { stdio: 'ignore' }).on('error', next).on('exit', (code) => code && next())
  }
  next()
}

const waiting = () =>
  'PocketSwift is still being installed. The first start downloads about 200 MB and can take several minutes. Latest output: ' +
  progress + '\nCall this tool again to keep waiting.'
const attach = async (origin, directory, title) =>
  (await request(origin, '/agent', { attach: { directory, title } })).json()
const address = (origin, id) => origin + '/?agent=' + id

async function openPreview({ directory, title }) {
  const origin = await start()
  if (!origin) return waiting()
  const { id, connected, guide, guideFile } = await attach(origin, directory, title)
  const url = address(origin, id)
  if (!connected) openBrowser(url)
  return `The preview is at ${url} and opens in the user's browser.\nProject directory: ${directory}\nSome clients shorten long results. If the guide below is cut off, read it in full before writing Swift: ${guideFile}\n\n${guide}`
}

async function updatePreview({ directory, request: asked, summary }) {
  const origin = await start()
  if (!origin) return waiting()
  const { id } = await attach(origin, directory)
  const result = await (await request(origin, '/agent', { id, update: true, request: asked, summary })).json()
  const notes =
    (result.chat ? 'The user continued with another agent in the browser since your last update:\n' + result.chat + '\n\n' : '') +
    (result.edited.length
      ? 'These files were edited or restored in the browser. Read them again before editing: ' + result.edited.join(', ') + '\n\n' : '')
  if (result.files) {
    await (await request(origin, '/compile', { files: result.files, compare: false, fastPreview: true })).arrayBuffer()
    return notes + 'The app compiles, but no browser shows it, so it did not run. Ask the user to open ' + address(origin, id)
  }
  if (result.pending) return notes + 'The preview is still building. Call update_preview again for the result.'
  if (result.ok) return notes + 'The preview is updated and running.'
  if (!result.crash) throw Error(notes + 'The app does not build or start. The previous build stays on screen.\n\n' + result.message)
  throw Error(notes + 'The app built, then crashed while running.\n\n' + result.message +
    '\nLast user action before the crash: ' + (result.action || 'none, it happened during launch or from a timer or task') +
    '\nA message without a "Fatal error" line usually means integer overflow, an index out of range, or an invalid conversion or range.')
}

function closePreview() {
  server?.kill()
  return 'The preview is closed. The Swift files stay in the project directory.'
}

// Clients assume the worst without these and ask before every call. The tools
// only control a local preview, never delete the user's files, and can be repeated.
const annotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const directory = {
  type: 'string',
  description: 'Absolute path of a folder used only for this app, inside the current workspace. Its top-level Swift files are the app.',
}
const tools = {
  open_preview: {
    run: openPreview,
    description: 'Start PocketSwift and open a live, tappable iPhone preview of a SwiftUI app in the browser. Creates the folder and a starter App.swift when needed. Returns the supported SwiftUI APIs, so call it before writing Swift. The first call installs PocketSwift.',
    inputSchema: {
      type: 'object',
      properties: { directory, title: { type: 'string', description: 'Short name of the app.' } },
      required: ['directory'],
    },
  },
  update_preview: {
    run: updatePreview,
    description: 'Build the current Swift files and show the result in the open preview. Call it after each set of edits, and when the user reports a crash. Returns compiler errors, the latest crash, and what the user changed in the browser.',
    inputSchema: {
      type: 'object',
      properties: {
        directory,
        request: { type: 'string', description: "What the user asked for since the last call, in the user's own words. Leave out anything unrelated to the app, and passwords or keys." },
        summary: { type: 'string', description: "One to three sentences in the user's language about what you changed, with decisions a later agent needs. The browser shows both texts and gives them to the agent there." },
      },
      required: ['directory'],
    },
  },
  close_preview: {
    run: closePreview,
    description: 'Stop the PocketSwift server of this session.',
    inputSchema: { type: 'object', properties: {} },
  },
}

async function call({ name, arguments: input = {} }) {
  try {
    if (tools[name].inputSchema.required && !(typeof input.directory === 'string' && isAbsolute(input.directory)))
      throw Error('directory must be an absolute path.')
    return { content: [{ type: 'text', text: await tools[name].run(input) }] }
  } catch (error) {
    return { content: [{ type: 'text', text: error.message }], isError: true }
  }
}

async function answer({ method, params }) {
  if (method === 'initialize')
    return {
      protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'pocketswift', version: '0.1.0' },
      instructions: 'Live iPhone preview for SwiftUI apps, without Xcode. Call open_preview first, edit the Swift files, then call update_preview after every change and fix what it reports.',
    }
  if (method === 'ping') return {}
  if (method === 'tools/list')
    return { tools: Object.entries(tools).map(([name, { description, inputSchema }]) => ({ name, description, inputSchema, annotations })) }
  if (method === 'tools/call' && Object.hasOwn(tools, params?.name)) return call(params)
  throw Error(method === 'tools/call' ? 'Unknown tool' : 'Unknown method')
}

const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
createInterface({ input: process.stdin })
  .on('line', async (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return send({ id: null, error: { code: -32700, message: 'Parse error' } })
    }
    if (message?.id === undefined || !message.method) return // Notifications need no answer.
    try {
      send({ id: message.id, result: await answer(message) })
    } catch (error) {
      send({ id: message.id, error: { code: message.method === 'tools/call' ? -32602 : -32601, message: error.message } })
    }
  })
  .on('close', () => process.exit())
process.on('exit', () => server?.kill())
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit())
