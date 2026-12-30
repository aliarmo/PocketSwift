// One instanced draw per large, homogeneous-format canvas. Leave small and stroked
// paths on 2D so normal controls and simple drawings need no GPU allocation.
const vertex = `#version 300 es
layout(location=0) in uint shape;
layout(location=1) in uint rgba;
layout(location=2) in vec4 rect;
uniform vec2 viewport;
out vec2 local;
flat out uint kind;
flat out vec4 color;
void main() {
  local = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vec2 p = rect.xy + (local + 1.0) * 0.5 * rect.zw;
  gl_Position = vec4((p / viewport * 2.0 - 1.0) * vec2(1.,-1.),0.,1.);
  kind = shape;
  color = vec4(uvec4(rgba >> 24u, rgba >> 16u, rgba >> 8u, rgba) & 255u) / 255.;
}`
const fragment = `#version 300 es
precision highp float;
in vec2 local;
flat in highp uint kind;
flat in vec4 color;
out vec4 result;
void main() {
  float r = length(local);
  float alpha = kind == 2u ? clamp((1.0-r) / max(fwidth(r), 0.0001) + 0.5, 0.0, 1.0) : 1.0;
  result = vec4(color.rgb, color.a * alpha);
}`

export function instances(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('WebGL2 canvas unavailable', gl.getProgramInfoLog(program))
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)
  const view = gl.getUniformLocation(program, 'viewport')
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 32, 0)
  gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 32, 4)
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 8)
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribDivisor(i, 1)
  }
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  return {
    paint(data, w, h) {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(view, w, h)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.length / 8)
    },
    dispose() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}
