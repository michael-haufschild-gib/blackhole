import { clamp, smooth } from '../flight/geometry.ts'

export const levels = 6

// A phone's smallest levels span a large fraction of the frame.
// Taper the far tail of the scattering kernel in angular space.
// Keep the downsampled mean in alpha for the local contrast filter.
export function scatter(w: number, h: number): [number, number, number, number] {
  const r = smooth(clamp((Math.min(w, h) - 4) / 22, 0, 1))
  return [0.563 + r * 0.274, 0.599 + r * 0.256, 0.619 + r * 0.243, 0]
}

export const blend: GPUBlendComponent = { srcFactor: 'constant', dstFactor: 'one-minus-constant' }

export function pyramid(
  w: number, h: number, scene: GPUTextureView, down: GPURenderPipeline, up: GPURenderPipeline,
  target: (w: number, h: number) => GPUTextureView,
  bind: (pipeline: GPURenderPipeline, source: GPUTextureView) => GPUBindGroup,
) {
  const chain: ((encoder: GPUCommandEncoder) => void)[] = []
  let previous = scene
  function layer(view: GPUTextureView, pipeline: GPURenderPipeline, color?: GPUColor) {
    const group = bind(pipeline, previous)
    const attachment: GPURenderPassColorAttachment = { view, loadOp: color ? 'load' : 'clear', storeOp: 'store' }
    const pass = { colorAttachments: [attachment] }
    chain.push(encoder => {
      const render = encoder.beginRenderPass(pass)
      render.setPipeline(pipeline)
      render.setBindGroup(0, group)
      if (color) render.setBlendConstant(color)
      render.draw(3)
      render.end()
    })
    previous = view
  }
  // Expand back into the same views, one at a time. The source
  // is always one level smaller than the blend destination.
  const views = []
  for (let i = 0; i < levels; i++) {
    w = Math.max(1, w >> 1)
    h = Math.max(1, h >> 1)
    const view = target(w, h)
    layer(view, down)
    views.push({ view, color: scatter(w, h) })
  }
  for (let i = levels - 1; i > 0; i--) layer(views[i - 1].view, up, views[i].color)
  return { output: previous, chain }
}
