// Keep just +X, -X, +Y or -Y when all rays land in that half.
// A turn of 0.054 and axial shear of 0.079 together move a unit
// ray by <= hypot(0.054,0.079) < 0.096 along either coordinate.
function halfSheet(frame: Float32Array, x: number, y: number) {
  const i = Number(Math.abs(frame[12]) < Math.abs(frame[13]))
  const center = frame[i+12]
  const spread = x*Math.abs(frame[i+4]) + y*Math.abs(frame[i+8])
  if (Math.abs(center) <= spread + 0.097*Math.sqrt(1 + x*x + y*y)) return 0
  return 1 + 2*i + Number(center < 0)
}

// The active range is nine equally spaced sheets in either direction.
// A layer at depth z projects to |uv| <= 2.7 * min(z*tan(angle),
// sqrt(9²-z²)). Include every cell along the sweep from k to k+1
// to keep the bounds independent of the fractional GPU clock.
export function drawMotes(
  frame: Float32Array,
  draw: (first: number, count: number) => void,
  begin?: () => void,
) {
  const t = -frame[32]
  if (t <= 5.5 || (t >= 29.5 && t <= 39.7) || frame[18] >= -4.3) return false
  begin?.()
  const y = frame[11], x = frame[7] * y
  const side = halfSheet(frame, x, y)
  const center = -frame[14]
  const spread = x * Math.abs(frame[6]) + y * Math.abs(frame[10]) + 1e-5
  const depth = Math.abs(center) - spread
  // At a side view, constrain only by the sphere. Else the most
  // oblique corner also bounds the other rays. Drift adds <0.079.
  const slope = depth > 0 ? Math.sqrt(Math.max(0, (1 + x*x + y*y) / (depth*depth) - 1)) + 0.08 : Infinity
  for (let k = 0; k < 9; k++) {
    const r = Math.ceil(2.7 * Math.min(Math.sqrt(81 - k*k), (k+1) * slope) + 0.001)
    const count = (side ? 2 : 4)*r*r
    // Encode the half, sheet (0..17) and radius (1..25) in the first vertex.
    const first = 4096*side + 128*k + 4*r
    if (center + spread > 0) draw(first, count)
    if (center - spread < 0) draw(first + 128*9, count)
  }
  return true
}

export async function createMotes(gpu: GPUDevice, module: GPUShaderModule, frame: GPUBuffer) {
  const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one' }
  const pipeline = await gpu.createRenderPipelineAsync({
    label: 'Drifting motes', layout: 'auto', primitive: { topology: 'triangle-strip' },
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba16float', blend: { color: add, alpha: add } }] },
  })
  const group = gpu.createBindGroup({
    layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: frame } }],
  })
  return (render: GPURenderPassEncoder, data: Float32Array) => {
    drawMotes(data, (first, count) => render.draw(4, count, first), () => {
      render.setPipeline(pipeline)
      render.setBindGroup(0, group)
    })
  }
}
