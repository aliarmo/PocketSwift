#!/usr/bin/env node
// Stands in for the Claude Code CLI. The prompt selects what it does.
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const args = process.argv.slice(2), home = process.env.POCKET_AGENT_HOME
if (args.includes('--help')) {
  console.log('--restricted --safe-mode --permission-prompts')
  process.exit()
}
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
// A replaced session repeats the transcript before the actual request.
const request = prompt.split('before you continue.\n\n').at(-1)
const resume = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : null
appendFileSync(join(home, 'calls.jsonl'), JSON.stringify({ resume, prompt, cwd: process.cwd(), pid: process.pid, nested: process.env.CLAUDECODE }) + '\n')
const emit = (value) => console.log(JSON.stringify(value))
if (resume && existsSync(join(home, 'lost-' + resume))) {
  console.log('No conversation found with session ID: ' + resume)
  emit({ type: 'result', is_error: true, session_id: resume, startup_failure_reason: 'resume_target_not_found', errors: ['No conversation found'] })
  process.exit(1)
}
const session = resume || crypto.randomUUID()
emit({ type: 'system', subtype: 'init', session_id: session })
const step = () => emit({ type: 'stream_event', event: { type: 'message_start' } })
let count = 0
function write(name, source) {
  const id = 'tool-' + process.pid + '-' + ++count
  emit({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', id, name: 'Write' } } })
  emit({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Write', input: { file_path: join(process.cwd(), name) } }] } })
  writeFileSync(name, source)
  emit({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id }] } })
}
function say(text) {
  emit({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text', text: '' } } })
  for (const part of text.match(/.{1,6}/gs)) emit({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: part } } })
  emit({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
}
const app = (body) => `import SwiftUI
@main struct Demo: App { var body: some Scene { WindowGroup { Home() } } }
struct Home: View {
  @AppStorage("taps") private var taps = 0
  var body: some View { VStack { Text("Taps \\(taps)"); Button("Tap") { taps += 1 }; ${body} } }
}
`
step()
if (request.includes('sliders')) {
  write('App.swift', app('\nlet boxWidth = 100.0 // @tune 50...200 step 10\n Color.red.frame(width: boxWidth, height: 40).accessibilityLabel("Box")'))
  if (request.includes('slowly')) await wait(4000)
} else if (request.includes('Automatic crash report')) {
  write('App.swift', app(request.includes('Last user action before the crash: activated "Explode"') ? 'Button("Explode") {}; Text("Crash fixed")' : 'Text("Wrong report")'))
} else if (request.includes('crash on launch')) {
  write('App.swift', app('Text("Launching").task { fatalError("launch failed") }'))
} else if (request.includes('crash')) {
  write('App.swift', app('Button("Explode") { let items = [1]; taps = items[taps + 5] }; Text("Ready to crash")'))
} else if (request.includes('hang')) {
  write('App.swift', app('Text("Partial")'))
  await wait(120000)
} else if (request.includes('Automatic build report')) {
  write('App.swift', app('Text("Repaired")'))
} else if (request.includes('broken')) {
  write('App.swift', app('Text("Broken").phaseAnimator([1, 2]) { view, _ in view }'))
} else if (request.includes('two steps')) {
  write('App.swift', app('Text("First step")'))
  step()
  while (!existsSync(join(home, 'continue'))) await wait(50)
  write('App.swift', app('Badge()'))
  write('Badge.swift', 'import SwiftUI\nstruct Badge: View { var body: some View { Text("Second step") } }\n')
} else if (request.includes('remove badge')) {
  write('App.swift', app('Text("No badge")'))
  write('Badge.swift', '')
  write('Not & allowed.swift', 'import SwiftUI\n')
}
step()
say('Done with ' + prompt.trim().split('\n').at(-1).slice(0, 30))
emit({ type: 'result', is_error: false, session_id: session })
