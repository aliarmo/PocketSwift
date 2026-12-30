// Produce only the trusted, built-in example. Never read local Swift drafts,
// git remotes, credentials or an ORIGIN supplied to the development server.
import { parseArgs } from 'node:util'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { zipSync, strToU8 } from 'fflate'
import { compilePlay, loadProject, offlineArchive } from '../offline.js'
import { xcodeArchive } from '../web/files.js'

const { values } = parseArgs({
  options: {
    site: { type: 'string' },
    repo: { type: 'string' },
    'refresh-readme': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
})
if (values.help) {
  console.log(
    'npm run showcase -- [--site https://host/path/] [--repo https://github.com/owner/project] [--refresh-readme]',
  )
  process.exit(0)
}
const repo = values.repo?.replace(/\/$/, '') || ''
if (values['refresh-readme'] && (repo || values.site))
  throw Error('Refresh the portable example without site-specific metadata.')
if (repo && !/^https:\/\/github\.com\/[a-zA-Z0-9-]+\/[\w.-]+$/.test(repo))
  throw Error('Provide a public GitHub repository URL.')
let site
if (values.site) {
  site = new URL(values.site)
  if (site.protocol !== 'https:' || site.search || site.hash || site.username || site.password)
    throw Error('Use an HTTPS site URL without query, fragment or credentials.')
  if (!site.pathname.endsWith('/')) site.pathname += '/'
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const files = await loadProject('examples/Bloom.swift')
const html = await compilePlay(files, '', { repo })
const stable = { mtime: new Date(2026, 0, 1) }
const archive = await offlineArchive(html, true, stable)
const xcode = xcodeArchive(files, await readFile('web/project.pbxproj', 'utf8'), '', stable)
const listing = []
async function save(path, bytes) {
  await writeFile(path, bytes)
  listing.push(digest(bytes) + '  ' + path.slice('dist/'.length))
  console.log(path, Buffer.byteLength(bytes), 'bytes')
}
for (const path of ['dist/play', 'dist/site']) await mkdir(path, { recursive: true })
await save('dist/play/index.html', html)
await save('dist/play/index-Offline.zip', archive)
await save('dist/play/index.zip', xcode)
await save('dist/PocketSwift-Play.zip', archive)
if (values['refresh-readme']) {
  await writeFile('docs/Bloom-Play.zip', archive)
  await writeFile('docs/Bloom-Play.sha256', digest(archive) + '  Bloom-Play.zip\n')
}
// Keep the site zip on a fixed allowlist even if dist/ has other projects.
const shareImage = await readFile('docs/bloom-card.png')
const meta = [
  '<meta property="og:type" content="website">',
  '<meta property="og:site_name" content="PocketSwift">',
  '<meta name="twitter:card" content="summary_large_image">',
  '<meta property="og:image:width" content="1200">',
  '<meta property="og:image:height" content="630">',
  '<meta property="og:image:alt" content="A flower drawn with the SwiftUI Canvas and the Swift constants behind it">',
  '<meta property="og:image" content="' +
    (site ? new URL('cover.png', site).href : 'cover.png') +
    '">',
]
if (site)
  meta.push(
    '<meta property="og:url" content="' + site.href + '">',
    '<link rel="canonical" href="' + site.href + '">',
  )
const webpage = html.replace('<title>', () => meta.join('\n  ') + '\n  <title>')
await save('dist/site/index.html', webpage)
await save('dist/site/cover.png', shareImage)
await save(
  'dist/PocketSwift-Site.zip',
  zipSync(
    {
      'index.html': strToU8(webpage),
      'cover.png': shareImage,
    },
    { level: 3, ...stable },
  ),
)
await writeFile('dist/SHA256SUMS', listing.join('\n') + '\n')
console.log(
  'Open dist/play/index.html offline. The site zip contains only index.html and cover.png.',
)
