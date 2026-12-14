import { FULL_SHADOW } from './flight/descent.ts'
import { shipFloats } from './flight/chase.ts'
import { uniformFloats } from './render/inspiral.ts'
import { coreCount, heatInstances, rearStart, streamCount, streamVertices, vaporCount, vaporStart } from './render/tides.ts'
import type { Assets, Renderer } from './renderer.ts'
import { FluidClock, gridSize, volumeSize, strandCount, strandStart, strandVertices, knotsPerStrand } from './render/flow.ts'
import { levels, scatter as bloomWeight } from './render/bloom.ts'
import { drawMotes } from './render/motes.ts'
import { hullSide, projectHull } from './render/hull.ts'
import { Vault } from './render/vault.ts'
import { Lens, DEFAULT_SPIN } from './render/lens.ts'
import { LUT_SIZE } from './geodesics.ts'
import { programs, type Pair } from './render/programs.ts'
import { vs as quad, present } from './quad.wgsl?glsl'
import { fs as space, volumePass } from './space.wgsl?glsl'
import { vs as strand, fs as glow } from './shaders/prominence.wgsl?glsl'
import { evolve } from './fluid.wgsl?glsl'
import { vs as hull, fs as material } from './ship.wgsl?glsl'
import { copyMip, down, down8, up, finish } from './post.wgsl?glsl'

function hullSamples(gl: WebGL2RenderingContext, format: number) {
  const counts = (type: number): Int32Array => gl.getInternalformatParameter(gl.RENDERBUFFER, type, gl.SAMPLES) ?? []
  const depth = counts(gl.DEPTH_COMPONENT24)
  return counts(format).find(n => n > 1 && n <= 4 && depth.includes(n)) ?? 0
}

function hullBuffer(gl: WebGL2RenderingContext, attachment: number) {
  const handle = gl.createRenderbuffer()!
  gl.bindRenderbuffer(gl.RENDERBUFFER, handle)
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, handle)
  return handle
}

function hullLayer(gl: WebGL2RenderingContext, fallback: WebGLFramebuffer, format: number, floatTargets: boolean) {
  // Without common MSAA support, a bilinear tap on a double-size
  // tile averages four samples. Don't probe half-float-only drivers.
  const samples = format === gl.RGBA16F && !floatTargets ? 0 : hullSamples(gl, format)
  const limit = samples ? 0 : Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE))
  const layer = samples ? gl.createFramebuffer()! : fallback
  gl.bindFramebuffer(gl.FRAMEBUFFER, layer)
  const depth = hullBuffer(gl, gl.DEPTH_ATTACHMENT)
  const color = samples ? hullBuffer(gl, gl.COLOR_ATTACHMENT0) : null
  const discard = samples ? [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT] : [gl.DEPTH_ATTACHMENT]
  return { samples, limit, layer, depth, color, discard }
}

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
  const floatTargets = gl.getExtension('EXT_color_buffer_float')
  const hdr = floatTargets || gl.getExtension('EXT_color_buffer_half_float')

  const [universe, integrate, advection, flares, ship, composite, shrink, expand, display] = await programs(gl,
    [quad, space], [quad, volumePass], [quad, evolve], [strand, glow],
    [hull, material], [quad, copyMip], [quad, hdr ? down : down8], [quad, up], [present, finish],
  )

  function uniform(size: number) {
    const ubo = gl.createBuffer()!
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo)
    gl.bufferData(gl.UNIFORM_BUFFER, size, gl.DYNAMIC_DRAW)
    return ubo
  }
  const lens = new Lens()
  const vault = new Vault()
  const frameBuffer = uniform(Math.max(lens.byteLength, vault.byteLength))
  const clock = new FluidClock(gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT))
  const clocks = uniform(clock.data.byteLength)
  const shipBuffer = uniform(4 * shipFloats)
  const projection = new Float32Array(shipFloats)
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
  gl.texImage2D(tex, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, assets.plasma)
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

  function target(wrap: number = gl.CLAMP_TO_EDGE) {
    const color = texture(gl.LINEAR, wrap)
    const fb = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, color, 0)
    return { color, fb, w: 0, h: 0 }
  }
  type Target = ReturnType<typeof target>
  const scene = target()
  const nearGas = texture(gl.LINEAR, gl.CLAMP_TO_EDGE)
  const strandGas = texture(gl.LINEAR, gl.CLAMP_TO_EDGE)
  const volume = target()
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, tex, nearGas, 0)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, tex, strandGas, 0)
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2])
  const bloom = Array.from({ length: levels }, () => target())
  const weights: ReturnType<typeof bloomWeight>[] = []
  const fields = [target(gl.REPEAT), target(gl.REPEAT)]
  for (const field of fields) allocate(field, ...gridSize(compact))
  let current = 0

  const tile = target()
  const format = hdr ? gl.RGBA16F : gl.RGBA8
  const { samples, limit, layer, depth, color, discard } = hullLayer(gl, tile.fb, format, !!floatTargets)

  function allocate(out: Target, w: number, h: number) {
    if (out.w === w && out.h === h) return
    out.w = w
    out.h = h
    storage(out.color, w, h)
    if (out === volume) {
      storage(nearGas, w, h)
      storage(strandGas, w, h, false)
    }
  }
  function storage(color: WebGLTexture, w: number, h: number, floating = !!hdr) {
    gl.bindTexture(tex, color)
    gl.texImage2D(
      tex,
      0,
      floating ? gl.RGBA16F : gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      floating ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    )
  }
  function resize(w: number, h: number, quality?: string) {
    sceneDepth(false)
    allocate(scene, w, h)
    allocate(volume, ...volumeSize(w, h, quality, compact))
    for (let i = 0; i < bloom.length; i++) {
      w = Math.max(1, w >> 1)
      h = Math.max(1, h >> 1)
      allocate(bloom[i], w, h)
      weights[i] = bloomWeight(w, h)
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
  let singer: Awaited<ReturnType<typeof import('./knuffi/gl.ts').createSinger>>
  let motes: WebGLProgram | null = null
  let interior: WebGLProgram
  let interiorWarm = false
  let star: WebGLProgram | null = null
  let wake: WebGLProgram
  let visitor: WebGLBuffer

  function tileStorage(size: number) {
    gl.activeTexture(gl.TEXTURE1)
    allocate(tile, size, size)
    if (color) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, color)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, size, size)
    }
  }

  // Only the singer needs full-size depth. Return it to the crop on
  // reset and reattach at the new dimensions after an interior resize.
  let fullDepth = false
  function sceneDepth(needed: boolean) {
    if (needed === fullDepth) return
    fullDepth = needed
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, needed ? depth : null)
    if (!needed) return
    if (tile.w > 1) tileStorage(1)
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, scene.w, scene.h)
  }

  function drawHull(craft: Float32Array | null, diameter: number) {
    if (!craft) return
    const side = hullSide(scene.w, scene.h, diameter)
    const size = samples ? side : Math.min(2 * side, limit)
    if (tile.w !== size) {
      tileStorage(size)
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, size, size)
    }
    const { x, y } = projectHull(craft, projection, scene.w, scene.h, side)
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, shipBuffer)
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, projection)
    gl.useProgram(ship)
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer)
    gl.viewport(0, 0, size, size)
    gl.enable(gl.DEPTH_TEST)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.bindVertexArray(vao)
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0)
    gl.bindVertexArray(null)
    gl.disable(gl.DEPTH_TEST)
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, frameBuffer)
    if (samples) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, tile.fb)
      gl.blitFramebuffer(0, 0, side, side, 0, 0, side, side, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    }
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, discard)
    return { x, y, side }
  }

  function post() {
    let source = scene.color
    gl.useProgram(shrink)
    for (const out of bloom) {
      fullscreen(out, source)
      source = out.color
    }
    gl.useProgram(expand)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.CONSTANT_COLOR, gl.ONE_MINUS_CONSTANT_COLOR)
    for (let i = bloom.length - 1; i > 0; i--) {
      gl.blendColor(...weights[i])
      fullscreen(bloom[i - 1], bloom[i].color)
    }
    gl.disable(gl.BLEND)
    gl.useProgram(display)
    fullscreen(null, scene.color, bloom[0].color)
  }

  const black = new Float32Array([0, 0, 0, 1])
  function clearScreen() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.clearBufferfv(gl.COLOR, 0, black)
  }

  function updateStar(tide: Float32Array<ArrayBuffer>, steps: number) {
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, visitor)
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, tide)
    if (!steps || tide[26] < 0.001) return
    gl.useProgram(wake)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    const field = fields[current]
    gl.bindFramebuffer(gl.FRAMEBUFFER, field.fb)
    gl.viewport(0, 0, field.w, field.h)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, heatInstances)
    gl.disable(gl.BLEND)
  }

  function farSky(tide?: Float32Array) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb)
    gl.viewport(0, 0, scene.w, scene.h)
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (tide && star) drawStar(tide, true)
    gl.enable(gl.BLEND)
    gl.useProgram(universe)
    gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ZERO)
    fullscreen(scene, paths, sky)
    gl.disable(gl.BLEND)
  }

  function drawDebris(tide: Float32Array, start: number) {
    const streams = streamCount(tide)
    const clouds = vaporCount(tide)
    if (clouds) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, start + vaporStart, 4, clouds)
    if (streams) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, start, streamVertices, streams)
  }

  function drawStar(tide: Float32Array | undefined, behind: boolean) {
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, visitor)
    gl.useProgram(star)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
    if (tide) drawDebris(tide, behind ? rearStart : 0)
    const count = tide ? coreCount(tide) : 1
    if (count) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, streamVertices + (behind ? 4 : 0), 4, behind ? count : 2 * count)
    gl.disable(gl.BLEND)
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, frameBuffer)
  }

  async function prepareStar() {
    if (compact || star) return
    const shader = await import('./shaders/tides.wgsl?glsl')
    const [surface, heater] = await programs(gl, [shader.vs, shader.fs], [shader.footprint, shader.deposit])
    try {
      visitor = uniform(4 * uniformFloats)
      wake = heater
      star = surface
      // First use can specialize the blend state even after link.
      // A zero-initialized block gives this core zero radius.
      if (scene.w) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb)
        bind(3, nearGas)
        bind(6, vapor, gl.TEXTURE_3D)
        bind(8, volume.color)
        drawStar(undefined, true)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.flush()
      }
    } catch (error) {
      star = null
      gl.deleteProgram(surface)
      gl.deleteProgram(heater)
      throw error
    }
  }

  function beginMotes() {
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.useProgram(motes)
  }

  function cells(first: number, count: number) {
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, first, 4, count)
  }

  function scatter(frame: Float32Array, warm: boolean) {
    // A linked GL program can still stall at the first draw with a
    // new blend state. Keep one interior state, even on empty frames.
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    if (warm) {
      beginMotes()
      cells(4, 1) // first sheet, half-width 1
    } else {
      drawMotes(frame, cells, beginMotes)
    }
    gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ZERO)
  }

  async function prepareInterior(shadow?: Promise<void>) {
    if (interior) return
    const [shader, actor] = await Promise.all([
      import('./shaders/descent.wgsl?glsl'), import('./knuffi/gl.ts'),
    ])
    // Download on approach. Drivers without parallel linking can
    // block for several frames, so wait for the first black frame.
    if (shadow && !gl.getExtension('KHR_parallel_shader_compile')) await shadow
    const passes: Pair[] = [[quad, shader.interior], actor.shaders]
    // Eight-bit targets clip bright points before the world attenuates them.
    if (hdr) passes.push([shader.vs, shader.fs])
    const batch = await programs(gl, ...passes)
    const [world, performer, points] = batch
    try {
      singer = await actor.createSinger(gl, compact, performer, !hdr)
      motes = points ?? null
      interior = world
    } catch (error) {
      for (const program of batch) gl.deleteProgram(program)
      throw error
    }
  }

  return {
    name: 'WebGL 2',
    warmStar: !compact,
    fence() {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      if (!sync) return
      return () => {
        const status = gl.clientWaitSync(sync, 0, 0)
        gl.deleteSync(sync)
        return status === gl.TIMEOUT_EXPIRED
      }
    },
    prepare: (effect, shadow) => effect === 'star' ? prepareStar() : prepareInterior(shadow),
    descend(frame) {
      sceneDepth(true)
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, frameBuffer)
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, vault.uniforms(frame, !motes))
      // The first exposure in full shadow primes the world, one
      // cell and one face of the actor. Hold black until first light.
      const dark = frame[32] === -1
      if (interiorWarm && dark) return clearScreen()
      bind(2, sky)
      bind(6, vapor, gl.TEXTURE_3D)
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb)
      gl.viewport(0, 0, scene.w, scene.h)
      if (motes) scatter(frame, dark)
      gl.useProgram(interior)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (motes) gl.disable(gl.BLEND)
      singer.draw(frame, dark)
      interiorWarm = true
      if (dark) return clearScreen()
      post()
    },
    resize,
    draw(frame, craft, spin = DEFAULT_SPIN, _weight, tide) {
      if (frame[3] <= FULL_SHADOW) {
        // Keep the camera clock live through blackout and any wait for the interior.
        gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, frameBuffer)
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, lens.uniforms(frame, spin, 0))
        return clearScreen()
      }
      sceneDepth(false)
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
      if (tide && star) updateStar(tide, steps)
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, frameBuffer)
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, lens.uniforms(frame, spin, 0))
      bind(7, fields[current].color)
      bind(5, plasma)
      gl.useProgram(integrate)
      fullscreen(volume)
      bind(3, nearGas)
      bind(8, volume.color)
      const crop = drawHull(craft, frame[34])
      farSky(tide)
      const instances = strandCount(frame, compact)
      if (instances) {
        bind(10, strandGas)
        gl.useProgram(flares)
        gl.enable(gl.BLEND)
        gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
        const start = strandStart(instances, compact)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, start, strandVertices, instances)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, start + strandVertices, 4, instances * knotsPerStrand)
        gl.disable(gl.BLEND)
      }
      if (tide && star) drawStar(tide, false)
      if (crop) {
        // Resolving over transparent black premultiplies RGB by hull coverage.
        gl.useProgram(composite)
        gl.viewport(crop.x, crop.y, crop.side, crop.side)
        bind(1, tile.color)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.disable(gl.BLEND)
      }
      post()
    },
  }
}
