import { host, upload, program, dimensions } from './host.js'
import { encodeImage } from './assets.js'
import { animator } from './scene-animation.js'
// Skinned vertices follow up to four bones. Their matrices are in a texture,
// 64 to a row, and replace the matrix of the node.
const skinning = `
layout(location=4) in vec4 bone;
layout(location=5) in vec4 weight;
uniform mat4 model;
uniform highp sampler2D bones;
uniform int skin;        // first matrix of the mesh, or -1
mat4 placement(){
  if(skin<0) return model;
  mat4 sum=mat4(0.);
  for(int i=0;i<4;++i) if(weight[i]>0.){
    int k=skin+int(bone[i]);
    ivec2 at=ivec2(k%64*4,k/64);
    sum+=weight[i]*mat4(texelFetch(bones,at,0),texelFetch(bones,at+ivec2(1,0),0),texelFetch(bones,at+ivec2(2,0),0),texelFetch(bones,at+ivec2(3,0),0));
  }
  return sum;
}`
const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 shade;
layout(location=3) in vec2 coordinate;
uniform mat3 view;
uniform mat4 sunlight;
out vec2 uv;
out vec3 s;
uniform vec3 eye;
uniform vec2 scale;
out vec3 n;
out vec3 p;
out vec4 c;
${skinning}
void main() {
  mat4 place = placement();
  c = shade;
  uv = coordinate;
  vec4 world = place * vec4(point,1.);
  s = (sunlight * world).xyz*.5+.5;
  p = world.xyz - eye;
  n = normalize(transpose(inverse(mat3(place))) * normal);
  vec3 q = view * p;
  gl_Position=vec4(q.xy*scale,-q.z*1.0002-0.020002,-q.z);
}`
const fragment = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
uniform sampler2D diffuseMap;
uniform sampler2D normalMap;
uniform sampler2DShadow shadowMap;
uniform vec2 maps;       // diffuse, intensity of the normal map
uniform vec4 shade;      // light index, strength, radius in texels, 1 / size
uniform vec4 fog;        // start, end, exponent, enabled
uniform vec3 fogColor;
in vec2 uv;
in vec3 s;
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
in vec4 c;
out vec4 pixel;
float sunshine(){
  if(any(lessThan(s,vec3(0.)))||any(greaterThan(s,vec3(1.)))) return 1.;
  float sum=0.;
  for(int x=0;x<4;++x) for(int y=0;y<4;++y)
    sum+=texture(shadowMap,vec3(s.xy+(vec2(x,y)-1.5)*shade.z*shade.w*.5,s.z));
  return 1.-shade.y*(1.-sum/16.);
}
void main(){
  vec4 base = vec4(tint.rgb*c.rgb,tint.a);
  if(maps.x>0.){ vec4 t=texture(diffuseMap,uv); base*=vec4(pow(t.rgb,vec3(2.2)),t.a); }
  vec3 N = normalize(n);
  if(maps.y>0.){
    // Build the tangent frame from the change of position and coordinate.
    vec3 a=dFdx(p), b=dFdy(p);
    vec2 k=dFdx(uv), l=dFdy(uv);
    vec3 u=cross(b,N), v=cross(N,a);
    vec3 T=u*k.x+v*l.x, B=u*k.y+v*l.y;
    float size=max(dot(T,T),dot(B,B));
    if(size>0.){
      vec3 m=texture(normalMap,uv).xyz*2.-1.;
      float r=inversesqrt(size);
      m.xy*=maps.y;
      N=normalize(T*r*m.x-B*r*m.y+N*m.z);
    }
  }
  vec3 V = normalize(-p);
  if(twoSided && dot(N,V)<0.) N=-N;
  vec3 result = emission.rgb;
  if(emission.w==0.){
    result += base.rgb;
  }else{
    bool physical = emission.w==4.;
    float a2 = pow(max(specular.x,.05),4.);
    vec3 F0 = mix(vec3(.04),base.rgb,specular.y);
    if(physical) base.rgb *= 1.-specular.y;
    result += ambient*base.rgb;
    for(int i=0; i<count; ++i){
      vec3 L = normalize(source[i].xyz-source[i].w*(p+eye));
      vec3 light = radiance[i];
      if(spot[i].w>=-1.) light*=smoothstep(spot[i].w,inner[i],dot(L,spot[i].xyz));
      if(float(i)==shade.x) light*=sunshine();
      float diffuse = max(dot(N,L),0.);
      result += light * base.rgb * diffuse;
      if(physical){
        // GGX highlights with Smith shadowing and Schlick's Fresnel term.
        vec3 H=normalize(L+V);
        float h=max(dot(N,H),0.), v=max(dot(N,V),.001), d=h*h*(a2-1.)+1.;
        float smith=diffuse*sqrt(v*v*(1.-a2)+a2)+v*sqrt(diffuse*diffuse*(1.-a2)+a2);
        vec3 F=F0+(1.-F0)*pow(1.-max(dot(L,H),0.),5.);
        result += light*diffuse*F*a2/(d*d)*.5/max(smith,.0001);
      }else if(emission.w>1. && diffuse>0. && any(greaterThan(specular.rgb,vec3(0.)))){
        float h=emission.w==3.?dot(reflect(-L,N),V):dot(N,normalize(L+V));
        result += light * specular.rgb * (.4*pow(max(h,0.),specular.w));
      }
    }
  }
  if(fog.w>0.) result=mix(result,fogColor,pow(clamp((length(p)-fog.x)/max(fog.y-fog.x,.0001),0.,1.),fog.z));
  pixel = vec4(pow(max(result,vec3(0.)),vec3(1./2.2)),base.a);
}`

const shadowVertex = `#version 300 es
layout(location=0) in vec3 point;
uniform mat4 sunlight;
${skinning}
void main(){ gl_Position = sunlight * placement() * vec4(point,1.); }`
const shadowFragment = `#version 300 es
precision mediump float;
void main(){}`
// A background image fills the view.
const backdropVertex = `#version 300 es
out vec2 uv;
void main(){
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.;
  gl_Position = vec4(uv.x*2.-1., 1.-uv.y*2., 0., 1.);
}`
const backdropFragment = `#version 300 es
precision highp float;
uniform sampler2D image;
in vec2 uv;
out vec4 pixel;
void main(){ pixel = vec4(texture(image,uv).rgb,1.); }`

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
    place: (row) => lights.findIndex(({ index }) => index === row * 16),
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

// Meshes and images arrive as child elements of the scene. A mesh is text:
// "layout vertices indices", then the interleaved vertices and the triangle
// indices, one line each. SceneKit reads vertex colors as linear RGB, unlike
// material colors. The meshes and images of model files stay on the page, so
// these only carry the file's path and a number or name.
export function sceneResource(value, model) {
  const cut = value.indexOf('\0')
  const text = value.slice(cut + 1)
  if (/^scene(?:Model|Clip|Image model)\0/.test(value)) {
    const [path, place, part] = text.split('\0')
    if (value.startsWith('sceneClip')) return { clip: model(path).clips[place] }
    return part === undefined
      ? { image: { file: model(path).files[place] } }
      : { mesh: model(path).meshes[place].parts[part] }
  }
  if (value.startsWith('sceneImage '))
    return { image: value.slice(11, cut) === 'asset' ? { name: text } : { bytes: text } }
  const [header, points, order] = text.split('\n')
  const [layout, count, total] = header.split(' ').map(Number)
  const stride = 6 + (layout & 1 ? 4 : 0) + (layout & 2 ? 2 : 0)
  const data = Float32Array.from(points.split(' '), Number)
  const index = Uint32Array.from(order.split(' '), Number)
  if (
    data.length !== count * stride ||
    index.length !== total ||
    !total ||
    total % 3 ||
    !data.every(Number.isFinite) ||
    !index.every((i) => i < count)
  )
    throw Error('Invalid SceneKit geometry')
  return { mesh: { data, index, stride, layout } }
}

function createMesh(gl, engine, parameters, custom) {
  const count = custom ? custom.index.length : engine.mesh(...parameters)
  const bytes = custom ? custom.stride * 4 : 24
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  const vertices = gl.createBuffer(),
    indices = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
  gl.bufferData(
    gl.ARRAY_BUFFER,
    custom?.data ??
      new Float32Array(engine.memory.buffer, engine.vertices(), engine.vertex_count() * 6),
    gl.STATIC_DRAW,
  )
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, bytes, 0)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, bytes, 12)
  if (custom?.layout & 1) {
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, bytes, 24)
  }
  if (custom?.layout & 2) {
    gl.enableVertexAttribArray(3)
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, bytes, custom.layout & 1 ? 40 : 24)
  }
  if (custom?.layout & 4)
    for (const [at, back] of [[4, 32], [5, 16]]) {
      gl.enableVertexAttribArray(at)
      gl.vertexAttribPointer(at, 4, gl.FLOAT, false, bytes, bytes - back)
    }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    custom?.index ?? new Uint16Array(engine.memory.buffer, engine.indices(), count),
    gl.STATIC_DRAW,
  )
  gl.bindVertexArray(null)
  return {
    vao,
    count,
    type: custom ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
    dispose() {
      gl.deleteBuffer(vertices)
      gl.deleteBuffer(indices)
      gl.deleteVertexArray(vao)
    },
  }
}

// A decoded image becomes a texture once. Until then the material is white.
function createTexture(gl, image, resolve, request) {
  const texture = gl.createTexture()
  let ready = false
  const put = (source) => {
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    ready = true
  }
  if (image.bytes || image.file) {
    const picture = new Image()
    picture.onload = picture.onerror = () => {
      if (!gl.isContextLost() && picture.naturalWidth) put(picture)
      request()
    }
    // The page's content policy allows data addresses. The type is sniffed.
    picture.src = 'data:image/png;base64,' + (image.bytes ?? encodeImage(image.file))
  }
  return {
    bind(unit, wrapS, wrapT) {
      if (!ready && image.name) {
        const asset = resolve(image.name)
        if (asset) put(asset.image)
      }
      if (!ready) return false
      const modes = { 2: gl.REPEAT, 4: gl.MIRRORED_REPEAT }
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, modes[wrapS] ?? gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, modes[wrapT] ?? gl.CLAMP_TO_EDGE)
      return true
    },
    dispose: () => gl.deleteTexture(texture),
  }
}

// Draws the distance from the light into a depth texture.
function shadows(gl) {
  const linked = program(gl, shadowVertex, shadowFragment)
  const model = gl.getUniformLocation(linked, 'model')
  const sunlight = gl.getUniformLocation(linked, 'sunlight')
  const skin = gl.getUniformLocation(linked, 'skin')
  gl.uniform1i(gl.getUniformLocation(linked, 'bones'), 3)
  const size = 2048
  const depth = gl.createTexture()
  gl.activeTexture(gl.TEXTURE2)
  gl.bindTexture(gl.TEXTURE_2D, depth)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size)
  for (const [name, value] of [
    [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
    [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, name, value)
  const target = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, target)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0)
  gl.drawBuffers([gl.NONE])
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return {
    size,
    // Column-major world to light clip space.
    matrix([row, , , , , , , distance, scale, near, far], matrices, eye, view) {
      const m = matrices.subarray(row * 16, row * 16 + 16)
      const axis = (k) => {
        const length = Math.hypot(m[k], m[k + 1], m[k + 2]) || 1
        return [m[k] / length, m[k + 1] / length, m[k + 2] / length]
      }
      const [x, y, z] = [axis(0), axis(4), axis(8)]
      let from = [m[12], m[13], m[14]]
      if (distance) {
        // Cover what the camera sees, up to the maximum shadow distance.
        scale = distance / 2
        from = eye.map((v, i) => v - view[i * 3 + 2] * scale + z[i] * distance)
        near = 0
        far = distance * 2
      }
      const dot = (a) => a[0] * from[0] + a[1] * from[1] + a[2] * from[2]
      const deep = -2 / (far - near)
      return new Float32Array([
        x[0] / scale, y[0] / scale, z[0] * deep, 0,
        x[1] / scale, y[1] / scale, z[1] * deep, 0,
        x[2] / scale, y[2] / scale, z[2] * deep, 0,
        -dot(x) / scale, -dot(y) / scale, -dot(z) * deep - (far + near) / (far - near), 1,
      ])
    },
    draw(draws, matrices, matrix, bias) {
      gl.useProgram(linked)
      gl.bindFramebuffer(gl.FRAMEBUFFER, target)
      gl.viewport(0, 0, size, size)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      gl.enable(gl.POLYGON_OFFSET_FILL)
      gl.polygonOffset(3 * bias, 8 * bias)
      gl.uniformMatrix4fv(sunlight, false, matrix)
      for (const { mesh, index, tint, still, first = -1 } of draws) {
        if (still || tint[3] < 0.5) continue
        gl.bindVertexArray(mesh.vao)
        gl.uniform1i(skin, first)
        gl.uniformMatrix4fv(model, false, matrices, index, 16)
        gl.drawElements(gl.TRIANGLES, mesh.count, mesh.type, 0)
      }
      gl.disable(gl.POLYGON_OFFSET_FILL)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    },
    dispose() {
      gl.deleteFramebuffer(target)
      gl.deleteTexture(depth)
      gl.deleteProgram(linked)
    },
  }
}

const upright = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])
// The camera node's place and the inverse of its rotation. Dragging turns the
// root of the scene, not the camera, so take that turn (a rotation) out again.
function viewpoint(row, matrices, [x, y, z]) {
  if (!row) return { eye: [x, y, z], view: upright }
  const column = (k) => {
    const v = matrices.subarray(row * 16 + k, row * 16 + k + 3)
    return [0, 4, 8].map((r) => v[0] * matrices[r] + v[1] * matrices[r + 1] + v[2] * matrices[r + 2])
  }
  const axes = [0, 4, 8].map((k) => {
    const v = column(k), length = Math.hypot(...v) || 1
    return v.map((c) => c / length)
  })
  const view = new Float32Array(9)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) view[j * 3 + i] = axes[i][j]
  return { eye: column(12), view }
}

function renderer(canvas, engine, resolve, request) {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: true,
    premultipliedAlpha: false,
  })
  if (!gl) throw Error('SceneKit preview requires WebGL 2 or the iOS Simulator.')
  const linked = program(gl, vertex, fragment)
  gl.enable(gl.DEPTH_TEST)
  // Meshes without vertex colors read this constant.
  gl.vertexAttrib4f(2, 1, 1, 1, 1)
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
      'view',
      'sunlight',
      'maps',
      'shade',
      'fog',
      'fogColor',
      'diffuseMap',
      'normalMap',
      'shadowMap',
      'bones',
      'skin',
    ].map((name) => [name, gl.getUniformLocation(linked, name)]),
  )
  let cache = new Map(),
    draws = [],
    images = new Map(),
    setting,
    shadow,
    backdrop,
    shadowPass,
    backdropProgram,
    palette,
    lights
  gl.uniform1i(u.diffuseMap, 0)
  gl.uniform1i(u.normalMap, 1)
  gl.uniform1i(u.shadowMap, 2)
  gl.uniform1i(u.bones, 3)
  // From each skinned mesh to the world, for all of its bones.
  function pose(matrices) {
    const skinned = draws.filter((draw) => draw.rows)
    if (!skinned.length) return
    let total = 0
    for (const draw of skinned) {
      draw.first = total
      total += draw.rows.length
    }
    const values = new Float32Array(Math.ceil(total / 64) * 1024)
    for (const { rows, binds, first } of skinned)
      rows.forEach((row, i) => {
        const to = (first + i) * 16
        for (let k = 0; k < 16; k++)
          for (let j = 0; j < 4; j++) values[to + k] += matrices[row * 16 + j * 4 + (k & 3)] * binds[i * 16 + (k & 12) + j]
      })
    palette ??= gl.createTexture()
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, palette)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 256, values.length / 1024, 0, gl.RGBA, gl.FLOAT, values)
  }
  return {
    prepare(values, appearance, lighting, resources, textures, settings, shadowing, still, skins) {
      gl.useProgram(linked)
      lights = lighting
      lights.prepare(gl, u)
      setting = settings
      shadow = shadowing[0] && lights.place(shadowing[0]) >= 0 ? shadowing : undefined
      const kept = new Map()
      const picture = (place) => {
        const image = resources[place - 1]?.image
        if (!image) return
        const texture = kept.get(image) ?? images.get(image) ?? createTexture(gl, image, resolve, request)
        kept.set(image, texture)
        return texture
      }
      const mapped = new Map()
      for (let i = 0; i < textures.length; i += 6)
        mapped.set(textures[i], {
          diffuse: picture(textures[i + 1]),
          normal: picture(textures[i + 2]),
          intensity: textures[i + 3],
          wrap: [textures[i + 4], textures[i + 5]],
        })
      backdrop = picture(settings[1])
      for (const [image, texture] of images) if (!kept.has(image)) texture.dispose()
      images = kept
      const calm = new Set(still)
      gl.uniform4f(u.fog, settings[2], settings[3], settings[4], settings[3] > settings[2] ? 1 : 0)
      gl.uniform3fv(u.fogColor, linear(settings, 5).subarray(0, 3))
      const materials = new Map()
      for (let i = 0; i < appearance.length; i += 12) {
        // Physically based: roughness and metalness instead of a specular color.
        const physical = appearance[i + 9] === 4
        const specular = physical ? appearance.slice(i + 1, i + 5) : linear(appearance, i + 1)
        const emission = linear(appearance, i + 5)
        if (!physical) specular[3] = Math.max(1, Math.min(256, 176 * appearance[i + 10]))
        emission[3] = appearance[i + 9]
        materials.set(appearance[i], { specular, emission, twoSided: appearance[i + 11] })
      }
      draws = []
      const used = new Map()
      for (let i = 0; i < values.length; i += 24) {
        if (!values[i + 1]) continue
        const shape = values.subarray(i + 1, i + 7)
        const custom = shape[0] === 7 ? resources[shape[1] - 1]?.mesh : undefined
        if (shape[0] === 7 && !custom) throw Error('Missing SceneKit geometry')
        const key = custom ?? shape.join(',')
        let mesh = used.get(key) || cache.get(key)
        if (!mesh) mesh = createMesh(gl, engine, shape, custom)
        used.set(key, mesh)
        const id = i / 24 + 1
        const mat = materials.get(id) ?? {
          specular: new Float32Array(4),
          emission: new Float32Array([0, 0, 0, 2]),
          twoSided: 0,
        }
        const rows = custom?.binds && skins.get(id)
        if (rows && rows.length * 16 !== custom.binds.length) throw Error('Invalid SceneKit skin')
        draws.push({ mesh, rows, binds: custom?.binds, index: id * 16, tint: linear(values, i + 20), still: calm.has(id), ...mat, ...mapped.get(id) })
      }
      for (const [key, mesh] of cache) if (!used.has(key)) mesh.dispose()
      cache = used
    },
    paint(meta, matrices, zoom) {
      const [w, h] = [canvas.width, canvas.height]
      const [x, y, z, fov, horizontal, , r, g, b, a] = meta
      const { eye, view } = viewpoint(setting[0], matrices, [x, y, z])
      pose(matrices)
      let sunlight
      if (shadow) {
        shadowPass ??= shadows(gl)
        sunlight = shadowPass.matrix(shadow, matrices, eye, view)
        shadowPass.draw(draws, matrices, sunlight, shadow[6])
      }
      gl.viewport(0, 0, w, h)
      gl.clearColor(r, g, b, a)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      if (backdrop?.bind(0, 1, 1)) {
        backdropProgram ??= program(gl, backdropVertex, backdropFragment)
        gl.useProgram(backdropProgram)
        gl.bindVertexArray(null)
        gl.disable(gl.DEPTH_TEST)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.enable(gl.DEPTH_TEST)
      }
      gl.useProgram(linked)
      gl.uniform3fv(u.eye, eye)
      gl.uniformMatrix3fv(u.view, false, view)
      if (sunlight) gl.uniformMatrix4fv(u.sunlight, false, sunlight)
      gl.uniform4f(
        u.shade,
        sunlight ? lights.place(shadow[0]) : -1,
        sunlight ? shadow[4] : 0,
        sunlight ? shadow[5] : 0,
        1 / (shadowPass?.size ?? 1),
      )
      lights.update(gl, u, matrices)
      const focus = zoom / Math.tan((fov * Math.PI) / 360)
      gl.uniform2f(
        u.scale,
        horizontal ? focus : (focus * h) / w,
        horizontal ? (focus * w) / h : focus,
      )
      let last
      for (const { mesh, index, tint, specular, emission, twoSided, diffuse, normal, intensity, wrap, first = -1 } of draws) {
        if (tint[3] <= 0) continue
        if (tint[3] < 1 && a === 1) {
          gl.enable(gl.BLEND)
          gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        }
        if (mesh !== last) gl.bindVertexArray(mesh.vao)
        last = mesh
        gl.uniform4fv(u.tint, tint)
        gl.uniform2f(
          u.maps,
          diffuse?.bind(0, ...wrap) ? 1 : 0,
          normal?.bind(1, ...wrap) ? intensity : 0,
        )
        gl.uniform4fv(u.specular, specular)
        gl.uniform4fv(u.emission, emission)
        gl.uniform1i(u.twoSided, twoSided)
        // SceneKit culls back faces. The built-in shapes are closed or flat.
        const cull = mesh.type === gl.UNSIGNED_INT && !twoSided
        if (cull) gl.enable(gl.CULL_FACE)
        gl.uniform1i(u.skin, first)
        gl.uniformMatrix4fv(u.model, false, matrices, index, 16)
        gl.drawElements(gl.TRIANGLES, mesh.count, mesh.type, 0)
        if (cull) gl.disable(gl.CULL_FACE)
        if (tint[3] < 1 && a === 1) gl.disable(gl.BLEND)
      }
    },
    dispose() {
      for (const item of [...cache.values(), ...images.values()]) item.dispose()
      shadowPass?.dispose()
      gl.deleteTexture(palette ?? null)
      gl.deleteProgram(backdropProgram ?? null)
      gl.deleteProgram(linked)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

export function createScene(el) {
  const canvas = el.querySelector('canvas')
  const engine = host()
  const gpu = renderer(canvas, engine, (name) => el.resolveImage?.(name, el), () => request())
  const animation = animator()
  let meta,
    input,
    rest,
    total,
    raf = 0,
    elapsed = 0,
    passed = 0,
    previous = 0,
    until = 0,
    yaw = 0,
    pitch = 0,
    zoom = 1,
    pending,
    drag
  function transforms() {
    animation.pose(new Float32Array(engine.memory.buffer, input, rest.length), rest, elapsed)
    const ptr = engine.transforms(elapsed, yaw, pitch)
    if (!ptr) throw Error('Malformed 3D scene')
    return new Float32Array(engine.memory.buffer, ptr, total)
  }
  // Child elements with meshes and images follow the scene in a patch.
  function settle() {
    if (!pending) return
    const resources = [...el.children].map((child) => child.sceneResource).filter(Boolean)
    const [values, appearance, lights, players, ...others] = pending
    gpu.prepare(values, appearance, lights, resources, ...others)
    until = Math.max(until, animation.update(players, passed, resources))
    passed = 0
    pending = undefined
  }
  function render(now) {
    raf = 0
    if (!el.logicalWidth || !el.logicalHeight) return
    settle()
    if (previous && elapsed < until) elapsed += Math.max(0, Math.min(0.1, (now - previous) / 1000))
    previous = now
    gpu.paint(meta, transforms(), zoom)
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
      const [header, records, identities, appearance, lights, textures, setting, shadow, still, skins, players] =
        data.split('\0')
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
      input = upload(engine, packed)
      rest = values
      const moving = elapsed < until
      until = engine.actions(elapsed)
      if (until < 0) throw Error('Invalid SceneKit action')
      // A scene that Swift updates on every frame keeps its clocks running.
      if (!moving) previous = 0
      passed += elapsed
      elapsed = 0
      total = (1 + values.length / 24) * 16
      pending = [
        values,
        unpack(appearance, 12),
        lighting(unpack(lights, 9), meta[10]),
        players,
        unpack(textures, 6),
        unpack(setting, 9),
        unpack(shadow, 11),
        unpack(still, 1),
        new Map((skins ? skins.split('|') : []).map((line) => {
          const [id, ...rows] = line.split(' ').map(Number)
          return [id, rows]
        })),
      ]
      request()
    },
    request,
    snapshot() {
      settle()
      gpu.paint(meta, transforms(), zoom)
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
