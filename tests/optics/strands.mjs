import { Flight } from '../../src/flight.ts'
import { Tides } from '../../src/render/tides.ts'

// Move a glowing absorber along the ray at fixed total transmission.
// Light from a nearby strand should survive gas behind the strand,
// then vanish when the absorber moves in front of it.
function controlColumn(encoder, transmission, { depths = [1, 1, 1, 1], enabled = true, light = 0, through = 0 }) {
  const begin = encoder.beginRenderPass.bind(encoder)
  let column
  encoder.beginRenderPass = (descriptor) => {
    if (column) {
      // Leave a null attachment untouched to use the live gas there.
      // A red lamp beyond the hull and a green lamp in the foreground.
      // Both are included in the full column seen by the disk pass.
      const hull = transmission === null ? null : [0, light, 0, transmission]
      const values = [[light, light, 0, through], hull, depths]
      const colorAttachments = column.map((target, i) =>
        values[i] && { ...target, clearValue: values[i], loadOp: 'clear' })
      begin({ colorAttachments }).end()
    }
    column = descriptor.colorAttachments[1] && descriptor.colorAttachments
    const pass = begin(descriptor)
    const draw = pass.draw.bind(pass)
    pass.draw = (...args) => {
      if (enabled || !(args[1] > 1)) draw(...args)
    }
    return pass
  }
}

function flux(a, b) {
  let sum = 0
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i])
  return sum
}

// Subtract the strand's own emission. Wherever it blocks the red
// backlight the green foreground should still reach the eye in full.
function absorption({ dark, lamp }, reference) {
  // Multiple blends into the half-float scene accumulate rounding error.
  let shade = 0, error = 0
  for (let i = 0; i < dark.length; i += 4) {
    const light = reference ? reference.lamp[i] - reference.dark[i] : 4
    if (light > 1 && dark[i] > 0.002 && lamp[i] - dark[i] < 0.94 * light) {
      shade++
      error += Math.abs(1 - (lamp[i + 1] - dark[i + 1]) / 4)
    }
  }
  return { shade, foregroundError: error / Math.max(1, shade) }
}

async function stellarCover(gpu, aspect, height, pair) {
  const star = []
  await gpu.prepare('star')
  const orbit = new Flight()
  orbit.preset('star', aspect)
  const { frame: view } = orbit.frame(aspect, height, [1, 1, 1, 1])
  const tides = new Tides(false, true)
  for (let i = 0; i < 3; i++) tides.observe(60, true)
  for (const time of [0, 22.25, 43, 50, 54, 57, 60, 62]) {
    view[23] = time + 1.5
    const tide = tides.event(view, 'Auto')
    if (!time) continue
    const front = absorption(await pair(0.5, { view, tide }))
    // Before impact, move the eye below the disk. The same star
    // now lies behind the whole emitting column.
    if (time < 49) {
      const below = view.slice()
      below[1] = -0.01
      const source = { view: below, through: 0.75 }
      const plain = await pair(1, source)
      const reverse = await pair(1, { ...source, tide: tides.event(below, 'Auto') })
      const dimmed = absorption(reverse, plain).shade
      const reverseFlux = flux(reverse.dark, plain.dark)
      star.push({ time, ...front, dimmed, reverseFlux })
    } else {
      star.push({ time, ...front })
    }
  }
  return star
}

// Keep the scene in linear HDR to isolate the intrinsic light. Display
// exposure and glare can differ between cruising and skimming the disk.
export async function strandCover(gpu, scene, device, flight, compact) {
  const { width: w, height: h } = scene
  const bytesPerRow = Math.ceil((w * 8) / 256) * 256
  const buffer = device.createBuffer({
    size: bytesPerRow * h,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const create = device.createCommandEncoder.bind(device)
  const { frame } = flight.frame(w / h, h, [1, 1, 1, 1])
  frame[32] = 0
  async function read(transmission, options = {}) {
    device.createCommandEncoder = (...args) => {
      const encoder = create(...args)
      controlColumn(encoder, transmission, options)
      return encoder
    }
    gpu.draw(options.view ?? frame, null, undefined, undefined, options.tide)
    const cmd = create()
    cmd.copyTextureToBuffer({ texture: scene }, { buffer, bytesPerRow }, [w, h])
    device.queue.submit([cmd.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    const pixels = new Float16Array(buffer.getMappedRange()).slice()
    buffer.unmap()
    return pixels
  }
  async function pair(transmission, options) {
    const dark = await read(transmission, options)
    const lamp = await read(transmission, { ...options, light: 4 })
    return { dark, lamp }
  }
  const rows = []
  try {
    for (const time of [3.3, 4.4, 6.4]) {
      frame[3] = frame[23] = time
      frame[21] = 1
      const plain = await read(1, { enabled: false })
      const dark = await read(1)
      const clear = flux(plain, dark)
      // Retain enough contrast to resolve the thinner arcs in portrait.
      const shade = absorption(await pair(0.75))
      // Put the red emitter just past the hull but in front of the
      // strands. No more absorption follows it along the ray.
      const cloud = { depths: [0.75, 0.75, 0.75, 0.75], through: 0.75 }
      // Exclude clipping caused by bright lensed images behind it.
      const reference = await pair(1, { ...cloud, enabled: false })
      const dimmed = absorption(await pair(1, cloud), reference).shade
      const blocked = flux(plain, await read(0))
      const inner = flux(plain, await read(1, { depths: [0, 0, 0, 0] }))
      const middle = flux(plain, await read(1, { depths: [1, 1, 0, 0] }))
      // The same sightlines through the real solver must lose light
      // beyond the hull, even with the background held black.
      const nearOnly = flux(plain, await read(null))
      const measured = flux(plain, await read(null, { depths: null }))
      frame[21] = 0
      const free = flux(plain, await read(1))
      rows.push({ time, clear, ...shade, dimmed, blocked, inner, middle, nearOnly, measured, free })
    }
    const star = compact ? [] : await stellarCover(gpu, w / h, h, pair)
    return { layers: rows, star }
  } finally {
    delete device.createCommandEncoder
    buffer.destroy()
  }
}
