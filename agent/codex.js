import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { checkCommand, runTurn } from './run.js'

// POCKET_CODEX replaces the command in tests and unusual installations.
const command = () => process.env.POCKET_CODEX || 'codex'

// Codex reads files through a shell, so the operating system confines it: only
// the working directory and system files, no temporary directories, no network.
// --sandbox would replace this profile. --strict-config stops versions that do
// not know it. Personal configuration, instructions and extensions stay out.
export function codexArgs(guide, session) {
  return [
    'exec', ...(session ? ['resume', session] : []),
    '--json', '--skip-git-repo-check', '--strict-config',
    '--ignore-user-config', '--ignore-rules', '--web-search', 'disabled',
    ...['apps', 'plugins', 'hooks', 'multi_agent', 'image_generation', 'browser_use', 'computer_use', 'shell_snapshot', 'goals']
      .flatMap((feature) => ['--disable', feature]),
    ...[
      'approval_policy="never"',
      'default_permissions="pocket"',
      'permissions.pocket.filesystem={":minimal"="read",":tmpdir"="deny",":slash_tmp"="deny",":workspace_roots"={"."="write"}}',
      'permissions.pocket.network.enabled=false',
      'shell_environment_policy.inherit="core"',
      'project_doc_max_bytes=0',
      'skills.include_instructions=false',
      'skills.bundled.enabled=false',
      'developer_instructions=' + JSON.stringify(guide), // Also a valid TOML string.
    ].flatMap((value) => ['-c', value]),
    '-',
  ]
}

const names = { add: 'Write', update: 'Edit', delete: 'Delete' }

// Messages arrive whole. One file change can cover several files.
export function codexEvents(line) {
  let record
  try {
    record = JSON.parse(line)
  } catch {
    return []
  }
  if (!record || typeof record !== 'object') return []
  const { type, item } = record
  if (type === 'thread.started') return [{ type: 'session', id: record.thread_id }]
  if (type === 'turn.completed') return [{ type: 'result' }]
  // A plain error record can also be a retry that succeeds later.
  if (type === 'turn.failed') return [{ type: 'result', error: record.error?.message || 'Codex stopped.' }]
  const done = type === 'item.completed'
  if (!item || (!done && type !== 'item.started')) return []
  if (item.type === 'agent_message') return done ? [{ type: 'text', start: true, text: item.text }] : []
  const tools =
    item.type === 'command_execution' ? [{ type: 'tool', id: item.id, name: 'Run' }]
    : item.type === 'file_change' ? item.changes.map(({ path, kind }, n) => ({
      type: 'tool', id: item.id + ':' + n, name: names[kind] ?? 'Edit', file: basename(path),
    }))
    : []
  if (!done || !tools.length) return tools
  const ok = item.status === 'completed'
  return [...tools, ...tools.map(({ id }) => ({ type: 'tool-end', id, ok })), { type: 'step' }]
}

export const codex = {
  name: 'Codex',
  shell: true,
  async run({ guide, session, ...turn }) {
    const args = codexArgs(await readFile(guide, 'utf8'), session)
    const result = await runTurn({ ...turn, name: 'Codex', command: command(), args, events: codexEvents })
    return { ...result, missing: /no rollout found for thread id/i.test(result.error || '') }
  },
  check: () => checkCommand({
    command: command(), args: ['exec', '--help'], flags: ['--ignore-user-config', '--strict-config', '--web-search'],
    install: 'Install Codex, sign in with codex login, then restart PocketSwift.',
    update: 'Update Codex, then restart PocketSwift.',
  }),
}
