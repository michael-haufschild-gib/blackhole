import source from '../../src/shaders/prominence.wgsl?raw'
import { lowPass } from './poses.mjs'
import { strandCount, strandStart, strandVertices } from '../../src/render/flow.ts'

// The same strip edge must stay on the same side of the centerline.
// When it folds over, its triangles reverse winding, drawing a hard
// rectangular patch on an otherwise soft crest. Accumulate the light
// from each winding separately, with every strand excited.
const winding = `
@fragment fn probe(s:Strand, @builtin(front_facing) inverted:bool) -> @location(0) vec4f {
  let light = s.light*(1.0-smoothstep(0.57,1.0,abs(s.params.x)));
  return select(vec4f(light.r,0.0,light.b,0.0),vec4f(0.0,light.r,light.b,0.0),inverted);
}`

export async function checkProjection(device, compact) {
  const module = device.createShaderModule({ code: source + winding })
  const size = [384, 240]
  const format = 'rgba16float'
  const add = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'probe', targets: [{ format, blend: { color: add, alpha: add } }] },
    primitive: { topology: 'triangle-strip' },
  })
  const field = device.createTexture({
    size: [1, 1],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  device.queue.writeTexture({ texture: field }, new Uint8Array([180, 180, 180, 220]), {}, [1, 1])
  const frame = device.createBuffer({ size: 144, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: frame } },
      { binding: 4, resource: device.createSampler() },
      { binding: 7, resource: field.createView() },
    ],
  })
  const texture = device.createTexture({
    size,
    format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  })
  const bytesPerRow = size[0] * 8
  const buffer = device.createBuffer({
    size: bytesPerRow * size[1],
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })
  async function draw(data) {
    device.queue.writeBuffer(frame, 0, data)
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: texture.createView(), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
      ],
    })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    const instances = strandCount(data, compact)
    pass.draw(strandVertices, instances, strandStart(instances, compact))
    pass.end()
    encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, size)
    device.queue.submit([encoder.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    const pixels = new Float16Array(buffer.getMappedRange())
    let total = 0,
      folded = 0,
      blue = 0
    for (let i = 0; i < pixels.length; i += 4) {
      total += pixels[i]
      folded += pixels[i + 1]
      blue += pixels[i + 2]
    }
    buffer.unmap()
    return { total, folded, ratio: folded / total, blue }
  }

  const rows = []
  try {
    for (const [time, yaw] of [
      [7, 0],
      [12, -75],
      [12, -135],
      [12, 90],
      [19, -95],
      [28, 0],
    ]) {
      const data = lowPass(time, size[0], size[1], yaw)
      rows.push({ time, yaw, ...await draw(data) })
    }
    // Follow the secondary pressure wave across the disk. Keeping
    // the field fixed separates light at the crest from advection.
    for (const time of [7, 12, 19, 28]) {
      const data = lowPass(time, size[0], size[1])
      const yaw = 0.369 * data[23] + 2.8272 * Math.log(0.23 * 5.8) - 0.45
      const x = Math.sin(yaw), z = Math.cos(yaw)
      data.set([7.4 * x, 0.24, 7.4 * z])
      data.set([z, 0, -x], 4)
      data.set([0, 1, 0], 8)
      data.set([-x, 0, -z], 12)
      data[35] = 0
      const quiet = await draw(data)
      data[35] = 1
      rows.push({ time, yaw, quiet: quiet.blue, ...await draw(data) })
    }
    return rows
  } finally {
    for (const resource of [texture, field, frame, buffer]) resource.destroy()
  }
}
