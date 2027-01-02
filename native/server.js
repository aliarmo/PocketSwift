import { clearMovies } from './recording.js'
import {runNativeCompiler} from './compiler.js'
import { textChannel } from './text.js'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve, join, dirname } from 'node:path'
import {tmpdir} from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { WebSocketServer } from 'ws'
import { projectEntries } from '../web/assets.js'
import { assetConflict } from '../web/project.js'
import { needsCSQLite, moduleDirectories } from '../web/modules.js'
import { sqliteSystemFiles } from '../web/system-sqlite.js'
import { languagePath,stringCatalog } from '../web/locales.js'
import { validate, imageFile, minimumIOS, bundleFile, isolatesApp, swift6App } from '../web/project.js'
import {binaryFile} from '../web/media.js'
import {infoPlist} from '../web/info.js'
import {activityPlist} from '../web/live-activity.js'
import {modelContents,legacyIdentityFiles} from '../web/data-model.js'
import { openDisplay, supported, hasFoldable } from './stream.js'

const execute = promisify(execFile)
const compiler = '.tools/scene-target/release/preview-build'
const bundlePrefix = 'org.pocketswift.preview'
// Never install over a user-selected bundle. Edits to one project keep its
// defaults and permission history, unrelated targets get their own container.
export function previewBundle(inputs, scope) {
  const names = inputs
    .filter((file) => file.name.endsWith('.swift'))
    .flatMap((file) =>
      Array.from(
        file.source.matchAll(
          /@(?:main|UIApplicationMain)\s+(?:[\w]+\s+)*(?:struct|class)\s+([\p{L}_][\p{L}\p{N}_]*)/gu,
        ),
        (m) => m[1],
      ),
    )
  const project = typeof scope === 'string' ? scope.slice(0, 256) : ''
  const suffix = createHash('sha256')
    .update(JSON.stringify([project, names]))
    .digest('hex')
    .slice(0, 20)
  return bundlePrefix + '.p' + suffix
}
const devices = '.tools/devices'
const sim = async (...args) =>
  (
    await execute('/usr/bin/xcrun', ['simctl', ...args], {
      timeout: args[0] === 'bootstatus' ? 600000 : args[0] === 'install' ? 240000 : 60000,
      maxBuffer: 4 * 1024 * 1024,
    })
  ).stdout.trim()

async function launchApp(id, installation) {
  const token = randomUUID()
  const { stdout } = await execute(
    '/usr/bin/xcrun',
    ['simctl', 'launch', '--terminate-running-process', id, installation.bundle],
    {
      env: { ...process.env, SIMCTL_CHILD_POCKET_FRAME: token },
      timeout: 60000,
    },
  )
  const pid = Number(stdout.trim().split(': ').at(-1))
  const marker = join(installation.container, 'tmp', token)
  const deadline = Date.now() + 30000
  while (!existsSync(marker)) {
    if (Date.now() > deadline)
      throw Error('App launched but did not finish activating within 30 seconds.')
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0)
      } catch {
        throw Error('The iOS app exited before its first frame. Check the simulator crash log.')
      }
    }
    await delay(32)
  }
  await rm(marker, { force: true })
  return { pid, input: await textChannel(marker) }
}

async function newestRuntime() {
  const { runtimes } = JSON.parse(await sim('list', 'runtimes', '-j'))
  return runtimes
    .filter((r) => r.isAvailable && r.name.startsWith('iOS ') && parseInt(r.version) >= 17)
    .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))[0]
}

// Explains why the simulator cannot be used, or returns undefined. This only
// looks for existing software. It never installs or downloads anything.
export async function simulatorProblem() {
  if (process.env.POCKET_NATIVE === '0') return 'Turned off by POCKET_NATIVE=0.'
  if (process.platform !== 'darwin' || process.arch !== 'arm64') return 'Needs a Mac with Apple silicon.'
  if (!existsSync(compiler) || !supported()) return 'The simulator helper was not built. Run npm ci and npm start again.'
  try {
    // Without developer tools, xcrun opens an install dialog. xcode-select does not.
    await execute('/usr/bin/xcode-select', ['-p'])
    await execute('/usr/bin/xcrun', ['--find', 'simctl'])
  } catch {
    return 'Xcode was not found on this Mac.'
  }
  try {
    if (!(await newestRuntime())) return 'Xcode has no iOS 17 or later simulator.'
  } catch {
    return 'Xcode could not list its simulators. Open Xcode once, then restart PocketSwift.'
  }
}

// Use only a device created by this checkout. Never accept a UDID from the network,
// use the global "booted" pseudo-device or adopt a simulator by display name.
async function getDevice(kind) {
  const file = join(devices, kind)
  const name = 'PocketSwift · ' + kind
  const saved = await readFile(file, 'utf8')
    .then((s) => s.trim())
    .catch(() => null)
  if (saved) {
    const { devices: all } = JSON.parse(await sim('list', 'devices', 'available', '-j'))
    const match = Object.values(all)
      .flat()
      .find((d) => d.udid === saved && d.name === name)
    if (match) return { id: saved, booted: match.state === 'Booted' }
  }
  const runtime = await newestRuntime()
  const dual = kind === 'Foldable'
  const options =
    runtime?.supportedDeviceTypes?.filter((d) =>
      dual ? d.name === 'iPhone Duo' : d.productFamily === kind && d.name !== 'iPhone Duo',
    ) || []
  if (dual && !options.length)
    throw Error('Install an iOS simulator runtime with iPhone Duo support.')
  const preferred = kind === 'iPad' ? 'iPad (A16)' : 'iPhone 17'
  const model = options.find((d) => d.name === preferred) ?? options[0]
  if (!model) throw Error('Install an iOS 17+ Simulator runtime in Xcode Settings → Components.')
  await mkdir(devices, { recursive: true })
  const id = await sim('create', name, model.identifier, runtime.identifier)
  await writeFile(file, id + '\n')
  return { id, booted: false }
}

async function installInfo(path,inputs,bundle) {
  const version=minimumIOS(inputs)
  let plist=(await readFile('native/Info.plist','utf8'))
    .replace('<string>17.0</string>', '<string>'+version+'</string>')
  if(inputs.some(f=>f.activity==='widget')){
    plist=plist.replace('<key>LSRequiresIPhoneOS</key>','<key>NSSupportsLiveActivities</key><true/>\n  $&')
    await writeFile(join(path,'PlugIns','PocketActivities.appex','Info.plist'),
      infoPlist(activityPlist(bundle,version),inputs))
  }
  await writeFile(join(path,'Info.plist'),infoPlist(plist.replace(bundlePrefix,bundle),inputs))
}

export async function build(inputs) {
  validate(inputs)
  // Keep generated SDK files out of source watchers and shared folders.
  const stage = await mkdtemp(join(tmpdir(), 'pocketswift-ios-'))
  try {
    const dir = join(stage, 'Sources')
    await mkdir(dir)
    const extension=inputs.some(f=>f.activity==='widget')
    if(extension)await mkdir(join(stage,'ActivitySources'))
    const entries=projectEntries(inputs)
    const redundant=legacyIdentityFiles(inputs)
    const folders=moduleDirectories(inputs)
    if(needsCSQLite(inputs)){
      const system=join(stage,'SystemModules')
      await mkdir(system)
      for(const [name,source] of Object.entries(sqliteSystemFiles))
        await writeFile(join(system,name),source,{flag:'wx'})
    }
    const resources=new Set(inputs.filter(f=>f.module&&!f.name.endsWith('.swift')).map(f=>f.module))
    await Promise.all(
      entries.map(async (f) => {
        if(extension&&f.activity){
          await writeFile(join(stage,'ActivitySources',f.name),f.source,{flag:'wx'})
          if(f.activity==='widget')return
        }
        if(!f.module&&redundant.has(f.name))return
        if(languagePath(f.name) || bundleFile(f.name) && !f.name.startsWith('Assets.xcassets/')) return
        const catalog=f.name.startsWith('Assets.xcassets/')||stringCatalog(f.name)
        const path = modelContents(f.name)?join(stage,'Models',f.name)
          :catalog && f.module ? join(stage,'ResourceCatalogs',f.module,f.name)
          :f.module ? join(stage,'Libraries',folders.get(f.module),f.name)
          :join(catalog ? stage : dir, f.name)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, f.source, {
          flag: 'wx',
          encoding: imageFile(f.name) ? 'base64' : 'utf8',
        })
      }),
    )
    for(const module of [undefined,...resources]){
      if(!assetConflict(inputs,module))continue
      const container=module?join(stage,'ResourceCatalogs',module):stage
      await writeFile(join(container,'NoAssetExtensions'),'')
    }
    // swiftc does not synthesize SwiftPM's module accessor. Package resources
    // live inside the generated app, each in its own private resource bundle.
    for(const name of resources){
      const path=join(stage,'Libraries',folders.get(name),'_Pocket_'+randomUUID().replaceAll('-','')+'.swift')
      await writeFile(path,'import Foundation\nextension Foundation.Bundle {\n'
        +'  static let module = Bundle(url: Bundle.main.bundleURL.appendingPathComponent("Pocket.'+name+'.bundle"))!\n'
        +'}\n',{flag:'wx'})
    }
    if(isolatesApp(inputs))await writeFile(join(stage,'main-actor'),'')
    if(swift6App(inputs))await writeFile(join(stage,'swift6'),'')
    await runNativeCompiler(resolve(compiler),[stage,minimumIOS(inputs)],120000,stage)
    if(extension)await installInfo(join(stage,'Pocket.app'),inputs,bundlePrefix)
    for(const name of resources){
      const dir=join(stage,'Pocket.app','Pocket.'+name+'.bundle')
      await mkdir(dir,{recursive:true})
      await writeFile(join(dir,'Info.plist'),'<plist version="1.0"><dict><key>CFBundlePackageType</key><string>BNDL</string>'
        +'<key>CFBundleDevelopmentRegion</key><string>en</string>'
        +'<key>CFBundleIdentifier</key><string>org.pocketswift.resources.'+name.replaceAll('_','-')+'</string></dict></plist>',{flag:'wx'})
    }
    for (const file of entries) {
      if(bundleFile(file.name) && !file.name.startsWith('Assets.xcassets/')) {
        const dir=file.module?'Pocket.'+file.module+'.bundle':''
        const output=join(stage,'Pocket.app',dir,file.name)
        await mkdir(dirname(output),{recursive:true})
        await writeFile(output,file.source,{flag:'wx',encoding:binaryFile(file.name)?'base64':'utf8'})
        continue
      }
      const lang=languagePath(file.name)
      if(!lang) continue
      const folder=join(stage,'Pocket.app',file.module?'Pocket.'+file.module+'.bundle':'',lang+'.lproj')
      await mkdir(folder,{recursive:true})
      await writeFile(join(folder,file.name.split('/').at(-1)),file.source,{flag:'wx'})
    }
    return stage
  } catch (e) {
    await rm(stage, { recursive: true, force: true })
    throw Error((e.stderr || e.message).replaceAll(stage + '/Sources/', ''))
  }
}

export function nativePreview({ host, origin, port, problem }) {
  const local =
    host === '127.0.0.1' &&
    origin === 'http://127.0.0.1:' + port
  const reason = problem || (local ? undefined : 'Works only when PocketSwift runs on 127.0.0.1.')
  const enabled = !reason
  const foldable = enabled && hasFoldable()
  let busy = false,
    current,
    display,
    compiled,
    warming
  const installed = new Map(),
    settings = new Map()
  async function configure(id, { appearance, size }) {
    if (
      !['light', 'dark'].includes(appearance) ||
      !['small', 'large', 'extra-extra-large', 'accessibility-large'].includes(size)
    )
      return
    const old = settings.get(id)
    if (old?.appearance !== appearance) await sim('ui', id, 'appearance', appearance)
    if (old?.size !== size) await sim('ui', id, 'content_size', size)
    settings.set(id, { appearance, size })
  }
  const shutdownTimers = new Map(),
    appTimers = new Map()
  function cancelIdle(id) {
    clearTimeout(appTimers.get(id))
    clearTimeout(shutdownTimers.get(id))
    appTimers.delete(id)
    shutdownTimers.delete(id)
  }
  function idle(id) {
    cancelIdle(id)
    appTimers.set(
      id,
      setTimeout(() => {
        appTimers.delete(id)
        const app = installed.get(id)
        if (app) sim('terminate', id, app.bundle).catch(() => {})
      }, 20000).unref(),
    )
    shutdownTimers.set(
      id,
      setTimeout(async () => {
        shutdownTimers.delete(id)
        await sim('shutdown', id).catch(() => {})
        installed.delete(id)
      }, 600000).unref(),
    )
  }
  const hashOf = (files) => createHash('sha256').update(JSON.stringify(files)).digest('hex')
  async function prepare(inputs, hash) {
    if (compiled?.hash === hash) return
    const stage = await build(inputs)
    const previous = compiled
    compiled = { hash, stage }
    if (previous) await rm(previous.stage, { recursive: true, force: true })
  }
  // Only Compare requests opt in. Compilation can overlap the WASI compiler.
  // Never install or launch until the browser confirms its first successful commit.
  function prebuild(inputs) {
    if (!enabled || busy || warming) return
    validate(inputs)
    const hash = hashOf(inputs)
    if (compiled?.hash === hash) return
    const job = { hash }
    warming = job
    job.result = prepare(inputs, hash)
      .then(
        () => null,
        (e) => e,
      )
      .finally(() => {
        if (warming === job) warming = null
      })
  }
  async function launch(inputs, kind, preferences, scope, progress = () => {}) {
    if (!enabled || !(['iPhone', 'iPad'].includes(kind) || (foldable && kind === 'Foldable')))
      throw Error('Choose an available simulator.')
    if (busy) throw Error('An iOS build is already in progress.')
    validate(inputs)
    const hash = hashOf(inputs)
    busy = true
    let id
    try {
      const start = performance.now()
      const timings = { compile: 0, boot: 0, install: 0, activate: 0 }
      let building = true
      progress('Preparing iOS')
      const scheduled = warming
      const compileApp = async () => {
        if (scheduled) {
          const error = await scheduled.result
          if (error && scheduled.hash === hash) throw error
        }
        await prepare(inputs, hash)
        timings.compile = Math.round(performance.now() - start)
        building = false
      }
      const boot = async () => {
        // A connected display has already been matched against our own device list.
        // Restarting that app does not need a new simctl process to list all devices.
        const device =
          current?.kind === kind && display?.readyState === 1
            ? { id: current.id, booted: true }
            : await getDevice(kind)
        id = device.id
        cancelIdle(id)
        if (!device.booted) {
          progress('Booting simulator')
          installed.delete(id)
          settings.delete(id)
          const bootStart = performance.now()
          await sim('bootstatus', id, '-b')
          timings.boot = Math.round(performance.now() - bootStart)
        }
        progress('Applying device settings')
        if (preferences) await configure(id, preferences)
        if (building) progress('Compiling for iOS')
      }
      const results = await Promise.allSettled([compileApp(), boot()])
      for (const r of results) if (r.status === 'rejected') throw r.reason
      const built = performance.now()
      const bundle = previewBundle(inputs, scope)
      let app = installed.get(id)
      if (app?.hash !== hash || app.bundle !== bundle) {
        progress('Installing app')
        const path = join(compiled.stage, 'Pocket.app')
        // A cached stage can previously have been installed under a
        // different project scope. Start from the template every time.
        await installInfo(path,inputs,bundle)
        await sim('install', id, path)
        app = { bundle, hash, container: await sim('get_app_container', id, bundle, 'data') }
        timings.install = Math.round(performance.now() - built)
      }
      let pid, input
      try {
        progress('Launching app')
        const launchStart = performance.now()
        ;({ pid, input } = await launchApp(id, app))
        timings.activate = Math.round(performance.now() - launchStart)
        installed.set(id, app)
      } catch (e) {
        if (installed.get(id)?.bundle === bundle) installed.delete(id)
        throw e
      }
      const token = randomUUID()
      const old = current
      old?.input?.close()
      current = {
        token,
        id,
        kind,
        pid,
        bundle,
        input,
        cold: timings.boot > 0,
        folded: preferences?.folded === true,
      }
      if (old?.id === id && old.bundle !== bundle) sim('terminate', id, old.bundle).catch(() => {})
      display?.close(1000, 'Simulator opened in another preview')
      if (old && old.id !== id) idle(old.id)
      idle(id)
      return {
        token,
        timings,
        canInsert: !!input,
        buildMs: Math.round(built - start),
        launchMs: Math.round(performance.now() - built),
      }
    } finally {
      if (id && (current?.id !== id || !display)) idle(id)
      busy = false
    }
  }
  function attach(server) {
    if (!enabled) return
    const sockets = new WebSocketServer({
      noServer: true,
      maxPayload: 2048,
      perMessageDeflate: false,
    })
    server.on('upgrade', (req, socket, head) => {
      if (
        !current?.token ||
        req.url !== '/stream/' + current.token ||
        req.headers.host !== new URL(origin).host ||
        req.headers.origin !== origin ||
        req.socket.remoteAddress !== '127.0.0.1'
      ) {
        return socket.destroy()
      }
      const { id, kind, folded, cold, pid, input } = current
      sockets.handleUpgrade(req, socket, head, (ws) => {
        current.token = null
        display = ws
        cancelIdle(id)
        const probe = setInterval(() => {
          if (busy || display !== ws || !Number.isInteger(pid) || pid <= 0) return
          try {
            process.kill(pid, 0)
          } catch {
            ws.close(1011, 'The iOS app exited. Check its simulator crash log.')
          }
        }, 1500).unref()
        ws.once('close', () => {
          clearInterval(probe)
          input?.close()
          if (display === ws) {
            display = null
            if (current?.id === id && !busy) idle(id)
          }
        })
        ws.on('error', () => ws.terminate())
        openDisplay(
          ws,
          id,
          (m) => configure(id, m),
          kind === 'Foldable' ? { folded, cold } : null,
          input,
        ).catch((e) => {
          ws.send(JSON.stringify({ error: e.message }))
          ws.close(1011, 'Simulator unavailable')
        })
      })
    })
    const exit = async () => {
      display?.terminate()
      await current?.input?.close()
      for (const id of installed.keys()) cancelIdle(id)
      await Promise.allSettled([...installed].map(([id, app]) => sim('terminate', id, app.bundle)))
      if (warming) await warming.result
      await clearMovies()
      if (compiled) await rm(compiled.stage, { recursive: true, force: true }).catch(() => {})
      process.exit()
    }
    process.once('SIGTERM', exit)
    process.once('SIGINT', exit)
  }
  return { launch, prebuild, enabled, reason, foldable, attach }
}
