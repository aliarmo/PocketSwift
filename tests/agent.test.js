import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claudeArgs, claudeEvents } from '../agent/claude.js'
import { agentGuide } from '../agent/guide.js'
import { playground } from './playground.js'

async function agentHome(t) {
  const home = await mkdtemp(join(tmpdir(), 'pocket-agent-'))
  const before = { ...process.env }
  Object.assign(process.env, {
    POCKET_AGENT_HOME: home,
    POCKET_CLAUDE: fileURLToPath(new URL('fixtures/fake-claude.mjs', import.meta.url)),
    CLAUDECODE: '1',
  })
  t.after(async () => {
    for (const name of ['POCKET_AGENT_HOME', 'POCKET_CLAUDE', 'CLAUDECODE'])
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
