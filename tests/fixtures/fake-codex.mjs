#!/usr/bin/env node
// Stands in for the Codex CLI with the records of codex exec --json.
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
if (args.includes('--help')) {
  console.log('--ignore-user-config --strict-config --web-search')
  process.exit()
}
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
const resume = args[1] === 'resume' ? args[2] : null
appendFileSync(join(process.env.POCKET_AGENT_HOME, 'codex.jsonl'), JSON.stringify({ resume, prompt }) + '\n')
const emit = (value) => console.log(JSON.stringify(value))
emit({ type: 'thread.started', thread_id: resume || crypto.randomUUID() })
emit({ type: 'turn.started' })
if (prompt.includes('over the limit')) {
  emit({ type: 'error', message: 'Usage limit' })
  emit({ type: 'turn.failed', error: { message: 'Usage limit' } })
  process.exit(1)
}
const change = { id: 'item_0', type: 'file_change', changes: [{ path: join(process.cwd(), 'App.swift'), kind: 'update' }] }
emit({ type: 'item.started', item: { ...change, status: 'in_progress' } })
writeFileSync('App.swift', `import SwiftUI
@main struct Demo: App { var body: some Scene { WindowGroup { Text("${resume ? 'Codex again' : 'Codex was here'}") } } }
`)
emit({ type: 'item.completed', item: { ...change, status: 'completed' } })
emit({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: 'Codex is done' } })
emit({ type: 'turn.completed', usage: {} })
