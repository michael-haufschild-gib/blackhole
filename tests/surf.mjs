// Observe the two gas integrals and the fully composited scene before
// bloom. Their sizes and allocation order can change independently.
export function captureVolumes(renderer, image) {
  const { device } = image.getContext('webgpu').getConfiguration()
  const allocate = device.createTexture.bind(device)
  const targets = new Map()
  device.createTexture = (desc) => {
    if (!['Disk integral', 'Gas to hull', 'Scene radiance'].includes(desc.label)) return allocate(desc)
    const texture = allocate({ ...desc, usage: desc.usage | GPUTextureUsage.COPY_SRC })
    targets.set(desc.label, texture)
    return texture
  }
  try {
    renderer.resize(image.width, image.height, 'Auto')
  } finally {
    delete device.createTexture
  }
  const disk = targets.get('Disk integral')
  const near = targets.get('Gas to hull')
  if (!disk || !near || disk.width !== near.width || disk.height !== near.height) {
    throw Error('Expected matching foreground and full disk textures for Disk Surf')
  }
  return { device, disk, near, scene: targets.get('Scene radiance') }
}

export function resizeWithVolume(renderer, image) {
  const { device, disk } = captureVolumes(renderer, image)
  return () => transmission(device, disk)
}

// Read the lower lensed arc just right of the ship at the 960×540 test size.
async function transmission(device, texture) {
  const origin = [Math.floor(texture.width * 0.56), Math.floor(texture.height * 0.67)]
  const width = 160, height = 48 // Whole 256-byte rows of RGBA16F.
  const size = width * height * 8
  const buffer = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
  const cmd = device.createCommandEncoder()
  cmd.copyTextureToBuffer({ texture, origin }, { buffer, bytesPerRow: width * 8 }, [width, height])
  device.queue.submit([cmd.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const pixels = new Float16Array(buffer.getMappedRange())
  let sum = 0
  for (let i = 3; i < pixels.length; i += 4) sum += pixels[i]
  buffer.destroy()
  return sum / (width * height)
}

// Observe two views at one material time. Translate parallel to the disk
// and shear the rays so their flat-space intersections with y=0 match.
// Nearby gas at different heights retains parallax under this transform.
function shift(frame) {
  const dx = 0.012 * frame[4]
  const dz = 0.012 * frame[6]
  frame[0] += dx
  frame[2] += dz
  for (const axis of [4, 8, 12]) {
    const slope = frame[axis + 1] / frame[1]
    frame[axis] += dx * slope
    frame[axis + 2] += dz * slope
  }
}

// The lower-left foreground excludes the lensed arcs. Measure contrast
// along and across the flow over eight pixels to reject smooth streaks.
function measure(a, b, w, h, sums) {
  for (let y = Math.floor(h * 0.58); y < h * 0.83; y++) {
    for (let x = Math.floor(w * 0.12); x < w * 0.48; x++) {
      const i = 4 * (x + y * w)
      sums.along += Math.abs(a[i] - a[i + 4 * 8])
      sums.across += Math.abs(a[i] - a[i + 4 * 8 * w])
      sums.parallax += Math.abs(a[i] - b[i])
      sums.count++
    }
  }
}

export async function testSurf(flight, w, h, capture, readVolume) {
  let maxTransmission = 0
  const idle = { thrust: 0, strafe: 0, rise: 0, boost: false, yaw: 0, pitch: 0 }
  const sums = { along: 0, across: 0, parallax: 0, count: 0 }
  flight.select('surf')
  // Average across six phases after the approach, including different banks.
  for (let i = 1; i <= 14 * 60; i++) {
    flight.update(1 / 60, idle)
    if (i < 4 * 60 || i % 120) continue
    const { frame } = flight.frame(w / h, h, [1, 1, 1, 1])
    const a = capture(flight.time, frame)
    maxTransmission = Math.max(maxTransmission, await readVolume())
    shift(frame)
    measure(a, capture(flight.time, frame), w, h, sums)
  }
  return { maxTransmission, contrastRatio: sums.along / sums.across, parallax: sums.parallax / sums.count }
}
