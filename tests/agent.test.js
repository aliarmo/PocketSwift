import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claudeArgs, claudeEvents } from '../agent/claude.js'
import { codexArgs, codexEvents } from '../agent/codex.js'
import { agentGuide } from '../agent/guide.js'
import { openProject } from '../agent/projects.js'
import { playground } from './playground.js'

async function agentHome(t, commands = {}) {
  const home = await mkdtemp(join(tmpdir(), 'pocket-agent-'))
  const before = { ...process.env }
  Object.assign(process.env, {
    POCKET_AGENT_HOME: home,
    POCKET_CLAUDE: fileURLToPath(new URL('fixtures/fake-claude.mjs', import.meta.url)),
    CLAUDECODE: '1',
    ...commands,
  })
  t.after(async () => {
    for (const name of ['POCKET_AGENT_HOME', 'POCKET_CLAUDE', 'POCKET_CODEX', 'CLAUDECODE'])
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
    await rm(home, { recursive: true, force: true })
  })
  const calls = async () => (await readFile(join(home, 'calls.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse)
  return { home, calls }
}

test('Claude output becomes ordered events without repeating text', () => {
  const event = (value) => claudeEvents(JSON.stringify(value))
  assert.deepEqual(claudeEvents('plain diagnostics'), [])
  assert.deepEqual(claudeEvents('null'), [])
  assert.deepEqual(event({ type: 'assistant', message: { content: [{ type: 'text', text: 'again' }] } }), [])
  assert.deepEqual(
    event({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi' } } }),
    [{ type: 'text', text: 'Hi' }],
  )
  assert.deepEqual(
    event({ type: 'assistant', message: { content: [{ type: 'tool_use', id: '1', name: 'Edit', input: { file_path: '/a/App.swift' } }] } }),
    [{ type: 'tool', id: '1', name: 'Edit', file: 'App.swift' }],
  )
  assert.equal(event({ type: 'result', is_error: true, result: 'Not logged in' })[0].error, 'Not logged in')
  assert.equal(event({ type: 'result', is_error: true, startup_failure_reason: 'resume_target_not_found' })[0].missing, true)
  const args = claudeArgs('/guide.md', 'abc')
  assert.ok(args.includes('--restricted'))
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Write,Edit,Glob,Grep')
  assert.deepEqual(args.slice(-2), ['--resume', 'abc'])
})

test('Codex output becomes the same events and its shell stays confined', async () => {
  const event = (value) => codexEvents(JSON.stringify(value))
  assert.deepEqual(codexEvents('plain diagnostics'), [])
  assert.deepEqual(event({ type: 'error', message: 'Reconnecting' }), [])
  assert.deepEqual(event({ type: 'item.completed', item: { id: '1', type: 'reasoning', text: 'x' } }), [])
  assert.deepEqual(event({ type: 'item.completed', item: { id: '1', type: 'agent_message', text: 'Hi' } }), [{ type: 'text', start: true, text: 'Hi' }])
  assert.deepEqual(
    event({ type: 'item.completed', item: { id: '1', type: 'file_change', status: 'completed', changes: [{ path: '/a/App.swift', kind: 'update' }, { path: '/a/B.swift', kind: 'add' }] } }),
    [
      { type: 'tool', id: '1:0', name: 'Edit', file: 'App.swift' },
      { type: 'tool', id: '1:1', name: 'Write', file: 'B.swift' },
      { type: 'tool-end', id: '1:0', ok: true },
      { type: 'tool-end', id: '1:1', ok: true },
      { type: 'step' },
    ],
  )
  assert.equal(event({ type: 'turn.failed', error: { message: 'Usage limit' } })[0].error, 'Usage limit')
  const guide = await agentGuide(true)
  assert.ok(!guide.includes('You have no shell') && guide.includes('apply_patch'))
  const args = codexArgs(guide, 'abc')
  assert.deepEqual(args.slice(0, 3), ['exec', 'resume', 'abc'])
  // Personal settings may turn the sandbox off, and --sandbox would replace the profile.
  for (const flag of ['--ignore-user-config', '--strict-config', 'default_permissions="pocket"', 'approval_policy="never"',
    'permissions.pocket.network.enabled=false',
    'permissions.pocket.filesystem={":minimal"="read",":tmpdir"="deny",":slash_tmp"="deny",":workspace_roots"={"."="write"}}'])
    assert.ok(args.includes(flag), flag)
  assert.ok(!args.some((arg) => /^(?:--sandbox|-s$|--dangerously)|sandbox_mode/.test(arg)))
})

const fakeCodex = fileURLToPath(new URL('fixtures/fake-codex.mjs', import.meta.url))
test('replacing the only file across agent steps preserves the editor and build settings', async (t) => {
  await agentHome(t)
  const project = await openProject('20261231-1234abcd')
  const original = { name: 'App.swift', source: 'import SwiftUI', minimumIOS: '18.0' }
  await project.save([original])
  await rm(join(project.dir, original.name))
  assert.deepEqual(await project.collect({ intermediate: true }), { write: [], remove: [] })
  await assert.rejects(project.collect(), /no project files/)
  assert.deepEqual(project.files, [original])
  await writeFile(join(project.dir, 'Demo.swift'), 'import SwiftUI')
  assert.deepEqual(await project.collect(), {
    write: [{ ...original, name: 'Demo.swift' }], remove: ['App.swift'],
  })
})

test('a project can move between Claude Code and Codex', { timeout: 120000 }, async (t) => {
  const { home, calls } = await agentHome(t, { POCKET_CODEX: fakeCodex })
  const codexCalls = async () => (await readFile(join(home, 'codex.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse)
  const { page, see, origin, ready } = await playground(t)
  await page.goto(origin)
  await ready()
  const ask = async (text) => {
    await page.fill('#agentPrompt', text)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
  }
  const idle = () => page.waitForFunction(() => !document.querySelector('#agentSend').hidden)
  assert.equal(await page.inputValue('#agentName'), 'claude')
  // The widest composer still fits a phone.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await page.locator('#agentPrompt').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.setViewportSize({ width: 1380, height: 960 })
  await ask('Please remove badge')
  await see('No badge')
  await idle()

  await page.selectOption('#agentName', 'codex')
  await page.getByText('Files and messages go to Codex', { exact: true }).waitFor()
  await ask('Take over')
  await see('Codex was here')
  await idle()
  await page.getByText('Editing App.swift ✓', { exact: true }).waitFor()
  await ask('Once more')
  await see('Codex again')
  await idle()
  const [first, second] = await codexCalls()
  assert.equal(first.resume, null)
  assert.match(first.prompt, /User: Please remove badge[^]*Take over/)
  assert.ok(second.resume)
  assert.equal((await calls()).length, 1)

  // A reload keeps the agent of the project.
  await page.reload()
  await see('Codex again')
  assert.equal(await page.inputValue('#agentName'), 'codex')
  await ask('Go over the limit')
  await page.locator('#agentLog .error', { hasText: 'Usage limit' }).waitFor()
  await idle()

  await page.selectOption('#agentName', 'claude')
  await ask('Just answer')
  await idle()
  assert.equal((await calls()).at(-1).resume, null)

  const id = new URL(page.url()).searchParams.get('agent')
  const response = await fetch(origin + '/agent', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ id, agent: 'constructor', prompt: 'x', files: [] }),
  })
  assert.equal(response.status, 400)
})

test('Codex is selected when Claude Code is not installed', { timeout: 60000 }, async (t) => {
  await agentHome(t, { POCKET_CLAUDE: '/nonexistent/claude', POCKET_CODEX: fakeCodex })
  const { page, origin, ready } = await playground(t)
  await page.goto(origin)
  await ready()
  assert.equal(await page.inputValue('#agentName'), 'codex')
  assert.ok(await page.locator('#agentPrompt').isEnabled())
  await page.selectOption('#agentName', 'claude')
  assert.ok(await page.locator('#agentPrompt').isDisabled())
  await page.getByText(/^Install Claude Code/).waitFor()
})

test('the guide lists APIs from the installed runtime', async () => {
  const guide = await agentGuide()
  const words = (heading) => new Set(guide.split('# ' + heading + '\n')[1].split('\n\n')[0].split(/\s+/))
  for (const name of ['padding', 'sheet', 'navigationTitle', 'onAppear', 'matchedGeometryEffect'])
    assert.ok(words('Supported modifiers').has(name), name)
  for (const name of ['VStack', 'Button', 'NavigationStack', 'LazyVGrid', 'Chart', 'Color'])
    assert.ok(words('Supported views and types').has(name), name)
  for (const name of ['heart', 'calendar', 'plus']) assert.ok(words('Supported SF Symbols').has(name), name)
  assert.ok(!words('Supported modifiers').has('phaseAnimator'))
})

test('the editor opens on Agent unless a link names an example', { timeout: 60000 }, async (t) => {
  await agentHome(t)
  const { page, origin, ready } = await playground(t)
  await page.goto(origin)
  await ready()
  assert.ok(await page.locator('#agentPrompt').isVisible())
  assert.equal(await page.locator('#source').isVisible(), false)
  await page.goto(origin + '/?example=Kit')
  await ready()
  assert.ok(await page.locator('#source').isVisible())
  assert.equal(await page.locator('#agentPrompt').isVisible(), false)
})

test('a crash in the running app is reported and fixed without a message', { timeout: 120000 }, async (t) => {
  const { calls } = await agentHome(t)
  const { page, see, click, origin, ready } = await playground(t)
  await page.goto(origin)
  await ready()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const idle = () => page.waitForFunction(() => !document.querySelector('#agentSend').hidden)
  const ask = async (text) => {
    await page.fill('#agentPrompt', text)
    await button('Send').click()
  }
  await button('Agent').click()
  await ask('Make a crash')
  await see('Ready to crash')
  await idle()
  await page.fill('#agentPrompt', 'Unsent text')
  await click('Explode')
  await see('Crash fixed')
  await idle()
  assert.equal(await page.inputValue('#agentPrompt'), 'Unsent text')
  const [first, second] = await calls()
  assert.ok(second.resume)
  assert.match(second.prompt, /^Automatic crash report[^]*Fatal error: Index out of range/)
  assert.equal(await page.locator('#error').isVisible(), false)

  // Never overwrite hand edits without asking.
  await button('Source').click()
  const source = await page.inputValue('#source')
  await page.fill('#source', source.replace('Button("Explode") {}', 'Button("Explode") { fatalError("by hand") }'))
  await button('Run').click()
  await page.waitForFunction(() => document.querySelector('#info').textContent === 'SwiftUI')
  await click('Explode')
  await button('Agent').click()
  await button('Fix with Claude').waitFor()
  assert.equal((await calls()).length, 2)
  await button('Fix with Claude').click()
  await see('Crash fixed')
  await idle()
  assert.match((await calls()).at(-1).prompt, /App\.swift:\d+: Fatal error: by hand/)
  // A crash right after launch is fixed too.
  await ask('Now crash on launch')
  await see('Wrong report')
  await idle()
  assert.match((await calls()).at(-1).prompt, /launch failed/)
})

test('live controls work right after a turn and lead to the source', { timeout: 60000 }, async (t) => {
  await agentHome(t)
  const { page, ui, origin, ready } = await playground(t)
  await page.goto(origin)
  await ready()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const width = (expected) => page.waitForFunction((expected) =>
    document.querySelector('#screen [aria-label="Box"]')?.offsetWidth === expected, expected)
  const send = async (text) => {
    await page.fill('#agentPrompt', text)
    await button('Send').click()
    await page.waitForFunction(() => document.querySelector('#agentSend').hidden)
  }
  const idle = () => page.waitForFunction(() => !document.querySelector('#agentSend').hidden)
  await button('Agent').click()
  await send('Add sliders')
  await idle()
  await width(100)
  const slider = page.locator('#livePanel input[type=range]')
  const drag = async (part) => {
    const box = await slider.boundingBox()
    await page.mouse.click(box.x + box.width * part, box.y + box.height / 2)
  }
  await drag(0.999)
  await width(200)
  await button('Reset controls').click()
  await width(100)
  await send('Add sliders slowly')
  assert.equal(await page.locator('#livePanel').evaluate((panel) => panel.inert && getComputedStyle(panel).opacity), '0.45')
  await idle()
  await width(100)
  await drag(0.001)
  await width(50)
  await button('Show Box Width in source').click()
  assert.equal(await page.locator('#source').isVisible(), true)
  assert.equal(await page.evaluate(() => {
    const source = document.querySelector('#source')
    return source.value.slice(source.selectionStart, source.selectionEnd)
  }), '50.0')
})

test('a conversation edits, repairs, restores and reopens a live app', { timeout: 180000 }, async (t) => {
  const { home, calls } = await agentHome(t)
  const { page, see, click, origin, ready } = await playground(t)
  await page.goto(origin)
  await ready()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const idle = () => page.waitForFunction(() => !document.querySelector('#agentSend').hidden)
  const ask = async (text) => {
    await page.fill('#agentPrompt', text)
    await button('Send').click()
  }
  await button('Agent').click()

  await ask('Make two steps')
  await see('First step') // The first build is live while the turn still runs.
  assert.equal(await button('Stop').isVisible(), true)
  assert.equal(await page.evaluate(() => document.querySelector('#source').readOnly), true)
  assert.equal(await page.isDisabled('#example'), true)
  await click('Tap')
  await see('Taps 1')
  await writeFile(join(home, 'continue'), '')
  await see('Second step')
  await idle()
  await see('Taps 1') // @AppStorage survives the rebuild.
  assert.equal(await page.getByText('Done with Make two steps', { exact: true }).count(), 1)

  await ask('Now broken')
  await see('Repaired')
  await idle()
  let log = await calls()
  assert.equal(log.length, 3)
  assert.equal(log[0].resume, null)
  assert.equal(log[0].nested, undefined)
  assert.ok(log[1].resume)
  assert.equal(log[1].resume, log[2].resume)
  assert.match(log[2].prompt, /App\.swift:\d+:\d+: error: .*phaseAnimator/)

  await ask('Please remove badge')
  await see('No badge')
  await idle()
  // Emptied files are gone and a name the editor cannot use is ignored.
  assert.deepEqual(await page.locator('#files option').allTextContents(), ['App.swift'])
  await button('Restore').first().click()
  await see('Second step')

  // Hand edits and restored files are announced, and a lost session continues.
  await writeFile(join(home, 'lost-' + log[1].resume), '')
  await ask('Just answer')
  await idle()
  log = (await calls()).slice(-2)
  assert.match(log[0].prompt, /edited or restored these files.*Badge\.swift/)
  assert.equal(log[1].resume, null)
  assert.match(log[1].prompt, /User: Make two steps[^]*Just answer/)

  await ask('hang')
  await page.waitForFunction(() => document.querySelector('#agentLog').lastChild.textContent.includes('Writing App.swift ✓'))
  await button('Stop').click()
  await idle()
  const { pid, cwd } = (await calls()).at(-1)
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  assert.deepEqual((await readdir(cwd)).filter((name) => name !== 'Not & allowed.swift').sort(), ['App.swift', 'Badge.swift'])
  await see('Partial')

  await page.setViewportSize({ width: 390, height: 844 })
  await button('Code').click()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.locator('#agentPrompt').waitFor()
  await page.setViewportSize({ width: 1380, height: 960 })
  await page.reload()
  await see('Partial')
  await page.getByText('Please remove badge', { exact: true }).waitFor()
  await ask('Continue')
  await idle()
  assert.ok((await calls()).at(-1).resume)

  const id = new URL(page.url()).searchParams.get('agent')
  const send = (headers, body) => fetch(origin + '/agent', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  assert.equal((await send({ origin: 'https://example.com' }, { id, prompt: 'x' })).status, 403)
  assert.equal((await send({ origin }, { id: '../../etc', prompt: 'x' })).status, 400)
  assert.equal((await fetch(origin + '/agent/projects/..%2f..')).status, 400)
})
