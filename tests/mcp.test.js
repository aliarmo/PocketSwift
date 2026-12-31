import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const app = (body) => `import SwiftUI
@main struct Demo: App { var body: some Scene { WindowGroup { Home() } } }
struct Home: View {
  @AppStorage("taps") private var taps = 0
  var body: some View { VStack { Text("Taps \\(taps)"); Button("Tap") { taps += 1 }; ${body} } }
}
`

function connect(t, home) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../mcp/server.js', import.meta.url))], {
    cwd: home, // Clients start it in the user's workspace.
    env: { ...process.env, POCKET_AGENT_HOME: join(home, 'store'), POCKET_BROWSER: 'none', POCKET_NATIVE: '0',
      POCKET_CLAUDE: '/nonexistent/claude', POCKET_CODEX: '/nonexistent/codex' },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  t.after(() => child.kill())
  const pending = new Map()
  let last = 0
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line) // Anything else on stdout breaks clients.
    pending.get(message.id)(message)
  })
  const rpc = (method, params) => new Promise((done) => {
    pending.set(++last, done)
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: last, method, params }) + '\n')
  })
  const call = async (name, input) => {
    const { result } = await rpc('tools/call', { name, arguments: input })
    return { text: result.content[0].text, failed: Boolean(result.isError) }
  }
  return { child, rpc, call }
}

test('an outside agent edits, repairs and continues a live app over MCP', { timeout: 180000 }, async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'pocket-mcp-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const directory = join(home, 'Habit Tracker'), file = join(directory, 'App.swift')
  const { child, rpc, call } = connect(t, home)

  const hello = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  assert.equal(hello.result.protocolVersion, '2025-06-18')
  assert.deepEqual((await rpc('tools/list')).result.tools.map((tool) => tool.name), ['open_preview', 'update_preview', 'close_preview'])
  assert.equal((await rpc('nope')).error.code, -32601)
  assert.equal((await call('open_preview', { directory: 'relative' })).failed, true)

  const opened = await call('open_preview', { directory, title: 'Habits' })
  assert.equal(opened.failed, false, opened.text)
  assert.match(opened.text, /# Supported modifiers[^]*navigationTitle/)
  assert.ok(!opened.text.includes('You have no shell'))
  assert.ok(opened.text.endsWith(await readFile(/before writing Swift: (.+)/.exec(opened.text)[1], 'utf8')))
  assert.match(await readFile(file, 'utf8'), /@main/)
  const url = /http:\S+/.exec(opened.text)[0], { origin } = new URL(url)
  const id = new URL(url).searchParams.get('agent')
  assert.match((await call('update_preview', { directory })).text, /compiles, but no browser shows it/)

  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1380, height: 960 } })
  page.setDefaultTimeout(30000)
  const ui = page.locator('#screen')
  const see = (text) => ui.getByText(text, { exact: true }).waitFor()
  const click = (name) => ui.getByRole('button', { name, exact: true }).click()
  await page.goto(url)
  await see('New app')
  await page.getByText('Connected to your coding agent', { exact: true }).waitFor()
  assert.ok(await page.locator('#agentPrompt').isDisabled())

  await writeFile(file, app('Badge()'))
  await writeFile(join(directory, 'Badge.swift'), 'import SwiftUI\nstruct Badge: View { var body: some View { Text("First") } }\n')
  let result = await call('update_preview', { directory })
  assert.equal(result.text, 'The preview is updated and running.')
  await see('First')
  await click('Tap')
  await see('Taps 1')

  // The page is usually behind the terminal, where animation frames stop.
  await page.evaluate(() => {
    window.savedFrame = window.requestAnimationFrame
    window.requestAnimationFrame = () => 0
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
  })
  await writeFile(join(directory, 'Badge.swift'), 'import SwiftUI\nstruct Badge: View { var body: some View { Text("Behind") } }\n')
  result = await call('update_preview', { directory })
  assert.equal(result.text, 'The preview is updated and running.')
  await page.evaluate(() => {
    window.requestAnimationFrame = window.savedFrame
    delete document.visibilityState
    delete document.hidden
  })
  await see('Behind')

  // A failed build returns its errors and keeps the previous app usable.
  await writeFile(file, app('Text("Broken").phaseAnimator([1, 2]) { view, _ in view }'))
  result = await call('update_preview', { directory })
  assert.ok(result.failed)
  assert.match(result.text, /App\.swift:\d+:\d+: error: .*phaseAnimator/)
  await see('Behind')

  // A crash waits for the next call, also without new edits. It is reported once.
  await writeFile(file, app('Button("Explode") { let items = [1]; taps = items[taps + 5] }; Text("Ready")'))
  assert.equal((await call('update_preview', { directory })).failed, false)
  await see('Taps 1') // @AppStorage survives.
  const told = page.waitForResponse((response) => response.url().endsWith('/agent') && response.request().postData().includes('"report"'))
  await click('Explode')
  await told
  result = await call('update_preview', { directory })
  assert.ok(result.failed)
  assert.match(result.text, /Index out of range[^]*activated "Explode"/)

  // Hand edits in the page do not undo files the agent has changed meanwhile.
  await writeFile(file, app('Badge(); Text("Agent edit")'))
  await page.getByRole('button', { name: 'Source', exact: true }).click()
  await page.selectOption('#files', { label: 'Badge.swift' })
  const saved = page.waitForResponse((response) => response.url().endsWith('/agent') && response.request().postData().includes('By hand'))
  await page.fill('#source', 'import SwiftUI\nstruct Badge: View { var body: some View { Text("By hand") } }\n')
  assert.equal((await saved).status(), 200)
  assert.match(await readFile(file, 'utf8'), /Agent edit/)
  assert.match(await readFile(join(directory, 'Badge.swift'), 'utf8'), /By hand/)
  result = await call('update_preview', { directory })
  assert.equal(result.failed, false, result.text)
  assert.match(result.text, /edited or restored these files.*: Badge\.swift\n/)
  await see('Agent edit')
  await see('By hand')
  assert.deepEqual((await readdir(directory)).sort(), ['App.swift', 'Badge.swift'])

  // A web page cannot point the server at a directory.
  const post = (body) => fetch(origin + '/agent', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await post({ attach: { directory: home } })).status, 403)
  assert.equal((await post({ id, update: true })).status, 403)
  // The built-in agents never work in the user's own folder.
  const refused = await post({ id, prompt: 'x', files: [] })
  assert.equal(refused.status, 400)
  assert.match(await refused.text(), /Continue in the agent/)
  await writeFile(join(home, 'package.json'), '{}')
  assert.match((await call('open_preview', { directory: home })).text, /no Swift/)
  assert.ok(!(await readdir(home)).includes('App.swift'))

  // The preview ends with its session, even a killed one, and a new one resumes.
  child.kill('SIGKILL')
  await once(child, 'exit')
  for (let i = 0; i < 100 && await fetch(origin).then(() => true, () => false); i++) await new Promise((done) => setTimeout(done, 50))
  await assert.rejects(fetch(origin))
  const again = connect(t, home)
  const reopened = await again.call('open_preview', { directory })
  assert.equal(new URL(/http:\S+/.exec(reopened.text)[0]).searchParams.get('agent'), id)
  await page.goto(/http:\S+/.exec(reopened.text)[0])
  await see('By hand')
  assert.match((await again.call('close_preview')).text, /closed/)
})
