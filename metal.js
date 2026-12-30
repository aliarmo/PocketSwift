import { readFile } from 'node:fs/promises'

// Precompile bounded stitchable expressions. The actual Metal files still go
// to Xcode and native previews verbatim. Unsupported entries remain diagnostic.
export async function colorEffects(files) {
  const sources = files.filter((f) => f.name.endsWith('.metal'))
  if (!sources.length) return '[:]'
  const { instance } = await WebAssembly.instantiate(await readFile('dist/host.wasm'))
  const host = instance.exports
  const effects = new Map()
  for (const file of sources) {
    const source = file.source.replace(/\0|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ')
    // Only include directly invoked arithmetic helpers. The Rust translator
    // validates types, calls and every expression, and forbids recursion.
    const helpers=new Map()
    for(const [,type,name,args,body] of source.matchAll(/(?:^|[;}\n])\s*(?:inline\s+)?((?:half|float)[234]?)\s+(\w+)\s*\(([^()]*)\)\s*\{([^{}]*)\}/g)){
      helpers.set(name,type+' '+name+' '+args.trim().replace(/\s+/g,' ')+'\n'+body)
    }
    const functions =
      /\[\[\s*stitchable\s*\]\]\s*((?:half|float)[24])\s+([a-zA-Z_]\w*)\s*\(([^()]*)\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g
    for (const [, resultType, name, args, raw] of source.matchAll(functions)) {
      // Lower a single conditional assignment into a bounded expression.
      // The Rust parser still validates the complete expression and all names.
      const body=raw.replace(/\bif\s*\(([^;{}]+)\)\s*\{\s*([a-zA-Z_]\w*)\s*([+\-*/]?)=\s*([^;{}]+);\s*\}/g,
        (_,condition,target,operator,rhs)=>target+'=('+condition+')?('+(operator?target+operator+'('+rhs+')':rhs)+'):'+target+';')
      const calls=new Set([...body.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)].map(m=>m[1]))
      const mode=resultType.endsWith('2')?'@distortion ':''
      const bytes = Buffer.from([mode+args.trim().replace(/\s+/g, ' ') + '\n' + body,
        ...[...calls].filter(id=>helpers.has(id)).map(id=>helpers.get(id))].join('\0'))
      const ptr = host.metal_source(bytes.length)
      if (!ptr) throw Error('Color effect exceeds 16 KiB: ' + name)
      new Uint8Array(host.memory.buffer, ptr, bytes.length).set(bytes)
      const size = host.metal_translate()
      const result = Buffer.from(host.memory.buffer, host.metal_result(), Math.abs(size)).toString(
        'utf8',
      )
      if (effects.has(name)) throw Error('Duplicate color effect: ' + name)
      effects.set(name, size < 0 ? '!' + result : result)
    }
  }
  return effects.size
    ? '[' +
        [...effects]
          .map(([key, value]) => JSON.stringify(key) + ':' + JSON.stringify(value))
          .join(',') +
        ']'
    : '[:]'
}
