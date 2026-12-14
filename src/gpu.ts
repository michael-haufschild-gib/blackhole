import type { Assets, Renderer } from './renderer.ts'
import { FULL_SHADOW } from './flight/descent.ts'
import { shipFloats } from './flight/chase.ts'
import { Vault } from './render/vault.ts'
import { Lens, DEFAULT_SPIN } from './render/lens.ts'
import { tracer, transmission } from './render/tracer.ts'
import { LUT_SIZE } from './geodesics.ts'
import { FluidClock, gridSize, volumeSize, strandCount, strandStart, strandVertices, knotsPerStrand } from './render/flow.ts'
import { createMotes } from './render/motes.ts'
import { pyramid, blend } from './render/bloom.ts'
import { createVapor } from './render/vapor.ts'
import { createStar } from './render/gpuStar.ts'
import { createCorona } from './render/corona.ts'
import spaceSource from './space.wgsl?raw'
import prominenceSource from './shaders/prominence.wgsl?raw'
import postSource from './post.wgsl?raw'
import quadSource from './quad.wgsl?raw'
import shipSource from './ship.wgsl?raw'
import fluidSource from './fluid.wgsl?raw'

const hdr = 'rgba16float'
const depthFormat = 'depth24plus'
const shipSamples = 4

// Use the 3D simulation for both the primary image and its lensed copies.
// The WGSL source retains its analytic fallback for WebGL.
const withCorona = (source: string) => source.replace(
  /fn\s+transport\s*\([^)]*\)\s*->\s*vec4f\s*\{[^}]*\}/,
  `@group(0) @binding(9) var corona: texture_3d<f32>;
  fn transport(uv:vec3f) -> vec4f {
    let edge = 0.5/vec2f(textureDimensions(corona).yz);
    let yz = clamp(uv.yz,edge,vec2f(1.0)-edge);
    return textureSampleLevel(corona,linearRepeat,vec3f(uv.x,yz),0.0);
  }`,
)

export async function createGPU(
  canvas: HTMLCanvasElement,
  assets: Assets,
  lost: () => void,
): Promise<Renderer> {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) throw new Error('WebGPU adapter unavailable')
  const gpu = await adapter.requestDevice()
  try {
    return await initialize(canvas, assets, gpu, lost)
  } catch (error) {
    gpu.destroy()
    throw error
  }
}

async function initialize(canvas: HTMLCanvasElement, assets: Assets, gpu: GPUDevice, lost: () => void): Promise<Renderer> {
  const { compact } = assets
  gpu.pushErrorScope('validation')
  const screenFormat = navigator.gpu.getPreferredCanvasFormat()
  const quad = gpu.createShaderModule({ code: quadSource, label: 'Fullscreen triangle' })
  const ship = gpu.createShaderModule({ code: shipSource, label: 'Spacecraft' })
  const common = withCorona(spaceSource)
  const space = gpu.createShaderModule({ code: common, label: 'Geodesics' })
  const fluid = gpu.createShaderModule({ code: fluidSource, label: 'Disk advection' })
  const post = gpu.createShaderModule({ code: postSource, label: 'Lens' })
  const sampler = gpu.createSampler({ minFilter: 'linear', magFilter: 'linear' })
  const repeat = gpu.createSampler({
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    addressModeW: 'repeat',
    minFilter: 'linear',
    magFilter: 'linear',
    mipmapFilter: 'linear',
  })

  // The atlas needs unfilterable-float. A manual layout keeps this working
  // on integrated GPUs without requesting the optional float32-filterable.
  const atmosphere = gpu.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: {} },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '3d' } },
      { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 8, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 9, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '3d' } },
    ],
  })
  function fullscreen(
    module: GPUShaderModule,
    entryPoint: string,
    format: GPUTextureFormat = hdr,
    blend?: GPUBlendState,
  ) {
    const targets = entryPoint === 'volumePass' ? [{ format }, { format }] : [{ format, blend }]
    return gpu.createRenderPipelineAsync({
      label: module.label + ' ' + entryPoint,
      layout:
        module === space && entryPoint === 'fs'
          ? gpu.createPipelineLayout({ bindGroupLayouts: [atmosphere] })
          : 'auto',
      vertex: { module: quad, entryPoint: 'vs' },
      fragment: { module, entryPoint, targets },
    })
  }
  const arcs = gpu.createShaderModule({ code: withCorona(prominenceSource), label: 'Plasma filaments' })
  const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
  const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
  const pipelines = Promise.all([
    gpu.createRenderPipelineAsync({
      label: 'Prominences',
      layout: 'auto',
      primitive: { topology: 'triangle-strip' },
      vertex: { module: arcs, entryPoint: 'vs' },
      fragment: { module: arcs, entryPoint: 'fs', targets: [{ format: hdr, blend: { color: add, alpha: add } }] },
    }),
    fullscreen(space, 'fs', hdr, transmission),
    fullscreen(space, 'volumePass'),
    fullscreen(fluid, 'evolve'),
    fullscreen(post, 'down'),
    fullscreen(post, 'up', hdr, { color: blend, alpha: blend }),
    fullscreen(post, 'finish', screenFormat),
    fullscreen(post, 'copyMip', 'rgba8unorm'),
    fullscreen(post, 'copyMip', 'r8unorm'),
    fullscreen(post, 'copyMip', hdr, { color: over, alpha: over }),
    gpu.createRenderPipelineAsync({
      label: 'Ship',
      layout: 'auto',
      multisample: { count: shipSamples },
      vertex: {
        module: ship,
        entryPoint: 'vs',
        buffers: [
          {
            arrayStride: 48,
            attributes: [0, 1, 2, 3].map((shaderLocation) => ({
              shaderLocation,
              offset: 12 * shaderLocation,
              format: 'float32x3' as const,
            })),
          },
        ],
      },
      depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
      fragment: { module: ship, entryPoint: 'fs', targets: [{ format: hdr }] },
    }),
  ])
  function buffer(size: number, usage: GPUBufferUsageFlags) {
    return gpu.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST })
  }
  const lens = new Lens()
  const vault = new Vault()
  const frame = buffer(Math.max(lens.byteLength, vault.byteLength), GPUBufferUsage.UNIFORM)
  const motion = buffer(4 * shipFloats, GPUBufferUsage.UNIFORM)
  const vertices = buffer(assets.mesh.vertices.byteLength, GPUBufferUsage.VERTEX)
  const indices = buffer(assets.mesh.indices.byteLength, GPUBufferUsage.INDEX)
  const indexCount = assets.mesh.indices.length
  gpu.queue.writeBuffer(vertices, 0, assets.mesh.vertices)
  gpu.queue.writeBuffer(indices, 0, assets.mesh.indices)

  const atlas = gpu.createTexture({
    format: 'r32float',
    size: [LUT_SIZE, LUT_SIZE],
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  gpu.queue.writeTexture({ texture: atlas }, assets.atlas, { bytesPerRow: LUT_SIZE * 4 }, [
    LUT_SIZE,
    LUT_SIZE,
  ])
  function image(source: ImageBitmap, format: 'rgba8unorm' | 'r8unorm') {
    const { width, height } = source
    const texture = gpu.createTexture({
      format,
      size: [width, height],
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      mipLevelCount: 1 + Math.min(8, Math.floor(Math.log2(Math.min(width, height)))),
    })
    gpu.queue.copyExternalImageToTexture({ source }, { texture }, [width, height])
    return texture
  }
  const sky = image(assets.sky, 'rgba8unorm')
  // fibers() reads only red. Keep all nine levels of this scalar field.
  const plasma = image(assets.plasma, 'r8unorm')
  function bind(pipeline: GPURenderPipeline, ...inputs: (GPUBindingResource | null)[]) {
    const entries = inputs.flatMap((resource, binding) => (resource ? [{ resource, binding }] : []))
    return gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries })
  }
  // The simulation grid is independent of viewport and render resolution.
  const clock = new FluidClock(gpu.limits.minUniformBufferOffsetAlignment)
  const clocks = buffer(clock.data.byteLength, GPUBufferUsage.UNIFORM)
  const fields = Array.from({ length: 2 }, () =>
    gpu
      .createTexture({
        size: gridSize(compact),
        format: hdr,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      })
      .createView(),
  )
  const noise = createVapor(gpu, assets)
  const [corona, [flares, scene, integrate, evolve, down, up, finish, skyMip, plasmaMip, composite, model]] = await Promise.all([
    createCorona(gpu, repeat, noise, fields, clock, clocks, compact),
    pipelines,
  ])
  const stepGroups = fields.map((source) =>
    Array.from({ length: clock.slots }, (_, i) =>
      bind(
        evolve,
        { buffer: clocks, offset: i * clock.stride, size: 16 },
        source,
        null,
        null,
        repeat,
        null,
        noise,
      ),
    ),
  )
  const volumeGroups = fields.map((source) =>
    corona.views.map((air) =>
      bind(integrate, { buffer: frame }, null, null, null, repeat, plasma.createView(), noise, source, null, air),
    ),
  )
  const sceneInputs = [
    { buffer: frame },
    atlas.createView(),
    sky.createView(),
    null,
    repeat,
    plasma.createView(),
    noise,
  ]
  let current = 0
  let shipGroup: GPUBindGroup
  const projection = new Float32Array(shipFloats)
  let side = 0,
    color: GPUTextureView,
    depth: GPUTextureView,
    resolved: GPUTextureView,
    overlay: GPUBindGroup

  // Size the MSAA crop from the projected diameter, including while
  // pulling away or handing the controls back to the pilot. Fixed size
  // classes avoid reallocating textures on every frame of a camera move.
  const hullTargets: GPUTexture[] = []
  function prepareHull(diameter: number) {
    const { width: w, height: h } = canvas
    const span = diameter <= 0.05 ? 0.062 : diameter <= 0.18 ? 0.22 : 0.45
    const need = Math.min(w, h, Math.ceil(h * span) + 2)
    if (side === need) return
    side = need
    hullTargets.forEach(t => t.destroy())
    hullTargets.length = 0
    function square(format: GPUTextureFormat, sampleCount: number) {
      const texture = gpu.createTexture({
        size: [side, side], format, sampleCount,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | (sampleCount === 1 ? GPUTextureUsage.TEXTURE_BINDING : 0),
      })
      hullTargets.push(texture)
      return texture.createView()
    }
    color = square(hdr, shipSamples)
    depth = square(depthFormat, shipSamples)
    resolved = square(hdr, 1)
    overlay = bind(composite, null, resolved, null, null, sampler)
  }
  function drawShip(encoder: GPUCommandEncoder, data: Float32Array) {
    // Reproject the original clip coordinates into a small, pixel-aligned
    // region. Retain the fractional motion within it and the original Z/W.
    const w = canvas.width,
      h = canvas.height
    const cx = data[12] / data[15],
      cy = data[13] / data[15]
    const x = Math.max(0, Math.min(w - side, Math.round(((1 + cx) * w - side) / 2)))
    const y = Math.max(0, Math.min(h - side, Math.round(((1 - cy) * h - side) / 2)))
    projection.set(data)
    for (let i = 0; i < 16; i += 4) {
      projection[i] = (w * data[i] + (w - 2 * x - side) * data[i + 3]) / side
      projection[i + 1] = (h * data[i + 1] + (2 * y + side - h) * data[i + 3]) / side
    }
    // Convert reflection directions from the cropped projection.
    projection[31] = side
    gpu.queue.writeBuffer(motion, 0, projection)
    // Resolving over transparent black yields premultiplied color and
    // fractional coverage for the narrow struts and panel edges.
    const render = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: color,
          resolveTarget: resolved,
          loadOp: 'clear',
          storeOp: 'discard',
          clearValue: [0, 0, 0, 0],
        },
      ],
      depthStencilAttachment: {
        view: depth,
        depthLoadOp: 'clear',
        depthClearValue: 1,
        depthStoreOp: 'discard',
      },
    })
    render.setPipeline(model)
    render.setBindGroup(0, shipGroup)
    render.setVertexBuffer(0, vertices)
    render.setIndexBuffer(indices, 'uint32')
    render.drawIndexed(indexCount)
    render.end()
    return { x, y }
  }
  let star: Awaited<ReturnType<typeof createStar>> | undefined
  let singer: Awaited<ReturnType<typeof import('./knuffi/gpu.ts').createSinger>>
  let motes: Awaited<ReturnType<typeof createMotes>>
  let interior: GPURenderPipeline
  let interiorWarm = false
  let portal: GPUBindGroup
  let nearGas: GPUTextureView
  let flareGroups: GPUBindGroup[][]
  function attachment(view: GPUTextureView): GPURenderPassColorAttachment {
    return { view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }
  }
  function pass(
    encoder: GPUCommandEncoder,
    view: GPUTextureView,
    pipeline: GPURenderPipeline,
    group: GPUBindGroup,
    crop?: { x: number; y: number },
    strands?: GPUBindGroup,
    instances = 0,
    visitor = false,
  ) {
    const colorAttachments = [attachment(view)]
    if (pipeline === integrate) colorAttachments.push(attachment(nearGas))
    const render = encoder.beginRenderPass({ colorAttachments })
    if (visitor) star?.behind(render)
    render.setPipeline(pipeline)
    render.setBindGroup(0, group)
    render.draw(3)
    if (strands && instances) {
      render.setPipeline(flares)
      render.setBindGroup(0, strands)
      const start = strandStart(instances, compact)
      render.draw(strandVertices, instances, start)
      render.draw(4, instances * knotsPerStrand, start + strandVertices)
    }
    if (visitor) star?.draw(render)
    if (crop) {
      render.setPipeline(composite)
      render.setBindGroup(0, overlay)
      render.setViewport(crop.x, crop.y, side, side, 0, 1)
      render.draw(3)
    }
    render.end()
  }
  const init = gpu.createCommandEncoder()
  for (const [texture, mip] of [[sky, skyMip], [plasma, plasmaMip]] as const) {
    let prev = texture.createView({ baseMipLevel: 0, mipLevelCount: 1 })
    for (let level = 1; level < texture.mipLevelCount; level++) {
      const next = texture.createView({ baseMipLevel: level, mipLevelCount: 1 })
      pass(init, next, mip, bind(mip, null, prev, null, null, sampler))
      prev = next
    }
  }
  gpu.queue.submit([init.finish()])
  const error = await gpu.popErrorScope()
  if (error) throw error
  const traced = compact ? undefined : await tracer(gpu, quad, atmosphere, common, hdr)
  let performanceMode = false
  const ctx = canvas.getContext('webgpu')!
  ctx.configure({ device: gpu, format: screenFormat, alphaMode: 'opaque' })
  void gpu.lost.then((info) => {
    if (info.reason !== 'destroyed') lost()
  })
  const targets: GPUTexture[] = []
  let bloom: ReturnType<typeof pyramid>
  let full: GPUTextureView, volume: GPUTextureView, sceneGroups: GPUBindGroup[][], output: GPUBindGroup

  function present(encoder: GPUCommandEncoder) {
    for (const draw of bloom.chain) draw(encoder)
    pass(encoder, ctx.getCurrentTexture().createView(), finish, output)
    gpu.queue.submit([encoder.finish()])
  }

  function clearScreen(encoder: GPUCommandEncoder) {
    const screen = ctx.getCurrentTexture().createView()
    encoder.beginRenderPass({ colorAttachments: [attachment(screen)] }).end()
    gpu.queue.submit([encoder.finish()])
  }

  return {
    name: 'WebGPU',
    async prepare(effect, shadow) {
      if (effect === 'star') {
        if (compact || star) return
        const visitor = await createStar(gpu, repeat, noise)
        visitor.resize(volume, nearGas)
        star = visitor
      } else if (!interior) {
        const [{ default: code }, { createSinger }] = await Promise.all([
          import('./shaders/descent.wgsl?raw'), import('./knuffi/gpu.ts'),
        ])
        // Prepare the performer on approach. Even asynchronous world
        // translation can hold up submissions, so start it in shadow.
        const performer = await createSinger(gpu, compact)
        await shadow
        const module = gpu.createShaderModule({ code, label: 'Descent' })
        // Let the driver translate the large world shader before
        // requesting both interior pipelines.
        await module.getCompilationInfo()
        const [world, points] = await Promise.all([
          fullscreen(module, 'interior', hdr, transmission),
          createMotes(gpu, module, frame),
        ])
        portal = bind(world, { buffer: frame }, null, sky.createView(), null, repeat, null, noise)
        singer = performer
        motes = points
        interior = world
      }
    },
    descend(data) {
      gpu.queue.writeBuffer(frame, 0, vault.uniforms(data))
      const encoder = gpu.createCommandEncoder()
      // Warm the first interior exposure while dark. Visual time
      // stays at one until the first point of light.
      if (interiorWarm && data[32] === -1) return clearScreen(encoder)
      const render = encoder.beginRenderPass({ colorAttachments: [attachment(full)] })
      motes(render, data)
      render.setPipeline(interior)
      render.setBindGroup(0, portal)
      render.draw(3)
      render.end()
      singer.draw(encoder, full, data, canvas.width, canvas.height)
      present(encoder)
      interiorWarm = true
    },
    canTrace: !!traced,
    submitted: () => gpu.queue.onSubmittedWorkDone(),
    resize(w, h, quality?: string) {
      performanceMode = quality === 'Performance'
      targets.forEach((t) => t.destroy())
      targets.length = 0
      function target(width: number, height: number, label?: string) {
        const texture = gpu.createTexture({
          label,
          size: [width, height],
          format: hdr,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        })
        targets.push(texture)
        return texture.createView()
      }
      full = target(w, h, 'Scene radiance')
      const size = volumeSize(w, h, quality, compact)
      nearGas = target(...size, 'Gas to hull')
      volume = target(...size, 'Disk integral')
      star?.resize(volume, nearGas)
      shipGroup = bind(model, { buffer: motion }, null, null, nearGas, sampler, null, null, null, volume)
      flareGroups = fields.map((source) =>
        corona.views.map((air) =>
          bind(flares, { buffer: frame }, null, null, nearGas, repeat, null, noise, source, null, air),
        ),
      )
      sceneGroups = fields.map((source) =>
        corona.views.map((air) => bind(scene, ...sceneInputs, source, volume, air)),
      )
      bloom = pyramid(w, h, full, down, up, target, (pipeline, source) =>
        bind(pipeline, null, source, null, null, sampler))
      output = bind(finish, { buffer: frame }, full, bloom.output, nearGas, sampler)
    },
    draw(data, shipData, spin = DEFAULT_SPIN, weight = 1, tide) {
      const useTrace = traced && !performanceMode && weight > 0 && Math.abs(spin) >= 0.0001
      const pipeline = useTrace ? traced : scene
      gpu.queue.writeBuffer(frame, 0, lens.uniforms(data, spin, useTrace ? weight : 0))
      const encoder = gpu.createCommandEncoder()
      if (data[3] <= FULL_SHADOW) return clearScreen(encoder)
      const steps = clock.update(data)
      if (steps) {
        gpu.queue.writeBuffer(clocks, 0, clock.data.buffer, 0, steps * clock.stride)
        for (let i = 0; i < steps; i++) {
          pass(encoder, fields[1 - current], evolve, stepGroups[current][i])
          current = 1 - current
          corona.advance(encoder, current, i)
        }
      }
      if (tide) star?.update(encoder, fields[current], tide, steps)
      const air = corona.current
      pass(encoder, volume, integrate, volumeGroups[current][air])
      if (shipData) prepareHull(data[34])
      const crop = shipData ? drawShip(encoder, shipData) : undefined
      const instances = strandCount(data, compact)
      pass(encoder, full, pipeline, sceneGroups[current][air], crop, flareGroups[current][air], instances, !!tide)
      present(encoder)
    },
  }
}
