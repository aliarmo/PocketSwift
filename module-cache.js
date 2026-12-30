// A cached library is a pair produced by the local WASI swiftc in a private
// build directory. Nothing in an imported archive can supply compiled code.
// Keep a small in-process LRU so editing one app view can reuse its packages.
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { swiftCode } from './web/lex.js'

// Read the sources *after* compatibility imports, bundle accessors and
// framework overlays have been added. The same edges drive the in-memory
// keys and the host compiler. Never accept a plan from an imported project.
export function dependencyPlan(modules, sources) {
  const edges=new Map()
  let ordered=false
  for(const name of modules.keys()){
    if(name!=='_NumericsShims'&&!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name))throw Error('Invalid library name')
    const inputs=sources.get(name)
    if(!inputs?.length)throw Error('Missing Swift sources for '+name)
    const dependencies=new Set()
    for(const [,source] of inputs){
      const code=swiftCode(source)
      for(const match of code.matchAll(/\bimport\s+(?:(?:class|struct|enum|protocol|func|var|let|typealias)\s+)?\x60?([A-Za-z_]\w*)/g)){
        const dep=match[1]
        if(!modules.has(dep)||dep===name)continue
        if(!edges.has(dep))ordered=true
        else dependencies.add(dep)
      }
      // An unresolved canImport may observe any preceding module, including
      // a conditional import for which there is no direct dependency.
      if(/\bcanImport\s*\(/.test(code))ordered=true
    }
    edges.set(name,[...dependencies].sort())
  }
  if(ordered){
    let last
    for(const name of edges.keys()){
      edges.set(name,last?[last]:[])
      last=name
    }
  }
  return edges
}

export class CompiledModules {
  #entries = new Map()
  #bytes = 0
  #hits = 0
  #builds = 0
  constructor(maxBytes = 64 * 1024 * 1024, maxCount = 32) {
    this.maxBytes = maxBytes
    this.maxCount = maxCount
  }

  get stats() {
    return { count: this.#entries.size, bytes: this.#bytes, hits: this.#hits, builds: this.#builds }
  }

  // Hash the translated inputs, including synthesized bundle accessors and
  // compatibility overlays. Each direct dependency key already includes
  // its transitive inputs. An unrelated edit can leave sibling modules hot.
  async stage(dir, modules, sources, bridge, fastLibraries=new Set()) {
    if (!modules.size) return
    const root = join(dir, 'Modules')
    await rm(root, { recursive: true, force: true })
    await mkdir(root)
    const plan=dependencyPlan(modules,sources)
    const keys=new Map()
    const lines=[]
    const jobs = []
    for (const [name,dependencies] of plan) {
      lines.push([name,...dependencies].join(' '))
      const files = sources.get(name)
      const input=createHash('sha256').update(bridge)
      for(const dep of dependencies)input.update(keys.get(dep))
      input.update(JSON.stringify([name, fastLibraries.has(name), files.sort(([a],[b]) => a<b ? -1 : a>b ? 1 : 0)]))
      const key = input.digest('hex')
      keys.set(name,key)
      const pair = this.#entries.get(key)
      const path = join(root, name)
      jobs.push({ key, path, pair })
      if (!pair) continue
      this.#entries.delete(key)
      this.#entries.set(key, pair)
      await Promise.all([
        writeFile(path + '.swiftmodule', pair.swiftmodule),
        writeFile(path + '.o', pair.object),
        writeFile(path + '.cached', pair.bridge),
      ])
    }
    await writeFile(join(root,'plan'),lines.join('\n')+'\n')
    return async () => {
      // The shell checks the actual bridge fingerprint (including swiftc
      // version) before reuse and stamps each successful compilation.
      for (const {key, path, pair} of jobs) {
        const stamp = await readFile(path + '.bridge', 'utf8').catch(() => '')
        if (!/^[a-f0-9]{64}$/.test(stamp)) continue
        if (pair?.bridge === stamp) {
          this.#hits++
          continue
        }
        this.#builds++
        const size = (await stat(path + '.o')).size + (await stat(path + '.swiftmodule')).size
        if (size > this.maxBytes || !this.maxCount) continue
        const [object, swiftmodule] = await Promise.all([
          readFile(path + '.o'), readFile(path + '.swiftmodule')
        ])
        const drop = k => {
          this.#bytes -= this.#entries.get(k).size
          this.#entries.delete(k)
        }
        if (this.#entries.has(key)) drop(key)
        while (this.#entries.size >= this.maxCount || this.#bytes + size > this.maxBytes) {
          drop(this.#entries.keys().next().value)
        }
        this.#entries.set(key, { object, swiftmodule, size, bridge:stamp })
        this.#bytes += size
      }
    }
  }
}
