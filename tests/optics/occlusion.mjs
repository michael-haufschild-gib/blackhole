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
  function pixels(model, engines) {
    frame[32] = Number(engines)
    gpu.draw(frame, model ? ship : null)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data
  }
  function difference(a, b) {
    let sum = 0
    for (let i = 2; i < a.length; i += 4) sum += Math.abs(a[i] - b[i])
    return sum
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
      const reference = pixels(false, false)
      const hull = difference(pixels(true, false), reference)
      const engines = difference(pixels(false, true), reference)
      rows.push({ height, proximity, hull, engines, T: await transmission(ship) })
    }
  }
  const deck = await deckCover(flight, gpu, canvas, transmission)
  buffer.destroy()
  return { cover: rows, deck }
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

export async function pullback(flight, renderer, scene, device) {
  const { width, height } = scene
  const bytesPerRow = Math.ceil((width * 8) / 256) * 256
  const buffer = device.createBuffer({
    size: bytesPerRow * height,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const rows = []
  try {
    seek(flight, 0)
    for (let tick = 0; tick <= 390; tick++) {
      if (tick) flight.update(1 / 60, idle)
      if (tick % 30 !== 0) continue
      const { frame, ship } = flight.frame(width / height, height, [1, 1, 1, 1])
      renderer.draw(frame, ship)
      const encoder = device.createCommandEncoder()
      encoder.copyTextureToBuffer({ texture: scene }, { buffer, bytesPerRow }, [width, height])
      device.queue.submit([encoder.finish()])
      await buffer.mapAsync(GPUMapMode.READ)
      const span = hullSpan(new Float16Array(buffer.getMappedRange()), width, bytesPerRow / 2)
      buffer.unmap()
      rows.push({ tick, span, expected: frame[34] * height })
    }
    return rows
  } finally {
    buffer.destroy()
  }
}
