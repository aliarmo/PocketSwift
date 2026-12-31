import { spawn } from 'node:child_process'

const TURN_LIMIT = 30 * 60 * 1000

// Never look like a nested session when the server itself was started by
// Claude Code. The CLI keeps using the login it already has.
export function environment() {
  const env = { ...process.env }
  for (const name of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION', 'CLAUDE_CODE_PARENT_SESSION'])
    delete env[name]
  return env
}

// Runs one CLI turn. Resolves with the final result event and never rejects.
export function runTurn({ name, command, args, events, cwd, prompt, onEvent, signal }) {
  return new Promise((resolve) => {
    let result, spawnError, buffer = '', stderr = '', force
    const child = spawn(command, args, { cwd, env: environment(), stdio: 'pipe' })
    const stop = () => {
      child.kill('SIGTERM')
      force ??= setTimeout(() => child.kill('SIGKILL'), 3000)
    }
    const limit = setTimeout(stop, TURN_LIMIT)
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
    const read = (line) => {
      for (const event of events(line)) {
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
        error: spawnError?.message || stderr.trim() || name + ' exited with code ' + code + '.',
      })
    })
  })
}

// Older versions cannot confine the agent. Do not fall back to them.
export function checkCommand({ command, args, flags, install, update }) {
  return new Promise((resolve) => {
    let help = ''
    const child = spawn(command, args, { env: environment(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 })
    child.on('error', () => resolve({ ready: false, reason: install }))
    child.stdout.setEncoding('utf8').on('data', (chunk) => (help += chunk))
    child.on('close', () =>
      resolve(flags.every((flag) => help.includes(flag)) ? { ready: true } : { ready: false, reason: update }))
  })
}
