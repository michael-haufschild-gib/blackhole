import { Lens } from '../../src/render/lens.ts'
import { basis } from '../../src/flight/geometry.ts'
import { fixedPose } from './poses.mjs'
import { centerLight } from './transfer.mjs'
import scene from '../../src/space.wgsl?raw'
import solver from '../../src/shaders/kerr.wgsl?raw'

// Exercise the production solver directly. No disk opacity, unresolved
// photon ring or tone mapping can hide an incorrect photon trajectory.
const probe = `
@group(0) @binding(10) var<storage,read_write> rays:array<vec4f>;
@compute @workgroup_size(64) fn checkRay(@builtin(global_invocation_id) id:vec3u) {
  let i = 2u * id.x;
  if (i >= arrayLength(&rays)) { return; }
  let a = rays[i];
  let b = rays[i+1];
  let ray = traceKerr(a.xyz,b.xyz,a.w,b.w);
  rays[i] = vec4f(ray.sky,ray.L);
  rays[i+1] = ray.hit[0];
}`

// Compare numerical escape with spherical photon orbits, including rays
// 0.3% either side of the curve. In this band a short step cap creates a
// spurious extra dark crescent at near-extreme spin.
function sampleCone(lens, R, inclination, spin, rays, samples) {
  const c = Math.cos(inclination),
    s = Math.sin(inclination)
  const frame = new Float32Array([0, 0.5 * c * R, 0.5 * s * R])
  const map = lens.uniforms(frame, spin, 1)
  for (let i = 0; i <= 128; i += 4) {
    const x = (i - 64) / 64
    const y = Math.sqrt(1 - x * x) * (i % 8 === 0 ? 1 : -1)
    const boundary = map[36] - map[40 + (spin < 0 ? 128 - i : i)]
    for (const offset of [-0.85, -0.15, -0.003, 0.003, 0.035, 0.23, 0.79, 1.1, 2.1]) {
      const angle = Math.min(3.14, boundary * (1 + offset))
      const tangent = Math.sin(angle),
        radial = -Math.cos(angle)
      rays.push(0, c, s, R, x * tangent, c * radial + y * tangent * s, s * radial - y * tangent * c, spin)
      samples.push({ R, inclination, spin, x, offset, captured: angle < boundary })
    }
  }
}

function grid() {
  const lens = new Lens()
  const rays = [],
    samples = []
  for (const R of [4.16, 7.02, 15.2, 39.3, 144]) {
    for (const inc of [0, 0.13, 1.07, Math.PI * 0.5, Math.PI - 0.4]) {
      for (const spin of [0, -0.6, 0.6, 0.95, 0.999]) sampleCone(lens, R, inc, spin, rays, samples)
    }
  }
  return { data: new Float32Array(rays), samples }
}

function verify(data, samples) {
  let crossings = 0
  samples.forEach((sample, i) => {
    const ray = data.subarray(8 * i, 8 * i + 8)
    const norm = Math.hypot(ray[0], ray[1], ray[2])
    if (!ray.every(Number.isFinite) || Math.abs(norm - Number(!sample.captured)) > 1e-4) {
      throw Error('Wrong Kerr sky direction or capture at ' + JSON.stringify(sample))
    }
    if (ray[6] < 1 / 14 || ray[6] > 1 / 2.44) return
    crossings++
    const radius = Math.hypot(ray[4], ray[5])
    if (Math.abs(radius * ray[6] - 1) > 0.003)
      throw Error('Invalid equatorial hit at ' + JSON.stringify(sample))
  })
  if (crossings < 1000) throw Error('Kerr solver lost equatorial disk crossings')
}

export async function checkKerr(device) {
  const { data, samples } = grid()
  const module = device.createShaderModule({ code: scene + '\n' + solver + probe })
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto',
    compute: { module, entryPoint: 'checkRay' },
  })
  const size = data.byteLength
  const buffer = device.createBuffer({
    size,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
  })
  const read = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
  try {
    device.queue.writeBuffer(buffer, 0, data)
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 10, resource: { buffer } }],
    })
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(Math.ceil(samples.length / 64))
    pass.end()
    encoder.copyBufferToBuffer(buffer, 0, read, 0, size)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    verify(new Float32Array(read.getMappedRange()), samples)
  } finally {
    buffer.destroy()
    read.destroy()
  }
}

// Freeze the gas. Interpolating two sky directions sends a star through
// pixels where neither lens sees one. Bound these flashes, even in the
// extreme-spin case where the two solutions differ the most.
function compare(a, b, transition) {
  let spikes = 0,
    energy = 0,
    change = 0
  for (let i = 1; i < a.length; i += 4) {
    const excess = Math.max(transition[i] - Math.max(a[i], b[i]), Math.min(a[i], b[i]) - transition[i])
    if (excess > 24) spikes++
    energy += Math.abs(a[i] - b[i])
    change += Math.abs(transition[i] - b[i])
  }
  const pixels = a.length / 4
  return { flashes: spikes / pixels, difference: energy / pixels, change: change / pixels }
}

function verifyTransition(render, pose, spin) {
  const a = render(spin, 1)
  const b = render(spin, 0)
  const where = pose + ' at spin ' + spin
  let previous = Infinity
  for (const weight of [0.8, 0.5, 0.2]) {
    const { flashes, difference, change } = compare(a, b, render(spin, weight))
    if (flashes > 0.00005) throw Error('Lens change flashes in ' + where + ', fraction=' + flashes)
    if (difference < 0.05 || difference > 16)
      throw Error('Lens mismatch in ' + where + ', delta=' + difference)
    if (change > previous + 0.05) throw Error('Reversed Auto transition in ' + where)
    previous = change
  }
}

export function checkTransition(gpu, canvas) {
  const w = (canvas.width = 896),
    h = (canvas.height = 560)
  gpu.resize(w, h, 'Auto')
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  for (const pose of ['tilted', 'offset', 'inclined', 'tangent']) {
    const frame = fixedPose(pose, 0, w, h)
    const render = (spin, weight) => {
      gpu.draw(frame, null, spin, weight)
      ctx.drawImage(canvas, 0, 0)
      return ctx.getImageData(0, 0, w, h).data
    }
    for (const spin of [0.6, 0.999]) verifyTransition(render, pose, spin)
  }
}

// Inside the clearing an upward ray gains an empty crossing at the
// observer when we dip below the plane. The bright return near phi=pi
// must survive the change of crossing order. Hold gas and aim fixed.
export async function equator(gpu, scene, device) {
  const { width, height } = scene
  const { right, up, front } = basis(0, -1.2, 0)
  const frame = new Float32Array(36)
  // Match the angular width of the 64 x 32 HDR patch on both layouts.
  frame.set([0, 0, 2.1, 0, ...right, width / height, ...up, height / 2400, ...front, height])
  frame.set([0.35, 1.7, 1.3, 0, 0, 0, 1], 16)
  const rows = []
  for (const weight of gpu.canTrace ? [0, 1] : [0]) {
    const light = []
    for (const y of [-0.000021, 0, 0.000021]) {
      frame[1] = y
      gpu.draw(frame, null, 0.6, weight)
      light.push(await centerLight(device, scene))
    }
    const [below, plane, above] = light
    rows.push({ lens: weight ? 'Kerr' : 'atlas', below, plane, above })
  }
  return rows
}
