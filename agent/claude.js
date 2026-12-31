import { basename } from 'node:path'
import { checkCommand, runTurn } from './run.js'

// POCKET_CLAUDE replaces the command in tests and unusual installations.
const command = () => process.env.POCKET_CLAUDE || 'claude'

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

export const claude = {
  name: 'Claude Code',
  run: ({ guide, session, ...turn }) =>
    runTurn({ ...turn, name: 'Claude Code', command: command(), args: claudeArgs(guide, session), events: claudeEvents }),
  check: () => checkCommand({
    command: command(), args: ['--help'], flags: ['--restricted', '--safe-mode', '--permission-prompts'],
    install: 'Install Claude Code, sign in with claude, then restart PocketSwift.',
    update: 'Update Claude Code with claude update, then restart PocketSwift.',
  }),
}
