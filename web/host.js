import binary from '../dist/host.wasm'
let module
export function host() {
  module ??= new WebAssembly.Module(binary)
  return new WebAssembly.Instance(module).exports
}
export function upload(engine, values) {
  const ptr = engine.input(values.length)
  if (!ptr) throw Error('Host input exceeds 4 MiB')
  new Float32Array(engine.memory.buffer, ptr, values.length).set(values)
  return ptr
}
export function dimensions(canvas, width, height) {
  const ratio = Math.min(devicePixelRatio, 2, 4096 / width, 4096 / height)
  const w = Math.max(1, Math.round(width * ratio)),
    h = Math.max(1, Math.round(height * ratio))
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  return [w, h]
}
export function program(gl, vertex, fragment) {
  const linked = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(linked, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(linked)
  if (!gl.getProgramParameter(linked, gl.LINK_STATUS)) {
    const msg = gl.getProgramInfoLog(linked)
    gl.deleteProgram(linked)
    throw Error('Shader error: ' + msg)
  }
  gl.useProgram(linked)
  return linked
}
