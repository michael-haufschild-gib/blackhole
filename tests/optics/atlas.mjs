import space from '../../src/space.wgsl?raw'
import { LUT_SIZE as n, OBSERVER_ROW as row } from '../../src/geodesics.ts'

// At a tangent, atan2 divided by pi/2 can land just to either side of
// the last column. A zero interpolation weight can conceal a bad fetch.
// Count taps outside the atlas as well as checking the returned value.
const probe = `
@group(0) @binding(10) var<storage,read_write> results: array<vec2f>;
var<private> invalid: f32;
fn checked(t:texture_2d<f32>, p:vec2i, lod:i32) -> vec4f {
  if (any(p<vec2i(0)) || any(p>=vec2i(textureDimensions(t)))) {
    invalid += 1.0;
    return vec4f(0.0);
  }
  return textureLoad(t,p,lod);
}
@compute @workgroup_size(1)
fn probe(@builtin(global_invocation_id) id:vec3u) {
  let value = path(results[id.x]);
  results[id.x] = vec2f(value,invalid);
}`

function cases(atlas) {
  const rows = [0, row - 1, row, row + 51, row + 176, n - 2]
  return rows.flatMap((y) =>
    [0, n - 1.25, n - 1, n - 1 + 1 / 8192].map((x) => {
      const i = y * n + Math.floor(x)
      const value = x >= n - 1 ? atlas[i] : atlas[i] + (atlas[i + 1] - atlas[i]) * (x % 1)
      return { x, y, value }
    }),
  )
}

export async function checkAtlas(device, atlas) {
  const samples = cases(atlas)
  const xy = new Float32Array(samples.flatMap(({ x, y }) => [x, y]))
  const code = space.replaceAll('textureLoad(paths,', 'checked(paths,') + probe
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto',
    compute: { module: device.createShaderModule({ code }), entryPoint: 'probe' },
  })
  const size = xy.byteLength
  const texture = device.createTexture({
    size: [n, n],
    format: 'r32float',
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
  })
  const buffer = device.createBuffer({
    size,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  })
  const read = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
  try {
    device.queue.writeTexture({ texture }, atlas, { bytesPerRow: n * 4 }, [n, n])
    device.queue.writeBuffer(buffer, 0, xy)
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 1, resource: texture.createView() },
        { binding: 10, resource: { buffer } },
      ],
    })
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(samples.length)
    pass.end()
    encoder.copyBufferToBuffer(buffer, 0, read, 0, size)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const data = new Float32Array(read.getMappedRange())
    samples.forEach(({ x, y, value }, i) => {
      if (data[2 * i + 1] !== 0) throw Error(`Off-atlas texture access at ${x}, ${y}`)
      if (!(Math.abs(data[2 * i] - value) < 2e-6)) throw Error(`Incorrect atlas endpoint at ${x}, ${y}`)
    })
  } finally {
    for (const asset of [texture, buffer, read]) asset.destroy()
  }
}
