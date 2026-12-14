import { Flight } from '../../src/flight.ts'
import { TOUR_LEAD_IN } from '../../src/flight/tour.ts'

export const idle = { thrust: 0, turn: 0, rise: 0, boost: false, yaw: 0, pitch: 0 }

// Recreate a shot with the real tracking mount, including the opening
// without a star encounter. Shot times start with the first pullback.
export function seek(flight, time, fps = 60) {
  flight.tour()
  const ticks = Math.round(fps * (TOUR_LEAD_IN + time))
  for (let i = 0; i < ticks; i++) flight.update(1 / fps, idle)
  if (!flight.touring) throw Error('Tour stopped before t=' + time)
}

// Hold the material state and camera fixed. Changing the near-disk blend
// must not remove the gas in front of the hull. Look at the actual engine
// and model contributions separately by subtracting the no-ship canvas.
export async function hullCover(gpu, canvas, flight, near, device, sampleHull) {
  const { width: w, height: h } = near
  const bytesPerRow = Math.ceil((w * 8) / 256) * 256
  const buffer = device.createBuffer({
    size: bytesPerRow * h,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const ctx = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true })
  const { frame, ship } = flight.frame(canvas.width / canvas.height, canvas.height, [1, 1, 0, 0])
  const radius = Math.hypot(frame[0], frame[2])
  // Neither the disk luminosity nor stars are needed to see how the gas
  // attenuates a source. Turning them off preserves the optical depths.
  function pixels(view, model, engines) {
    view[32] = Number(engines)
    gpu.draw(view, model)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data
  }
  function difference(a, b) {
    let sum = 0
    for (let i = 2; i < a.length; i += 4) sum += Math.abs(a[i] - b[i])
    return sum
  }
  function glare(view, reference = pixels(view, null, false)) {
    return difference(pixels(view, null, true), reference)
  }
  async function transmission(model) {
    const cmd = device.createCommandEncoder()
    cmd.copyTextureToBuffer({ texture: near }, { buffer, bytesPerRow }, [w, h])
    device.queue.submit([cmd.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    const { hull } = sampleHull(new Float16Array(buffer.getMappedRange()), model)
    buffer.unmap()
    return +hull.toFixed(4)
  }
  const rows = []
  for (const height of [0.28, 0.027, 0, -0.027]) {
    frame[1] = radius * height
    for (const proximity of [0, 1]) {
      frame[21] = ship[27] = proximity
      const reference = pixels(frame, null, false)
      const hull = difference(pixels(frame, ship, false), reference)
      const engines = glare(frame, reference)
      rows.push({ height, proximity, hull, engines, T: await transmission(ship) })
    }
  }
  const deck = await deckCover(flight, gpu, canvas, transmission)
  buffer.destroy()
  checkDriveSightline(canvas, glare)
  return { cover: rows, deck }
}

// Hold above the gas, then look back at the nose. Omit the mesh in both
// exposures so only the lens response to the projected nozzles can differ.
function checkDriveSightline({ width, height }, glare) {
  const aspect = width / height
  const flight = new Flight()
  flight.preset('dive', aspect)
  flight.select('free')
  function checkSide(side) {
    for (let i = 0; i < 90; i++) flight.update(1 / 60, idle)
    for (const camera of ['Chase', 'Wide']) {
      flight.camera = camera
      const { frame, ship } = flight.frame(aspect, height, [1, 1, 0, 0])
      if (side * ship[22] < 0.7 * ship[15]) throw Error('Invalid drive sightline in ' + camera)
      const light = glare(frame)
      if (side > 0 && !light) throw Error('Lost exposed drive glare in ' + camera)
      if (side < 0 && light) throw Error('Drive glare visible through nose in ' + camera + ': ' + light)
    }
  }
  checkSide(1)
  flight.drag(Math.PI, 0)
  checkSide(-1)
}

// Pitch the chase camera into the flow on either face. The craft
// should stay in front of the opaque midplane at cruising altitude.
async function deckCover(flight, gpu, canvas, transmission) {
  const deck = []
  flight.drag(0, 1.27)
  for (let i = 0; i < 60; i++) flight.update(1 / 60, idle)
  for (const time of [2.2, 4, 5.8]) {
    const { frame, ship } = flight.frame(canvas.width / canvas.height, canvas.height, [1, 1, 1, 1])
    const altitude = frame[1]
    frame[3] = frame[23] = time
    for (const side of [1, -1, 0]) {
      if (side === -1) {
        frame[5] *= -1
        frame[9] *= -1
        frame[13] *= -1
      }
      frame[1] = side * altitude
      gpu.draw(frame, null)
      deck.push({ time, side, T: await transmission(ship) })
    }
  }
  return deck
}

// The HDR target reserves alpha for the actual hull, with no lens
// ghosts or engine flares. Measure its projected span in pixels.
function hullSpan(data, width, stride) {
  let xmin = Infinity,
    xmax = 0,
    ymin = Infinity,
    ymax = 0
  for (let row = 0; row < data.length; row += stride) {
    for (let x = 0; x < width; x++) {
      if (data[row + 4 * x + 3] < 0.25) continue
      xmin = Math.min(xmin, x)
      xmax = Math.max(xmax, x)
      ymin = Math.min(ymin, row / stride)
      ymax = Math.max(ymax, row / stride)
    }
  }
  return Math.max(xmax - xmin, ymax - ymin) + 1
}

// Separate reflected gas, self-lit drives and shaded recesses on
// fully covered pixels. Bloom and the sky must not count as hull.
function illumination(data) {
  let count = 0, warm = 0, unlit = 0, bright = 0, drives = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i+3] < 0.98) continue
    const red = data[i], blue = data[i+2]
    count++
    warm += Number(red > 0.45 && red > 1.2*blue)
    unlit += Number(red + blue < 0.09)
    bright += Number(red > 8)
    drives += Number(blue > 1 && blue > 2*red)
  }
  return { warm: warm/count, unlit: unlit/count, bright: bright/count, drives }
}

export async function pullback(flight, renderer, scene, device, start = 0) {
  const { width, height } = scene
  const bytesPerRow = Math.ceil((width * 8) / 256) * 256
  const buffer = device.createBuffer({
    size: bytesPerRow * height,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const rows = []
  const view = start ? [0.35, 1.7, 1.3, 1.5, 1] : [1, 1, 1, 1]
  try {
    seek(flight, start)
    for (let tick = 0; tick <= 390; tick += 30) {
      for (let i = Math.max(0, tick - 30); i < tick; i++) flight.update(1 / 60, idle)
      if (start && tick === 390) view[2] = 0
      const { frame, ship } = flight.frame(width / height, height, view)
      renderer.draw(frame, ship)
      const encoder = device.createCommandEncoder()
      encoder.copyTextureToBuffer({ texture: scene }, { buffer, bytesPerRow }, [width, height])
      device.queue.submit([encoder.finish()])
      await buffer.mapAsync(GPUMapMode.READ)
      const data = new Float16Array(buffer.getMappedRange())
      const span = hullSpan(data, width, bytesPerRow / 2)
      const light = start ? { lamp: view[2], ...illumination(data) } : undefined
      buffer.unmap()
      rows.push({ tick: 60*start + tick, span, light, expected: frame[34] * height })
    }
    return rows
  } finally {
    buffer.destroy()
  }
}

// Presentation leaves its unfiltered scene input on unit 1. Read that
// texture directly so bloom, lens glare and film grain can't mimic AA.
function glScene(gl, w, h) {
  const fb = gl.createFramebuffer()
  gl.activeTexture(gl.TEXTURE1)
  const scene = gl.getParameter(gl.TEXTURE_BINDING_2D)
  const target = gl.READ_FRAMEBUFFER
  gl.bindFramebuffer(target, fb)
  try {
    gl.framebufferTexture2D(target, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene, 0)
    const type = gl.getFramebufferAttachmentParameter(target, gl.COLOR_ATTACHMENT0, gl.FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE)
    const floats = type === gl.FLOAT
    const pixels = new (floats ? Float32Array : Uint8Array)(4 * w * h)
    gl.readPixels(0, 0, w, h, gl.RGBA, floats ? gl.FLOAT : gl.UNSIGNED_BYTE, pixels)
    if (gl.getError()) throw Error('Could not read WebGL hull coverage')
    return floats ? pixels : Float32Array.from(pixels, value => value / 255)
  } finally {
    gl.deleteFramebuffer(fb)
  }
}

export function checkGLHull(canvas, renderer) {
  const { width, height } = canvas
  const flight = new Flight()
  return [0, 6].map(time => {
    seek(flight, time)
    const { frame, ship } = flight.frame(width / height, height, [1, 1, 1, 1])
    renderer.draw(frame, ship)
    const pixels = glScene(canvas.getContext('webgl2'), width, height)
    const span = hullSpan(pixels, width, 4 * width)
    const expected = height * frame[34]
    let partial = 0
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] > 0.1 && pixels[i] < 0.9) partial++
    }
    if (Math.abs(span - expected) > 2 + 0.12 * expected) throw Error('WebGL hull clipped at t=' + time)
    if (partial < expected) throw Error('WebGL hull has only ' + partial + ' partially covered pixels at t=' + time)
    return { time, span, expected, partial }
  })
}
