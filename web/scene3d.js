import { host, upload, program, dimensions } from './host.js'
const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
uniform mat4 model;
uniform vec3 eye;
uniform vec2 scale;
out vec3 n;
out vec3 p;
void main() {
  p = (model * vec4(point,1.)).xyz - eye;
  n = normalize(transpose(inverse(mat3(model))) * normal);
  gl_Position=vec4(p.xy*scale,-p.z*1.0002-0.020002,-p.z);
}`
const fragment = `#version 300 es
precision highp float;
uniform vec4 tint;
uniform vec4 specular;
uniform vec4 emission;
uniform vec3 ambient;
uniform vec4 source[4];
uniform vec3 radiance[4];
uniform vec4 spot[4];
uniform vec4 inner;
uniform int count;
uniform bool twoSided;
uniform vec3 eye;
in vec3 n;
in vec3 p;
out vec4 pixel;
void main(){
  vec3 N = normalize(n);
  vec3 V = normalize(-p);
  if(twoSided && dot(N,V)<0.) N=-N;
  vec3 result = emission.rgb;
  if(emission.w==0.){
    result += tint.rgb;
  }else{
    result += ambient*tint.rgb;
    for(int i=0; i<count; ++i){
      vec3 L = normalize(source[i].xyz-source[i].w*(p+eye));
      vec3 light = radiance[i];
      if(spot[i].w>=-1.) light*=smoothstep(spot[i].w,inner[i],dot(L,spot[i].xyz));
      float diffuse = max(dot(N,L),0.);
      result += light * tint.rgb * diffuse;
      if(emission.w>1. && diffuse>0. && any(greaterThan(specular.rgb,vec3(0.)))){
        float h=emission.w==3.?dot(reflect(-L,N),V):dot(N,normalize(L+V));
        result += light * specular.rgb * (.4*pow(max(h,0.),specular.w));
      }
    }
  }
  pixel = vec4(pow(max(result,vec3(0.)),vec3(1./2.2)),tint.a);
}`

// The renderer works in linear RGB. Convert the material once per scene
// update. Geometry, light directions and positions can then animate in place.
function linear(values, start = 0) {
  const rgb = new Float32Array(4)
  for (let c = 0; c < 3; c++) rgb[c] = Math.pow(Math.max(0, values[start + c]), 2.2)
  rgb[3] = values[start + 3]
  return rgb
}
function lighting(records, automatic) {
  const lights = []
  const ambient = new Float32Array(3)
  const source = new Float32Array(16)
  const spot = new Float32Array(16)
  const inner = new Float32Array(4)
  const radiance = new Float32Array(12)
  for (let i = 0; i < records.length; i += 9) {
    const index = records[i] * 16,
      kind = records[i + 1]
    const color = linear(records, i + 2)
    const power = Math.max(0, records[i + 6] / 1000)
    if (kind === 1) {
      for (let c = 0; c < 3; c++) ambient[c] += color[c] * power
    } else if (lights.length < 4) {
      const j = lights.length
      for (let c = 0; c < 3; c++) radiance[j * 3 + c] = color[c] * power
      spot[4 * j + 3] = kind === 3 ? Math.cos((records[i + 8] * Math.PI) / 360) : -2
      inner[j] = Math.max(spot[4 * j + 3] + 0.0001, Math.cos((records[i + 7] * Math.PI) / 360))
      lights.push({ index, kind })
    }
  }
  let count = lights.length
  if (!records.length && automatic) {
    // The default light is parallel to the camera's Z axis.
    count = 1
    source[2] = 1
    spot[3] = -2
    radiance.fill(1, 0, 3)
  }
  return {
    prepare(gl, u) {
      gl.uniform3fv(u.ambient, ambient)
      gl.uniform1i(u.count, count)
      gl.uniform3fv(u.radiance, radiance)
      gl.uniform4fv(u.inner, inner)
      gl.uniform4fv(u.spot, spot)
      gl.uniform4fv(u.source, source)
    },
    update(gl, u, matrices) {
      if (!lights.length) return
      for (let i = 0; i < lights.length; i++) {
        const { index, kind } = lights[i]
        const k = i * 4
        source[k + 3] = kind === 2 ? 0 : 1
        const base = index + (kind === 2 ? 8 : 12)
        const length =
          kind === 3
            ? Math.hypot(matrices[index + 8], matrices[index + 9], matrices[index + 10]) || 1
            : 1
        for (let j = 0; j < 3; j++) {
          source[k + j] = matrices[base + j]
          if (kind === 3) spot[k + j] = matrices[index + 8 + j] / length
        }
      }
      gl.uniform4fv(u.source, source)
      gl.uniform4fv(u.spot, spot)
    },
  }
}

function createMesh(gl, engine, parameters) {
  const count = engine.mesh(...parameters)
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  const vertices = gl.createBuffer(),
    indices = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array(engine.memory.buffer, engine.vertices(), engine.vertex_count() * 6),
    gl.STATIC_DRAW,
  )
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    new Uint16Array(engine.memory.buffer, engine.indices(), count),
    gl.STATIC_DRAW,
  )
  gl.bindVertexArray(null)
  return {
    vao,
    count,
    dispose() {
      gl.deleteBuffer(vertices)
      gl.deleteBuffer(indices)
      gl.deleteVertexArray(vao)
    },
  }
}

function renderer(canvas, engine) {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: true,
    premultipliedAlpha: false,
  })
  if (!gl) throw Error('SceneKit preview requires WebGL 2 or the iOS Simulator.')
  const linked = program(gl, vertex, fragment)
  gl.enable(gl.DEPTH_TEST)
  const u = Object.fromEntries(
    [
      'model',
      'tint',
      'eye',
      'scale',
      'count',
      'ambient',
      'twoSided',
      'specular',
      'emission',
      'spot',
      'source',
      'radiance',
      'inner',
    ].map((name) => [name, gl.getUniformLocation(linked, name)]),
  )
  let cache = new Map(),
    draws = [],
    lights
  return {
    prepare(values, appearance, lighting) {
      lights = lighting
      lights.prepare(gl, u)
      const materials = new Map()
      for (let i = 0; i < appearance.length; i += 12) {
        const specular = linear(appearance, i + 1)
        const emission = linear(appearance, i + 5)
        specular[3] = Math.max(1, Math.min(256, 176 * appearance[i + 10]))
        emission[3] = appearance[i + 9]
        materials.set(appearance[i], { specular, emission, twoSided: appearance[i + 11] })
      }
      draws = []
      const used = new Map()
      for (let i = 0; i < values.length; i += 24) {
        if (!values[i + 1]) continue
        const shape = values.subarray(i + 1, i + 7)
        const key = shape.join(',')
        let mesh = used.get(key) || cache.get(key)
        if (!mesh) mesh = createMesh(gl, engine, shape)
        used.set(key, mesh)
        const id = i / 24 + 1
        const mat = materials.get(id) ?? {
          specular: new Float32Array(4),
          emission: new Float32Array([0, 0, 0, 2]),
          twoSided: 0,
        }
        draws.push({ mesh, index: id * 16, tint: linear(values, i + 20), ...mat })
      }
      for (const [key, mesh] of cache) if (!used.has(key)) mesh.dispose()
      cache = used
    },
    paint(meta, matrices, zoom) {
      const [w, h] = [canvas.width, canvas.height]
      const [x, y, z, fov, horizontal, , r, g, b, a] = meta
      gl.viewport(0, 0, w, h)
      gl.clearColor(r, g, b, a)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniform3f(u.eye, x, y, z)
      lights.update(gl, u, matrices)
      const focus = zoom / Math.tan((fov * Math.PI) / 360)
      gl.uniform2f(
        u.scale,
        horizontal ? focus : (focus * h) / w,
        horizontal ? (focus * w) / h : focus,
      )
      let last
      for (const { mesh, index, tint, specular, emission, twoSided } of draws) {
        if (tint[3] <= 0) continue
        if (tint[3] < 1 && a === 1) {
          gl.enable(gl.BLEND)
          gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        }
        if (mesh !== last) gl.bindVertexArray(mesh.vao)
        last = mesh
        gl.uniform4fv(u.tint, tint)
        gl.uniform4fv(u.specular, specular)
        gl.uniform4fv(u.emission, emission)
        gl.uniform1i(u.twoSided, twoSided)
        gl.uniformMatrix4fv(u.model, false, matrices, index, 16)
        gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0)
        if (tint[3] < 1 && a === 1) gl.disable(gl.BLEND)
      }
    },
    dispose() {
      for (const mesh of cache.values()) mesh.dispose()
      gl.deleteProgram(linked)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

export function createScene(el) {
  const canvas = el.firstElementChild
  const engine = host()
  const gpu = renderer(canvas, engine)
  let meta,
    total,
    raf = 0,
    elapsed = 0,
    previous = 0,
    until = 0,
    yaw = 0,
    pitch = 0,
    zoom = 1,
    drag
  function render(now) {
    raf = 0
    if (!el.logicalWidth || !el.logicalHeight) return
    if (previous && elapsed < until) elapsed += Math.max(0, Math.min(0.1, (now - previous) / 1000))
    previous = now
    const ptr = engine.transforms(elapsed, yaw, pitch)
    if (!ptr) throw Error('Malformed 3D scene')
    const matrices = new Float32Array(engine.memory.buffer, ptr, total)
    gpu.paint(meta, matrices, zoom)
    if (elapsed < until) request()
  }
  function request() {
    if (!raf) raf = requestAnimationFrame(render)
  }
  canvas.onpointerdown = (e) => {
    if (!meta[5]) return
    drag = { x: e.clientX, y: e.clientY, yaw, pitch }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (!drag) return
    yaw = drag.yaw + (e.clientX - drag.x) * 0.012
    pitch = drag.pitch + (e.clientY - drag.y) * 0.012
    request()
  }
  canvas.onlostpointercapture = () => {
    drag = null
  }
  canvas.onwheel = (e) => {
    if (!meta[5]) return
    e.preventDefault()
    zoom = Math.max(0.2, Math.min(6, zoom * Math.exp(-e.deltaY * 0.002)))
    request()
  }
  return {
    update(data) {
      const [header, records, identities, appearance, lights] = data.split('\0')
      const unpack = (line, stride) => {
        const values = line?.length
          ? new Float32Array(line.split(' ').map(Number))
          : new Float32Array()
        if (
          values.length % stride ||
          values.length > 4096 * stride ||
          !values.every(Number.isFinite)
        )
          throw Error('Invalid SceneKit data')
        return values
      }
      meta = unpack(header, 11)
      const values = unpack(records, 24)
      const keys = unpack(identities, 4)
      if (meta.length !== 11 || keys.length * 6 !== values.length)
        throw Error('SceneKit metadata mismatch')
      canvas.style.pointerEvents = meta[5] ? 'auto' : 'none'
      const packed = new Float32Array(values.length + keys.length)
      packed.set(values)
      packed.set(keys, values.length)
      upload(engine, packed)
      until = engine.actions(elapsed)
      if (until < 0) throw Error('Invalid SceneKit action')
      elapsed = 0
      previous = 0
      total = (1 + values.length / 24) * 16
      gpu.prepare(values, unpack(appearance, 12), lighting(unpack(lights, 9), meta[10]))
      request()
    },
    snapshot() {
      const ptr = engine.transforms(elapsed, yaw, pitch)
      gpu.paint(meta, new Float32Array(engine.memory.buffer, ptr, total), zoom)
    },
    resize(w, h) {
      dimensions(canvas, w, h)
      request()
    },
    dispose() {
      cancelAnimationFrame(raf)
      gpu.dispose()
    },
  }
}
