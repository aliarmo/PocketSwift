import { spawn } from 'node:child_process'
import { basename } from 'node:path'

// POCKET_CLAUDE replaces the command in tests and unusual installations.
const command = () => process.env.POCKET_CLAUDE || 'claude'
const TURN_LIMIT = 30 * 60 * 1000

// Never look like a nested session when the server itself was started by
// Claude Code. The CLI keeps using the login it already has.
function environment() {
  const env = { ...process.env }
  for (const name of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION', 'CLAUDE_CODE_PARENT_SESSION'])
    delete env[name]
  return env
}

// File tools only, confined to the working directory. No shell, network
// tools, MCP servers, hooks or personal instructions.
export function claudeArgs(guide, session) {
  return [
    '--print', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--safe-mode', '--restricted', '--strict-mcp-config',
    '--tools', 'Read,Write,Edit,Glob,Grep',
    '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
    '--append-system-prompt-file', guide,
    ...(session ? ['--resume', session] : []),
  ]
}

// One JSONL record can hold several events. Text arrives as deltas and again
// in the completed message. Only the deltas are used.
export function claudeEvents(line) {
  let record
  try {
    record = JSON.parse(line)
  } catch {
    return [] // The CLI also prints plain diagnostics.
  }
  if (!record || typeof record !== 'object') return []
  const { type } = record
  if (type === 'system' && record.subtype === 'init') return [{ type: 'session', id: record.session_id }]
  if (type === 'stream_event') {
    const event = record.event ?? {}
    if (event.type === 'message_start') return [{ type: 'step' }]
    if (event.type === 'content_block_start') {
      const block = event.content_block ?? {}
      if (block.type === 'text') return [{ type: 'text', start: true, text: block.text || '' }]
      if (block.type === 'tool_use') return [{ type: 'tool', id: block.id, name: block.name }]
    }
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta')
      return [{ type: 'text', text: event.delta.text }]
    return []
  }
  const content = Array.isArray(record.message?.content) ? record.message.content : []
  if (type === 'assistant')
    return content
      .filter((block) => block.type === 'tool_use')
      .map(({ id, name, input }) => ({
        type: 'tool', id, name,
        ...(input?.file_path ? { file: basename(input.file_path) } : {}),
      }))
  if (type === 'user')
    return content
      .filter((block) => block.type === 'tool_result')
      .map((block) => ({ type: 'tool-end', id: block.tool_use_id, ok: !block.is_error }))
  if (type === 'result') {
    const error = record.is_error
      ? [record.errors?.join('\n'), record.result].find(Boolean) || record.subtype || 'Claude Code stopped.'
      : undefined
    return [{
      type: 'result', session: record.session_id, error,
      missing: record.startup_failure_reason === 'resume_target_not_found' ||
        /no conversation found with session id/i.test(error || ''),
    }]
  }
  return []
}

// Resolves with the final result event and never rejects.
export function runClaude({ cwd, guide, session, prompt, onEvent, signal }) {
  return new Promise((resolve) => {
    let result, spawnError, buffer = '', stderr = '', force
    const child = spawn(command(), claudeArgs(guide, session), { cwd, env: environment(), stdio: 'pipe' })
    const stop = () => {
      child.kill('SIGTERM')
      force ??= setTimeout(() => child.kill('SIGKILL'), 3000)
    }
    const limit = setTimeout(stop, TURN_LIMIT)
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
    const read = (line) => {
      for (const event of claudeEvents(line)) {
        if (event.type === 'result') result = event
        else onEvent(event)
      }
    }
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      const lines = (buffer + chunk).split('\n')
      buffer = lines.pop()
      lines.forEach(read)
    })
    child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr = (stderr + chunk).slice(-4000)))
    child.on('error', (error) => (spawnError = error))
    child.stdin.on('error', () => {}) // The process may exit before reading.
    child.stdin.end(prompt)
    child.on('close', (code) => {
      clearTimeout(limit)
      clearTimeout(force)
      signal.removeEventListener('abort', stop)
      read(buffer)
      resolve(result ?? {
        type: 'result',
        error: spawnError?.message || stderr.trim() || 'Claude Code exited with code ' + code + '.',
      })
    })
  })
}

// Older versions cannot confine the file tools. Do not fall back to them.
export function checkClaude() {
  return new Promise((resolve) => {
    let help = ''
    const child = spawn(command(), ['--help'], { env: environment(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 })
    child.on('error', () =>
      resolve({ ready: false, reason: 'Install Claude Code, sign in with claude, then restart PocketSwift.' }))
    child.stdout.setEncoding('utf8').on('data', (chunk) => (help += chunk))
    child.on('close', () =>
      resolve(['--restricted', '--safe-mode', '--permission-prompts'].every((flag) => help.includes(flag))
        ? { ready: true }
        : { ready: false, reason: 'Update Claude Code with claude update, then restart PocketSwift.' }))
  })
}
