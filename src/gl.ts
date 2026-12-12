import type { Assets, Renderer } from './renderer.ts'
import { FluidClock, gridSize, volumeSize, strandCount, strandVertices, knotsPerStrand } from './render/flow.ts'
import { LUT_SIZE } from './geodesics.ts'
import { vs as quad, present, type Shader } from './quad.wgsl?glsl'
import { fs as space, volumePass } from './space.wgsl?glsl'
import { vs as strand, fs as glow } from './shaders/prominence.wgsl?glsl'
import { evolve } from './fluid.wgsl?glsl'
import { vs as hull, fs as material } from './ship.wgsl?glsl'
import { down, up, finish } from './post.wgsl?glsl'

export async function createGL(canvas: HTMLCanvasElement, assets: Assets): Promise<Renderer> {
  const context = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: 'high-performance',
  })
  if (!context) throw new Error('WebGL 2 unavailable')
  const { compact } = assets
  const gl = context
  const hdr = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')

  function program(vertex: Shader, fragment: Shader) {
    const p = gl.createProgram()!
    function attach(type: number, shader: Shader) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, shader.code)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s) || 'GLSL compilation failed')
      gl.attachShader(p, s)
      gl.deleteShader(s)
    }
    attach(gl.VERTEX_SHADER, vertex)
    attach(gl.FRAGMENT_SHADER, fragment)
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p) || 'GLSL linking failed')
    gl.useProgram(p)
    // All uniform blocks use the default binding point 0 in both stages.
    for (const [name, unit] of [...vertex.textures, ...fragment.textures]) {
      gl.uniform1i(gl.getUniformLocation(p, name), unit)
    }
    return p
  }

  const universe = program(quad, space)
  const integrate = program(quad, volumePass)
  const advection = program(quad, evolve)
  const flares = program(strand, glow)
  const ship = program(hull, material)
  const shrink = program(quad, down)
  const expand = program(quad, up)
  const display = program(present, finish)

  function uniform(size: number) {
    const ubo = gl.createBuffer()!
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo)
    gl.bufferData(gl.UNIFORM_BUFFER, size, gl.DYNAMIC_DRAW)
    return ubo
  }
  const frameBuffer = uniform(144)
  const clock = new FluidClock(gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT))
  const clocks = uniform(clock.data.byteLength)
  const shipBuffer = uniform(144)
  const viewport = new Float32Array(4)
  const indexCount = assets.mesh.indices.length
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, assets.mesh.vertices, gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, assets.mesh.indices, gl.STATIC_DRAW)
  for (let i = 0; i < 4; i++) {
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 48, i * 12)
    gl.enableVertexAttribArray(i)
  }
  gl.bindVertexArray(null)

  const tex = gl.TEXTURE_2D
  function texture(filter: number, wrap: number, target: number = tex) {
    const id = gl.createTexture()!
    gl.bindTexture(target, id)
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR)
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap)
    if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap)
    return id
  }
  const paths = texture(gl.NEAREST, gl.CLAMP_TO_EDGE)
  gl.texImage2D(tex, 0, gl.R32F, LUT_SIZE, LUT_SIZE, 0, gl.RED, gl.FLOAT, assets.atlas)
  const sky = texture(gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT)
  gl.texImage2D(tex, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, assets.sky)
  gl.generateMipmap(tex)
  const plasma = texture(gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT)
  gl.texImage2D(tex, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, assets.plasma)
  gl.generateMipmap(tex)
  const vapor = texture(gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT, gl.TEXTURE_3D)
  gl.texImage3D(
    gl.TEXTURE_3D,
    0,
    gl.RGBA8,
    assets.vaporSize,
    assets.vaporSize,
    assets.vaporSize,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    assets.vapor,
  )
  gl.generateMipmap(gl.TEXTURE_3D)

  const depth = gl.createRenderbuffer()
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
  function target(wrap: number = gl.CLAMP_TO_EDGE) {
    const color = texture(gl.LINEAR, wrap)
    const fb = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, color, 0)
    return { color, fb, w: 0, h: 0 }
  }
  type Target = ReturnType<typeof target>
  const scene = target()
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth)
  const nearGas = texture(gl.LINEAR, gl.CLAMP_TO_EDGE)
  const volume = target()
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, tex, nearGas, 0)
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
  const small = Array.from({ length: 6 }, () => target())
  const large = Array.from({ length: small.length - 1 }, () => target())
  const fields = [target(gl.REPEAT), target(gl.REPEAT)]
  for (const field of fields) allocate(field, ...gridSize(compact))
  let current = 0

  function allocate(out: Target, w: number, h: number) {
    if (out.w === w && out.h === h) return
    out.w = w
    out.h = h
    storage(out.color, w, h)
    if (out === volume) storage(nearGas, w, h)
  }
  function storage(color: WebGLTexture, w: number, h: number) {
    gl.bindTexture(tex, color)
    gl.texImage2D(
      tex,
      0,
      hdr ? gl.RGBA16F : gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    )
  }
  function resize(w: number, h: number, quality?: string) {
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h)
    // The GL ship pass uses the entire canvas.
    viewport[2] = 1 / w
    viewport[3] = 1 / h
    gl.bindBuffer(gl.UNIFORM_BUFFER, shipBuffer)
    gl.bufferSubData(gl.UNIFORM_BUFFER, 128, viewport)
    allocate(scene, w, h)
    allocate(volume, ...volumeSize(w, h, quality, compact))
    for (let i = 0; i < small.length; i++) {
      w = Math.max(1, w >> 1)
      h = Math.max(1, h >> 1)
      allocate(small[i], w, h)
      if (i < large.length) allocate(large[i], w, h)
    }
  }

  function bind(unit: number, texture: WebGLTexture, target: number = tex) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(target, texture)
  }
  function fullscreen(out: Target | null, source?: WebGLTexture, second?: WebGLTexture) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, out?.fb ?? null)
    gl.viewport(0, 0, out?.w ?? scene.w, out?.h ?? scene.h)
    if (source) bind(1, source)
    if (second) bind(2, second)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  return {
    name: 'WebGL 2',
    resize,
    draw(frame, craft) {
      bind(6, vapor, gl.TEXTURE_3D)
      const steps = clock.update(frame)
      if (steps) {
        gl.useProgram(advection)
        gl.bindBuffer(gl.UNIFORM_BUFFER, clocks)
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, clock.data, 0, (steps * clock.stride) / 4)
        for (let i = 0; i < steps; i++) {
          gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, clocks, i * clock.stride, 16)
          fullscreen(fields[1 - current], fields[current].color)
          current = 1 - current
        }
      }
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, frameBuffer)
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, frame)
      bind(7, fields[current].color)
      bind(5, plasma)
      gl.useProgram(integrate)
      fullscreen(volume)
      bind(3, nearGas)
      gl.useProgram(universe)
      bind(8, volume.color)
      fullscreen(scene, paths, sky)
      const instances = strandCount(frame, compact)
      if (instances) {
        gl.useProgram(flares)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, strandVertices, instances)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, strandVertices, 4, instances * knotsPerStrand)
        gl.disable(gl.BLEND)
      }
      if (craft) {
        gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, shipBuffer)
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, craft)
        gl.useProgram(ship)
        gl.enable(gl.DEPTH_TEST)
        gl.clear(gl.DEPTH_BUFFER_BIT)
        gl.bindVertexArray(vao)
        gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0)
        gl.bindVertexArray(null)
        gl.disable(gl.DEPTH_TEST)
        gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, frameBuffer)
      }
      let source = scene.color
      gl.useProgram(shrink)
      for (const out of small) {
        fullscreen(out, source)
        source = out.color
      }
      gl.useProgram(expand)
      for (let i = large.length - 1; i >= 0; i--) {
        fullscreen(large[i], source, small[i].color)
        source = large[i].color
      }
      gl.useProgram(display)
      fullscreen(null, scene.color, source)
    },
  }
}
