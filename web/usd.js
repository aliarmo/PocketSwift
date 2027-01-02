// USDZ models: a stored ZIP whose first file is a binary USD layer. Reads what
// SceneKit shows of a model: nodes, polygon meshes, UsdPreviewSurface materials
// and their images, skeletons and their animations. The layer format follows
// three.js USDCParser (MIT, see notices/three.txt).
import { unzipSync } from 'fflate'

const text = new TextDecoder()

function lz4(input, at, end, output, to) {
  const size = (n) => {
    if (n === 15) for (let b = 255; b === 255; n += b) b = input[at++]
    return n
  }
  while (at < end) {
    const token = input[at++]
    const literals = size(token >> 4)
    output.set(input.subarray(at, at + literals), to)
    at += literals
    to += literals
    if (at >= end) break
    const back = input[at] | (input[at + 1] << 8)
    at += 2
    const length = size(token & 15) + 4
    if (!back || back > to) throw Error('damaged data')
    for (let i = 0; i < length; i++, to++) output[to] = output[to - back]
  }
}
function inflate(input, size) {
  if (size > 256 * 1024 * 1024) throw Error('the layer is too large')
  const output = new Uint8Array(size), chunks = input[0]
  if (!chunks) lz4(input, 1, input.length, output, 0)
  const view = new DataView(input.buffer, input.byteOffset)
  for (let i = 0, at = 1 + chunks * 4; i < chunks; i++) {
    const end = at + view.getUint32(1 + i * 4, true)
    lz4(input, at, end, output, i * 65536)
    at = end
  }
  return output
}
// Differences between neighbours, each in 0, 1, 2 or 4 bytes.
function integers(input, count) {
  const codes = (count * 2 + 7) >> 3
  const data = inflate(input, 4 + codes + count * 4), view = new DataView(data.buffer)
  const common = view.getInt32(0, true), result = new Int32Array(count)
  for (let i = 0, at = 4 + codes, value = 0; i < count; i++) {
    const code = (data[4 + (i >> 2)] >> ((i & 3) * 2)) & 3
    value += code === 0 ? common : code === 1 ? view.getInt8(at) : code === 2 ? view.getInt16(at, true) : view.getInt32(at, true)
    at += [0, 1, 2, 4][code]
    result[i] = value
  }
  return result
}
function half(h) {
  const e = (h >> 10) & 31, f = h & 1023
  return (h >> 15 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024))
}

// Value types by number: how to read one component, its bytes, and how many.
const scalars = {
  1: ['getUint8', 1, 1], 2: ['getUint8', 1, 1], 3: ['getInt32', 4, 1], 4: ['getUint32', 4, 1],
  7: ['half', 2, 1], 8: ['getFloat32', 4, 1], 9: ['getFloat64', 8, 1], 15: ['getFloat64', 8, 16],
  16: ['getFloat64', 8, 4], 17: ['getFloat32', 4, 4], 18: ['half', 2, 4],
  19: ['getFloat64', 8, 2], 20: ['getFloat32', 4, 2], 21: ['half', 2, 2], 22: ['getInt32', 4, 2],
  23: ['getFloat64', 8, 3], 24: ['getFloat32', 4, 3], 25: ['half', 2, 3], 26: ['getInt32', 4, 3],
  27: ['getFloat64', 8, 4], 28: ['getFloat32', 4, 4], 29: ['half', 2, 4], 30: ['getInt32', 4, 4],
}

// Returns field(path, name), which reads one value of the layer on demand. Time
// samples give the first, or with `all` a list of [time, value].
function layer(bytes) {
  if (text.decode(bytes.subarray(0, 8)) !== 'PXR-USDC')
    throw Error('only binary USD layers are supported. Export it again as USDZ, for example from Blender')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const minor = bytes[9]
  if (bytes[8] || minor < 4) throw Error('the USD version is too old')
  let at = 0
  const u32 = () => view.getUint32((at += 4) - 4, true)
  const u64 = () => u32() + u32() * 2 ** 32
  const block = (size = u64()) => bytes.subarray(at, (at += size))
  const ints = (count) => integers(block(), count)
  at = 16
  at = u64()
  const sections = new Map()
  for (let n = u64(); n > 0; n--) sections.set(text.decode(block(16)).replace(/\0.*/s, ''), [u64(), u64()][0])
  const open = (name) => {
    if (!sections.has(name)) throw Error('damaged data')
    at = sections.get(name)
    return u64()
  }
  open('TOKENS')
  const length = u64()
  const tokens = text.decode(inflate(block(), length)).split('\0')
  const strings = Array.from({ length: open('STRINGS') }, u32)
  const count = open('FIELDS')
  const names = ints(count)
  const values = new DataView(inflate(block(), count * 8).buffer)
  const sets = ints(open('FIELDSETS'))
  open('PATHS')
  const total = u64()
  const [places, elements, jumps] = [ints(total), ints(total), ints(total)]
  const paths = []
  const pending = total ? [[0, '']] : []
  while (pending.length) {
    let [i, parent] = pending.pop()
    for (;; i++) {
      const name = tokens[Math.abs(elements[i])]
      const path = !parent ? '/' : elements[i] < 0 ? parent + '.' + name : (parent === '/' ? '' : parent) + '/' + name
      paths[places[i]] = path
      // -1: a child follows. -2: neither. 0: a sibling follows. Above: both.
      if (jumps[i] > 0) pending.push([i + jumps[i], parent || '/'])
      if (jumps[i] === -2) break
      if (jumps[i] !== 0) parent = path
    }
  }
  const specs = new Map()
  const entries = open('SPECS')
  const [owners, starts] = [ints(entries), ints(entries)]
  for (let i = 0; i < entries; i++) specs.set(paths[owners[i]], starts[i])

  function read(low, high, all) {
    const type = (high >>> 16) & 255, array = high >>> 31, known = scalars[type]
    if ((high >>> 30) & 1) {
      if (type === 11 || type === 12) return tokens[low]
      if (type === 10) return tokens[strings[low]]
      const bits = new DataView(new ArrayBuffer(4))
      bits.setUint32(0, low, true)
      if (type === 8 || type === 9) return bits.getFloat32(0, true)
      if (type === 7) return half(low & 65535)
      if (type === 3) return low | 0
      if (type === 21) return [half(low & 65535), half(low >>> 16)]
      const small = (n) => Array.from({ length: n }, (_, i) => bits.getInt8(i))
      if (type === 15) return small(4).flatMap((v, i) => [0, 1, 2, 3].map((j) => (i === j ? v : 0)))
      return known?.[2] > 1 ? small(known[2]) : low
    }
    at = low + (high & 65535) * 2 ** 32
    if (array && !at) return []
    if (type === 46) {
      const from = at
      at = from + u64()
      const times = [u32(), u32()], list = at
      at = list + u64()
      const count = u64(), first = at
      const sample = (i) => ((at = first + i * 8), read(u32(), u32()))
      if (!all) return count ? sample(0) : undefined
      return [...read(...times)].slice(0, count).map((time, i) => [time, sample(i)])
    }
    if (type === 48) return Array.from({ length: u64() }, () => view.getFloat64((at += 8) - 8, true))
    if (type === 34) { // A list of paths, whichever way it is combined.
      const flags = bytes[at++]
      for (const bit of [2, 4, 32, 64]) {
        const list = flags & bit ? Array.from({ length: u64() }, () => paths[u32()]) : []
        if (list.length) return list
      }
      return []
    }
    if (type === 41) return Array.from({ length: u64() }, () => tokens[u32()])
    if (array && (type === 11 || type === 12)) return Array.from({ length: minor < 7 ? u32() : u64() }, () => tokens[u32()])
    if (!known) return
    const [method, width, size] = known
    const n = array ? (minor < 7 ? u32() : u64()) : 1
    if (array && (high >>> 29) & 1) {
      if (type === 3 || type === 4) return ints(n)
      const code = bytes[at++]
      if (code === 105) return Float64Array.from(ints(n))
      const table = Array.from({ length: u32() }, () => (at += width, method === 'half' ? half(view.getUint16(at - width, true)) : view[method](at - width, true)))
      return Float64Array.from(ints(n), (i) => table[i])
    }
    if (at + n * size * width > bytes.length) throw Error('damaged data')
    const result = new Float64Array(n * size)
    for (let i = 0; i < result.length; i++, at += width)
      result[i] = method === 'half' ? half(view.getUint16(at, true)) : view[method](at, true)
    return n === 1 && size === 1 && !array ? result[0] : result
  }
  return (path, name, all) => {
    if (!specs.has(path)) return
    for (let i = specs.get(path); sets[i] >= 0; i++)
      if (tokens[names[sets[i]]] === name) return read(values.getUint32(sets[i] * 8, true), values.getUint32(sets[i] * 8 + 4, true), all)
  }
}

// Column-major matrices.
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const product = (a, b) => identity.map((_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)] * b[(i & 12) + k], 0))
function turn(axis, degrees) {
  const m = [...identity], a = (axis + 1) % 3, b = (axis + 2) % 3
  const c = Math.cos((degrees * Math.PI) / 180), s = Math.sin((degrees * Math.PI) / 180)
  m[a * 5] = m[b * 5] = c
  m[a * 4 + b] = s
  m[b * 4 + a] = -s
  return m
}
// Of a matrix whose last row is 0 0 0 1.
function inverse(m) {
  const at = (column, row) => m[column * 4 + row], result = [...identity]
  const minor = (c, r) => at((c + 1) % 3, (r + 1) % 3) * at((c + 2) % 3, (r + 2) % 3) - at((c + 1) % 3, (r + 2) % 3) * at((c + 2) % 3, (r + 1) % 3)
  const size = at(0, 0) * minor(0, 0) + at(0, 1) * minor(0, 1) + at(0, 2) * minor(0, 2)
  if (!size) throw Error('damaged data')
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) result[c * 4 + r] = minor(r, c) / size
  for (let r = 0; r < 3; r++) result[12 + r] = -(result[r] * m[12] + result[4 + r] * m[13] + result[8 + r] * m[14])
  return result
}
function operation(kind, v, inverse) {
  const sign = inverse ? -1 : 1
  if (kind === 'translate') return [...identity.slice(0, 12), v[0] * sign, v[1] * sign, v[2] * sign, 1]
  if (kind === 'scale') return identity.map((one, i) => (one && i < 15 ? v[i / 5] ** sign : one))
  if (kind === 'transform' && !inverse) return [...v]
  if (kind === 'orient') {
    const [x, y, z, w] = [v[0] * sign, v[1] * sign, v[2] * sign, v[3]]
    return [
      1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
      2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
      2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1,
    ]
  }
  const order = /^rotate([XYZ]+)$/.exec(kind)?.[1]
  if (!order) throw Error('the transform ' + kind + ' is not supported')
  // rotateXYZ turns around x first, so its matrix comes last.
  const turns = [...order].map((letter) => 'XYZ'.indexOf(letter)).map((i) => turn(i, (v.length ? v[i] : v) * sign))
  return (inverse ? turns : turns.reverse()).reduce(product)
}
// Position, Euler angles and scale as an SCNNode holds them.
function split(m) {
  const size = [0, 4, 8].map((i) => Math.hypot(m[i], m[i + 1], m[i + 2]))
  const mirrored = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]) < 0
  if (mirrored) size[0] = -size[0]
  const r = (column, row) => m[column * 4 + row] / (size[column] || 1)
  const y = Math.asin(Math.max(-1, Math.min(1, -r(0, 2))))
  const flat = Math.abs(r(0, 2)) > 0.999999
  const x = flat ? Math.atan2(-r(2, 1), r(1, 1)) : Math.atan2(r(1, 2), r(2, 2))
  return [m[12], m[13], m[14], x, y, flat ? 0 : Math.atan2(r(0, 1), r(0, 0)), ...size]
}

// Triangles of some faces, with corners merged where all their values agree.
function build(faces, { points, counts, corners, offsets, normals, uvs, skin, mirrored }) {
  const bones = uvs ? 8 : 6, stride = bones + (skin ? 8 : 0), data = [], index = []
  const first = new Int32Array(points.length / 3).fill(-1), next = []
  const row = new Float32Array(stride)
  function vertex(face, corner) {
    const point = corners[corner]
    for (let k = 0; k < 3; k++) row[k] = points[point * 3 + k]
    const n = normals.at(face, corner, point) * 3
    for (let k = 0; k < 3; k++) row[3 + k] = normals.values[n + k]
    if (uvs) {
      const t = uvs.at(face, corner, point) * 2
      row[6] = uvs.values[t]
      row[7] = 1 - uvs.values[t + 1] // SceneKit counts from the top.
    }
    if (skin) for (let k = 0; k < 8; k++) row[bones + k] = skin.values[point * 8 + k]
    let found = first[point]
    while (found >= 0 && !row.every((v, k) => data[found * stride + k] === v)) found = next[found]
    if (found >= 0) return found
    found = next.length
    next.push(first[point])
    first[point] = found
    for (const v of row) data.push(v)
    return found
  }
  for (const face of faces) {
    const start = offsets[face], a = vertex(face, start)
    for (let i = 1; i < counts[face] - 1; i++) {
      const b = vertex(face, start + i), c = vertex(face, start + i + 1)
      index.push(a, mirrored ? c : b, mirrored ? b : c)
    }
  }
  if (!data.every(Number.isFinite)) throw Error('damaged data')
  return { data: Float32Array.from(data), index: Uint32Array.from(index), stride, layout: (uvs ? 2 : 0) + (skin ? 4 : 0) }
}
function smooth({ points, counts, corners, offsets, mirrored }) {
  const n = new Float64Array(points.length)
  counts.forEach((size, face) => {
    for (let i = 1; i < size - 1; i++) {
      const [a, b, c] = [0, i, i + 1].map((k) => corners[offsets[face] + k] * 3)
      const u = [0, 1, 2].map((k) => points[b + k] - points[a + k]), v = [0, 1, 2].map((k) => points[c + k] - points[a + k])
      for (let k = 0; k < 3; k++) {
        const area = (u[(k + 1) % 3] * v[(k + 2) % 3] - u[(k + 2) % 3] * v[(k + 1) % 3]) * (mirrored ? -1 : 1)
        for (const p of [a, b, c]) n[p + k] += area
      }
    }
  })
  for (let i = 0; i < n.length; i += 3) {
    const size = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1
    for (let k = 0; k < 3; k++) n[i + k] /= size
  }
  return { values: n, at: (face, corner, point) => point }
}

export function readModel(archive) {
  const files = unzipSync(archive)
  const root = Object.keys(files)[0]
  const field = layer(files[root] ?? new Uint8Array())
  const children = (path) => field(path, 'primChildren') ?? []
  const join = (path, name) => (path === '/' ? '' : path) + '/' + name
  const value = (path, name) => field(path + '.' + name, 'default') ?? field(path + '.' + name, 'timeSamples')
  const nodes = [], meshes = [], materials = [], known = new Map()
  const skeletons = new Map(), skins = [], clips = []

  // Follow a connection through node graphs to the shader that computes it.
  function source(path, name) {
    for (let i = 0; i < 8; i++) {
      const target = field(path + '.' + name, 'connectionPaths')?.[0]
      if (!target) return
      const dot = target.lastIndexOf('.')
      path = target.slice(0, dot)
      name = target.slice(dot + 1)
      if (field(path, 'typeName') === 'Shader') return path
    }
  }
  function material(path) {
    if (known.has(path)) return known.get(path)
    const surface = path && source(path, 'outputs:surface')
    const input = (name, fallback) => {
      const from = surface && source(surface, 'inputs:' + name)
      if (!from || value(from, 'info:id') !== 'UsdUVTexture') return { value: (surface && value(surface, 'inputs:' + name)) ?? fallback }
      const file = value(from, 'inputs:file')?.replace(/^\.\//, '')
      const wrap = (axis) => ({ clamp: 1, repeat: 2, black: 3, mirror: 4 })[value(from, 'inputs:wrap' + axis)] ?? 2
      return { value: fallback, file: Object.hasOwn(files, file) ? file : undefined, wrap: [wrap('S'), wrap('T')] }
    }
    const [color, emission, normal] = [input('diffuseColor', [0.18, 0.18, 0.18]), input('emissiveColor', [0, 0, 0]), input('normal')]
    materials.push({
      name: path?.split('/').at(-1) ?? '', color, emission, normal,
      roughness: input('roughness', 0.5).value, metalness: input('metallic', 0).value, opacity: input('opacity', 1).value,
    })
    known.set(path, materials.length - 1)
    return materials.length - 1
  }

  // Four bones and four weights per point, in the order of the skeleton.
  function skinning(path, count, skeleton) {
    const bones = value(path, 'primvars:skel:jointIndices'), weights = value(path, 'primvars:skel:jointWeights')
    const names = value(path, 'skel:joints') ?? value(skeleton, 'joints')
    if (!bones?.length || bones.length !== weights?.length || !names) return
    const rigid = field(path + '.primvars:skel:jointIndices', 'interpolation') === 'constant'
    const size = bones.length / (rigid ? 1 : count)
    if (!Number.isInteger(size) || bones.some((bone) => !(bone >= 0 && bone < names.length))) throw Error('damaged data')
    const values = new Float32Array(count * 8)
    for (let point = 0; point < count; point++) {
      const from = rigid ? 0 : point * size
      const best = Array.from({ length: size }, (_, i) => [weights[from + i], bones[from + i]]).sort((a, b) => b[0] - a[0]).slice(0, 4)
      const total = best.reduce((sum, [weight]) => sum + weight, 0) || 1
      best.forEach(([weight, bone], k) => {
        values[point * 8 + k] = bone
        values[point * 8 + 4 + k] = weight / total
      })
    }
    return { values, names, place: value(path, 'primvars:skel:geomBindTransform') ?? identity }
  }
  // A skeleton is a node with its bones below it.
  function bones(path, node) {
    const names = value(path, 'joints') ?? [], bind = value(path, 'bindTransforms') ?? [], rest = value(path, 'restTransforms') ?? []
    if (bind.length !== names.length * 16) throw Error('damaged data')
    const places = names.map((name, i) => {
      const parent = names.indexOf(name.slice(0, Math.max(0, name.lastIndexOf('/'))))
      const own = (list, j) => [...list.slice(j * 16, j * 16 + 16)]
      const local = rest.length ? own(rest, i) : parent < 0 ? own(bind, i) : product(inverse(own(bind, parent)), own(bind, i))
      if (parent >= i) throw Error('damaged data')
      nodes.push({ parent: parent < 0 ? node : node + 1 + parent, name: name.split('/').at(-1), hidden: 0, place: split(local), mesh: -1 })
      return inverse(own(bind, i))
    })
    skeletons.set(path, { node, names, places })
  }
  function clip(path, node) {
    const joints = value(path, 'joints')
    if (!joints?.length) return
    const rate = field('/', 'timeCodesPerSecond') ?? field('/', 'framesPerSecond') ?? 24
    const channel = (name, size) => {
      const list = field(path + '.' + name, 'timeSamples', true) ?? [[0, value(path, name)]]
      return list.filter(([, values]) => values?.length === joints.length * size)
    }
    const tracks = [channel('translations', 3), channel('rotations', 4), channel('scales', 3)]
    const times = tracks.filter((list) => list.length > 1).flatMap((list) => [list[0][0], list.at(-1)[0]])
    const start = times.length ? Math.min(...times) : 0
    clips.push({
      node, name: path, joints: joints.map((name) => name.split('/').at(-1)),
      duration: times.length ? (Math.max(...times) - start) / rate : 0,
      tracks: tracks.map((list) => list.map(([time, values]) => [(time - start) / rate, values])),
    })
  }

  function mesh(path, bound, skeleton) {
    const points = value(path, 'points'), counts = value(path, 'faceVertexCounts'), corners = value(path, 'faceVertexIndices')
    if (!points?.length || !counts?.length || !corners?.length) return -1
    let sum = 0
    const offsets = Int32Array.from(counts, (n) => (sum += n) - n)
    if (sum > corners.length || corners.some((i) => i < 0 || i * 3 >= points.length)) throw Error('damaged data')
    const shape = { points, counts, corners, offsets, mirrored: value(path, 'orientation') === 'leftHanded' }
    const attribute = (name) => {
      const values = value(path, name), order = value(path, name + ':indices')
      if (!values?.length) return
      const by = { constant: () => 0, uniform: (face) => face, faceVarying: (face, corner) => corner }[field(path + '.' + name, 'interpolation')] ?? ((face, corner, point) => point)
      return { values, at: order?.length ? (...place) => order[by(...place)] : by }
    }
    const coordinates = (field(path, 'properties') ?? []).find((name) => name.startsWith('primvars:') && /^(?:texCoord2|float2)/.test(field(path + '.' + name, 'typeName') ?? ''))
    shape.normals = attribute('primvars:normals') ?? attribute('normals') ?? smooth(shape)
    shape.uvs = attribute('primvars:st') ?? (coordinates && attribute(coordinates))
    shape.skin = skeleton && skinning(path, points.length / 3, skeleton)
    if (shape.skin) skins.push({ node: nodes.length + 1, mesh: meshes.length, skeleton, ...shape.skin })
    const rest = new Set(counts.keys()), parts = []
    for (const name of children(path)) {
      const subset = join(path, name)
      if (field(subset, 'typeName') !== 'GeomSubset') continue
      const faces = [...(value(subset, 'indices') ?? [])].filter((face) => rest.delete(face))
      if (faces.length) parts.push({ ...build(faces, shape), material: material(field(subset + '.material:binding', 'targetPaths')?.[0] ?? bound) })
    }
    if (rest.size) parts.unshift({ ...build(rest, shape), material: material(bound) })
    meshes.push({ name: path.split('/').at(-1), twoSided: value(path, 'doubleSided') ? 1 : 0, parts })
    return meshes.length - 1
  }

  function visit(path, parent, bound, rig, motion) {
    for (const name of children(path)) {
      const child = join(path, name), type = field(child, 'typeName')
      if (field(child, 'specifier') || field(child, 'active') === 0 || ['Material', 'Shader', 'GeomSubset', 'NodeGraph', 'SkelAnimation'].includes(type)) continue
      if (nodes.length >= 4096) throw Error('it has more than 4,096 nodes')
      const binding = field(child + '.material:binding', 'targetPaths')?.[0] ?? bound
      const skeleton = field(child + '.skel:skeleton', 'targetPaths')?.[0] ?? rig
      const animation = field(child + '.skel:animationSource', 'targetPaths')?.[0] ?? motion
      let matrix = identity
      for (const entry of value(child, 'xformOpOrder') ?? []) {
        const inverse = entry.startsWith('!invert!'), op = entry.replace('!invert!', '')
        const amount = value(child, op)
        if (amount !== undefined) matrix = product(matrix, operation(op.split(':')[1], amount, inverse))
      }
      const hidden = value(child, 'visibility') === 'invisible' || ['guide', 'proxy'].includes(value(child, 'purpose'))
      nodes.push({ parent, name, hidden: hidden ? 1 : 0, place: split(matrix), mesh: type === 'Mesh' ? mesh(child, binding, skeleton) : -1 })
      const node = nodes.length
      if (type === 'Skeleton') {
        bones(child, node)
        if (animation) clip(animation, node)
      }
      visit(child, node, binding, skeleton, animation)
    }
  }
  visit('/', 0)
  if (!meshes.length && !clips.length) throw Error('it has no polygon mesh')
  for (const skin of skins) {
    const rig = skeletons.get(skin.skeleton)
    if (!rig) throw Error('its skeleton is missing')
    const order = Array.from(skin.names, (name) => rig.names.indexOf(name))
    if (order.includes(-1)) throw Error('damaged data')
    skin.rig = rig.node
    skin.bones = order.map((i) => rig.node + 1 + i)
    // From the mesh's own space to that of each bone.
    const binds = Float32Array.from(order.flatMap((i) => product(rig.places[i], skin.place)))
    for (const part of meshes[skin.mesh].parts) part.binds = binds
  }
  return { nodes, meshes, materials, files, skins, clips }
}

// What the Swift side needs to build SCNNodes. Meshes and images stay here.
export function modelOutline({ nodes, meshes, materials, skins, clips }) {
  const row = (...fields) => fields.flat().join('\t')
  // File colors are linear RGB, UIColor is not.
  const shade = ({ value }) => [...value].slice(0, 3).map((v) => Math.max(0, v) ** (1 / 2.2))
  const image = ({ file, wrap = [1, 1] }) => [file ?? '', ...wrap]
  return [
    ...materials.map((m) => row('material', m.name, shade(m.color), shade(m.emission), m.roughness, m.metalness, m.opacity, image(m.color), image(m.normal), image(m.emission))),
    ...meshes.map((m) => row('mesh', m.name, m.twoSided, m.parts.map((part) => part.material))),
    ...nodes.map((n) => row('node', n.name, n.parent, n.hidden, n.place, n.mesh)),
    ...skins.map((s) => row('skin', s.node, s.rig, s.bones)),
    ...clips.map((c) => row('clip', c.node, c.name, c.duration, c.joints)),
  ].join('\n')
}
