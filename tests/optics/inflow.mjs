// Above the exposed inner rim late in Tour, look straight toward the hole.
// The two sides of this lens have equal and opposite axial momentum L.
const observer = 3.875
const angle = 0.139
const aspect = 1.6
const lens = 0.432
const c = Math.cos(angle), s = Math.sin(angle)

// Use the independently propagated first crossing, not a rectangle in the
// displayed image. A shift in radius here changes both temperature and depth.
function annulus(w, h, stride, nodeRadius) {
  const radial = [], oblique = []
  const scale = observer / Math.sqrt(1 - 1 / observer)
  function sector(x, y) {
    const a = Math.hypot(x, y)
    const b = scale * a / Math.sqrt(1 + a * a)
    const r = nodeRadius(observer, b, Math.atan2(s * a, c * y))
    if (r < 2.54 || r > 2.73) return
    const along = b * x * c / (a * r)
    if (along < 1 / 3) return radial
    if (along > 0.72 && along < 0.86) return oblique
  }
  for (let iy = Math.ceil(h / 2); iy < h; iy++) {
    const y = lens * (2 * (iy + 0.5) / h - 1)
    for (let ix = Math.ceil(w / 2); ix < w; ix++) {
      const x = aspect * lens * (2 * (ix + 0.5) / w - 1)
      sector(x, y)?.push(iy * stride + 4 * ix, iy * stride + 4 * (w - 1 - ix))
    }
  }
  if (!radial.length || !oblique.length) throw Error('Missing inner rim samples')
  return [radial, oblique]
}

// Take a nadir image from a camera that moves with an orbit. Sample
// the same central patch on both exposures. Measure normalized log
// luminance so a few very hot knots or a changing mean cannot win alone.
function patch(pixels, w, h, stride, scale = 1) {
  const samples = []
  for (let y = Math.floor(0.2 * h); y < 0.8 * h; y += 3) {
    for (let x = Math.floor(0.2 * w); x < 0.8 * w; x += 3) {
      const i = y * stride + x * 4
      samples.push(Math.log2(0.016 + scale * luminance(pixels, i)))
    }
  }
  const mean = samples.reduce((a, b) => a + b) / samples.length
  const norm = Math.sqrt(samples.reduce((sum, a) => sum + (a - mean) ** 2, 0))
  return samples.map(a => (a - mean) / norm)
}

// Follow material just inside the plunging region. Advance the camera
// independently of the shader. In addition to orbiting, the modeled
// flow accelerates inward from 0.03 to 0.68 cells per 1/60 second.
function parcel(r, dt) {
  let angle = 0
  const step = dt / 32
  for (let i = 0; i < 32; i++) {
    angle += 2.81 / (r * Math.sqrt(r)) * step
    const t = Math.min(1, Math.max(0, (3.63 - r) / 1.11))
    const sink = 0.03 + 0.65 * t * t * (3 - 2 * t)
    r *= Math.exp(-1.89 * (60 / 256) * sink * step)
  }
  return { r, angle }
}

function direct(frame, read, sample) {
  return (r, a, time) => {
    const s = Math.sin(a), c = Math.cos(a)
    frame.set([r * s, 0.095 * r, r * c, time, c, 0, -s, 1.33])
    frame.set([-s, 0, -c, 0.335, 0, -1, 0], 8)
    frame[23] = time
    return read(sample)
  }
}

// The far limb should show the same inward acceleration. Pick a ray
// that crosses the equator on its way back out, at phi = pi - tilt.
// Solve for impact, rotate with the parcel and re-aim at the new
// crossing radius. Use the full image since the incoming integral
// ends before this node. Disable spin for the Schwarzschild reference.
function returned(gpu, canvas, frame, nodeRadius) {
  const observer = 5.8, tilt = 0.72, span = 0.016
  const scale = observer / Math.sqrt(1 - 1 / observer)
  const w = canvas.width, h = canvas.height
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })

  function aim(radius) {
    let lo = 2.22, hi = 4.7
    for (let i = 0; i < 24; i++) {
      const mid = 0.5 * (lo + hi)
      if (nodeRadius(observer, mid, Math.PI - tilt) > radius) hi = mid
      else lo = mid
    }
    return tilt - Math.asin(lo / scale)
  }

  function sight(radius, angle, time) {
    const s = Math.sin(angle), c = Math.cos(angle)
    const pitch = aim(radius)
    const a = Math.sin(pitch), b = Math.cos(pitch)
    const r = observer * Math.cos(tilt)
    frame.set([s*r, observer*Math.sin(tilt), c*r, time, c, 0, -s, w/h])
    frame.set([-s*a, b, -c*a, span, -s*b, -a, -c*b, h], 8)
    frame[23] = time
    gpu.draw(frame, null, 0)
    ctx.drawImage(canvas, 0, 0)
    const pixels = ctx.getImageData(0, 0, w, h).data
    return patch(pixels, w, h, 4*w, 1/255)
  }

  return track(sight)
}

async function track(look) {
  const dt = 4 / 60
  let infall = 0, circular = 0
  const count = 10
  for (let i = 0; i < count; i++) {
    const radius = i % 2 ? 2.88 : 3.12
    const at = 0.35 + i * 1.651, theta = i * 0.941
    const { r, angle } = parcel(radius, dt)
    const initial = await look(radius, theta, at)
    const similarity = next => initial.reduce((sum, v, k) => sum + v * next[k], 0)
    circular += similarity(await look(radius, theta + angle, at + dt))
    infall += similarity(await look(r, theta + angle, at + dt))
  }
  return { circular: circular / count, infall: infall / count }
}

function luminance(pixels, i) {
  return 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]
}

// Accumulate linear foreground light before bloom and the tone curve.
// The Doppler tint preserves luminance. Pairing the two wings cancels
// first-order beaming in the mean, without dimming individual hot spots.
function source(pixels, indices, bin) {
  for (const i of indices) {
    bin.light += luminance(pixels, i)
    bin.absorbed += 1 - pixels[i + 3]
  }
}

export async function inflow(gpu, { device, disk, scene }, nodeRadius, canvas) {
  const { width: w, height: h } = disk
  const bytesPerRow = Math.ceil(w * 8 / 256) * 256
  const sectors = annulus(w, h, bytesPerRow / 2, nodeRadius)
  const sums = sectors.map(() => ({ light: 0, absorbed: 0 }))
  const frame = new Float32Array(36)
  frame.set([0, observer * s, observer * c, 0, 1, 0, 0, aspect])
  frame.set([0, c, -s, lens, 0, -s, -c, scene.height], 8)
  frame.set([0.35, 1.7, 1.3, 1.5, 0, 0, 1], 16)
  frame[33] = 0.6
  const buffer = device.createBuffer({
    size: bytesPerRow * h, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  async function read(consume) {
    gpu.draw(frame, null)
    const encoder = device.createCommandEncoder()
    encoder.copyTextureToBuffer({ texture: disk }, { buffer, bytesPerRow }, [w, h])
    device.queue.submit([encoder.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    const pixels = new Float16Array(buffer.getMappedRange())
    const value = consume(pixels, w, h, bytesPerRow / 2)
    buffer.unmap()
    return value
  }
  let motion
  try {
    // A little over one orbit at 2.64 Rs. Each one-second jump starts
    // the solver with the same warmup, independent of prior exposures.
    for (let time = 0; time < 12; time++) {
      frame[3] = frame[23] = time
      await read(pixels => sectors.forEach((indices, i) => source(pixels, indices, sums[i])))
    }
    motion = await track(direct(frame, read, patch))
  } finally {
    buffer.destroy()
  }
  // Normalize by opacity so a longer path through the same gas need
  // not give the same brightness. Allow half a stop for shear and finite sampling.
  const [radial, oblique] = sums.map(({ light, absorbed }) => light / absorbed)
  const stops = Math.log2(radial / oblique)
  const back = await returned(gpu, canvas, frame, nodeRadius)
  return { radial, oblique, stops, ...motion, back }
}
