// Try the checked-in demo without npm ci, Swift, Rust, Xcode or a server.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { parseArgs, promisify } from 'node:util'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { values } = parseArgs({ options: { 'no-open': { type: 'boolean' } } })
const file = 'docs/Bloom-Play.zip'
const checksum = createHash('sha256')
  .update(await readFile(file))
  .digest('hex')
if (checksum + '  Bloom-Play.zip' !== (await readFile('docs/Bloom-Play.sha256', 'utf8')).trim())
  throw Error('The demo archive does not match docs/Bloom-Play.sha256.')
const execute = promisify(execFile)
const target = resolve('dist/demo/index.html')
try {
  // Read only this one entry. Do not extract arbitrary paths into the repo.
  const { stdout } = await execute('unzip', ['-p', file, 'index.html'], {
    encoding: 'buffer',
    maxBuffer: 12 * 1024 * 1024,
  })
  await mkdir('dist/demo', { recursive: true })
  await writeFile(target, stdout)
  console.log('PocketSwift · Bloom  ' + pathToFileURL(target).href)
  if (!values['no-open']) {
    try {
      await execute(process.platform === 'darwin' ? 'open' : 'xdg-open', [target])
    } catch {
      console.log('Open the file above in a browser.')
    }
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  console.log('Extract docs/Bloom-Play.zip and open index.html in a browser.')
}
