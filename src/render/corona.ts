import type { FluidClock } from './flow.ts'
import coronaSource from '../corona.wgsl?raw'

export const coronaSize = [512, 144, 24] as const
const compactSize = [256, 80, 24] as const

export const layerSize = (compact: boolean) => compact ? compactSize : coronaSize

// The 3D state advances once after all planar substeps. Its two textures
// therefore swap independently of the vertically averaged disk.
export async function createCorona(
  gpu: GPUDevice,
  repeat: GPUSampler,
  noise: GPUTextureView,
  fields: GPUTextureView[],
  compact = false,
) {
  const size = layerSize(compact)
  const pipeline = await gpu.createComputePipelineAsync({
    label: 'Vertical gas transport',
    layout: 'auto',
    compute: { module: gpu.createShaderModule({ code: coronaSource }), entryPoint: 'evolve' },
  })
  const textures = [0, 1].map(() =>
    gpu.createTexture({
      dimension: '3d',
      format: 'rgba16float',
      size,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
    }),
  )
  const views = textures.map((t) => t.createView())
  const time = new Float32Array(4)
  const buffer = gpu.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const groups = fields.map((disk) =>
    views.map((prior, i) =>
      gpu.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer } },
          { binding: 1, resource: prior },
          { binding: 2, resource: views[1 - i] },
          { binding: 3, resource: disk },
          { binding: 4, resource: repeat },
          { binding: 5, resource: noise },
        ],
      }),
    ),
  )
  let current = 0
  function advance(encoder: GPUCommandEncoder, disk: number, clock: FluidClock, steps: number) {
    if (!steps) return current
    const last = ((steps - 1) * clock.stride) / 4
    time[0] = clock.data[last]
    // Seed directly from the warmed disk on startup or a clock reset.
    time[1] = steps === clock.slots ? 0 : steps * clock.data[last + 1]
    gpu.queue.writeBuffer(buffer, 0, time)
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, groups[disk][current])
    pass.dispatchWorkgroups(size[0] / 8, size[1] / 4, size[2] / 4)
    pass.end()
    current = 1 - current
    return current
  }
  return { textures, views, advance }
}
