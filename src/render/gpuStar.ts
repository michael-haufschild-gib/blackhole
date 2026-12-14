import { uniformFloats } from './inspiral.ts'
import { coreCount, heatInstances, rearStart, streamCount, streamVertices, vaporCount, vaporStart } from './tides.ts'

export async function createStar(
  gpu: GPUDevice, sampler: GPUSampler, vapor: GPUTextureView,
) {
  const { default: code } = await import('../shaders/tides.wgsl?raw')
  const module = gpu.createShaderModule({ label: 'Tidal disruption', code })
  const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one' }
  const targets = [{ format: 'rgba16float' as const, blend: { color: add, alpha: add } }]
  const color: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
  const alpha: GPUBlendComponent = { srcFactor: 'zero', dstFactor: 'one' }
  const [star, wake] = await Promise.all([
    gpu.createRenderPipelineAsync({
      label: 'Stellar stream', layout: 'auto', primitive: { topology: 'triangle-strip' },
      vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba16float', blend: { color, alpha } }] },
    }),
    gpu.createRenderPipelineAsync({
      label: 'Stellar heating', layout: 'auto', primitive: { topology: 'triangle-strip' },
      vertex: { module, entryPoint: 'footprint' },
      fragment: { module, entryPoint: 'deposit', targets },
    }),
  ])
  const buffer = gpu.createBuffer({ size: 4 * uniformFloats, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const state = { binding: 0, resource: { buffer } }
  const heat = gpu.createBindGroup({ layout: wake.getBindGroupLayout(0), entries: [state] })
  let group: GPUBindGroup
  let cores = 0, streams = 0, clouds = 0
  return {
    resize(volume: GPUTextureView, nearGas: GPUTextureView) {
      group = gpu.createBindGroup({
        layout: star.getBindGroupLayout(0),
        entries: [state, { binding: 3, resource: nearGas }, { binding: 4, resource: sampler },
          { binding: 6, resource: vapor }, { binding: 8, resource: volume }],
      })
    },
    update(encoder: GPUCommandEncoder, disk: GPUTextureView, data: Float32Array<ArrayBuffer>, steps: number) {
      gpu.queue.writeBuffer(buffer, 0, data)
      cores = coreCount(data)
      streams = streamCount(data)
      clouds = vaporCount(data)
      if (!steps || data[26] < 0.001) return
      // Add a local impulse to the most recent solution. The next
      // advection transports it even after the visitor has gone.
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: disk, loadOp: 'load', storeOp: 'store' }],
      })
      pass.setPipeline(wake)
      pass.setBindGroup(0, heat)
      pass.draw(4, heatInstances)
      pass.end()
    },
    behind(render: GPURenderPassEncoder) {
      render.setPipeline(star)
      render.setBindGroup(0, group)
      if (clouds) render.draw(4, clouds, rearStart + vaporStart)
      if (streams) render.draw(streamVertices, streams, rearStart)
      if (cores) render.draw(4, cores, streamVertices + 4)
    },
    draw(render: GPURenderPassEncoder) {
      render.setPipeline(star)
      render.setBindGroup(0, group)
      if (clouds) render.draw(4, clouds, vaporStart)
      if (streams) render.draw(streamVertices, streams)
      // Surface and interior. The second quad only covers pixels inside the star.
      if (cores) render.draw(4, 2 * cores, streamVertices)
    },
  }
}
