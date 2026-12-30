// Reproduce all three cases without switching branches, editing a checkout,
// installing an old dependency tree, or driving the user's editor.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { promisify } from 'node:util'
import { build } from 'esbuild'

const run = promisify(execFile)
const baseline = '5f404a40a1430efe3edc5547709e5f50c2a755de'
const paths = [
  'compile.sh',
  'server.js',
  'package.json',
  'runtime/Preview.swift',
  'examples/Tide.swift',
  'examples/Kit.swift',
  'web/app.js',
  'web/index.html',
  'web/render.js',
  'web/worker.js',
  'web/style.css',
  'web/project.pbxproj',
]
const dir = await mkdtemp(resolve('.tools', 'regression-'))
const servers = []
async function prepare(optimized) {
  const target = join(dir, optimized ? 'optimized' : 'baseline')
  await Promise.all(
    paths.map(async (path) => {
      let { stdout } = await run('git', ['show', baseline + ':' + path])
      if (optimized && path === 'compile.sh')
        stdout = stdout.replace('-parse-as-library', '-O -parse-as-library')
      const file = join(target, path)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, stdout)
    }),
  )
  await mkdir(join(target, '.tools'))
  for (const file of await readdir('.tools')) {
    if (file === 'compiler' || file.endsWith('.artifactbundle'))
      await symlink(resolve('.tools', file), join(target, '.tools', file))
  }
  await build({
    absWorkingDir: target,
    entryPoints: ['web/app.js', 'web/worker.js'],
    bundle: true,
    outdir: 'dist',
    format: 'esm',
  })
  return target
}
async function start(cwd) {
  const port = 38000 + (process.pid % 14000) + servers.length,
    origin = 'http://127.0.0.1:' + port
  const server = spawn(process.execPath, ['server.js'], {
    cwd,
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      ORIGIN: origin,
      POCKET_NATIVE: '0',
      // Do not depend on a Claude Code installation on this machine.
      POCKET_CLAUDE: process.env.POCKET_CLAUDE || '/nonexistent/claude',
      OPENAI_API_KEY: '',
    },
  })
  servers.push(server)
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('Failed to start ' + cwd)
    }),
  ])
  return origin
}

try {
  const cases = ['baseline', 'optimized', 'current']
  const origins = [
    await start(await prepare(false)),
    await start(await prepare(true)),
    await start(process.cwd()),
  ]
  const results = []
  for (let round = 0; round < 3; round++) {
    for (let slot = 0; slot < 3; slot++) {
      const i = (slot + round) % 3
      const { stdout } = await run(process.execPath, ['bench/preview.mjs', origins[i]], {
        timeout: 180000,
      })
      const [chrome, ...lines] = stdout.trim().split('\n')
      console.log(cases[i], round + 1, chrome)
      for (const line of lines) {
        const value = JSON.parse(line)
        assert.equal(value.reused, i === 2)
        if (i === 2) assert.equal(value.added + value.removed, 0)
        results.push({ ...value, label: cases[i] })
        console.log(line)
      }
    }
  }
  const med = (values) => Number(values.sort((x, y) => x - y)[1].toFixed(1))
  for (const rows of [10, 500, 2000])
    for (const label of cases) {
      const data = results.filter((v) => v.label === label && v.rows === rows)
      assert.equal(data.length, 3)
      console.log(
        JSON.stringify({
          label,
          rows,
          p50: med(data.map((v) => v.p50)),
          p95: med(data.map((v) => v.p95)),
        }),
      )
    }
} finally {
  for (const server of servers) server.kill()
  await rm(dir, { recursive: true, force: true })
}
