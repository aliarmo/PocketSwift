// Run only on a development Mac. These builds use exactly the Swift and Metal
// files shown in the editor, with no WASI bridge or source transformation.
import test from 'node:test'
import assert from 'node:assert/strict'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readdir, copyFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test(
  'every example compiles against the actual iOS Simulator SDK',
  { timeout: 480000 },
  async (t) => {
    assert.equal(process.platform, 'darwin')
    const items = [
      ...(await readdir('examples', { withFileTypes: true })).filter((item) => item.name !== 'Agent'),
      ...(await readdir('examples/Agent', { withFileTypes: true })).filter((item) => item.isDirectory()),
    ]
    for (const item of items) {
      if (!item.isDirectory() && !item.name.endsWith('.swift')) continue
      await t.test(item.name, async (context) => {
        const stage = await mkdtemp(join(tmpdir(), 'pocketswift-smoke-'))
        context.after(() => rm(stage, { recursive: true, force: true }))
        await mkdir(join(stage, 'Sources'))
        const path = item.isDirectory() ? join(item.parentPath, item.name) : 'examples'
        const names = item.isDirectory() ? await readdir(path) : [item.name]
        for (const name of names.filter((n) => /\.(swift|metal)$/.test(n))) {
          await copyFile(join(path, name), join(stage, 'Sources', name))
        }
        await promisify(execFile)('.tools/scene-target/release/preview-build', [stage], {
          timeout: 120000,
        })
        assert.ok((await stat(join(stage, 'Pocket.app', 'Pocket'))).size > 10000)
        if (names.some((n) => n.endsWith('.metal'))) {
          assert.ok((await stat(join(stage, 'Pocket.app', 'default.metallib'))).size > 1000)
        }
      })
    }
  },
)
