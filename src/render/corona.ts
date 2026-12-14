import type { FluidClock } from './flow.ts'
import coronaSource from '../corona.wgsl?raw'

export const coronaSize = [512, 144, 24] as const
const compactSize = [256, 80, 24] as const

export const layerSize = (compact: boolean) => (compact ? compactSize : coronaSize)

// Reuse each batch's last disk uniform. Both states now see the same
// time, including on frames with several vertical transport updates.
export async function createCorona(
  gpu: GPUDevice,
  repeat: GPUSampler,
  noise: GPUTextureView,
  fields: GPUTextureView[],
  clock: FluidClock,
  buffer: GPUBuffer,
  compact = false,
) {
  const size = layerSize(compact)
  // Favor adjacent azimuths in memory. Compact grids benefit from
  // extra neighbors in height, full-size grids from more in radius.
  const azimuths = gpu.limits.maxComputeInvocationsPerWorkgroup >= 256 ? 16 : 8
  const radii = compact ? 4 : 8
  const layers = compact ? 4 : 2
  const pipeline = await gpu.createComputePipelineAsync({
    label: 'Vertical gas transport',
    layout: 'auto',
    compute: {
      module: gpu.createShaderModule({ code: coronaSource }), entryPoint: 'evolve',
      constants: { azimuths, radii, layers },
    },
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
  const groups = fields.map((disk) =>
    views.map((prior, i) =>
      Array.from({ length: clock.slots }, (_, slot) =>
        gpu.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer, offset: slot * clock.stride, size: 16 } },
            { binding: 1, resource: prior },
            { binding: 2, resource: views[1 - i] },
            { binding: 3, resource: disk },
            { binding: 4, resource: repeat },
            { binding: 5, resource: noise },
          ],
        }),
      ),
    ),
  )
  let current = 0
  function advance(encoder: GPUCommandEncoder, disk: number, slot: number) {
    if (!clock.advancesColumn(slot)) return
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, groups[disk][current][slot])
    pass.dispatchWorkgroups(size[0] / azimuths, size[1] / radii, size[2] / layers)
    pass.end()
    current = 1 - current
  }
  return {
    textures,
    views,
    advance,
    get current() {
      return current
    },
  }
}
