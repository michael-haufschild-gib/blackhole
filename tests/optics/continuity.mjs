import { Flight } from '../../src/flight.ts'

// Translate the principal point one display pixel. Apart from lens falloff,
// grain and the reconstruction filter, the same ray must return the same
// gas. Undersampling shows up as a dotted grid that crawls during a drag.
export function pan(frame, dy, amount = 1) {
  const axis = dy ? 8 : 4
  const out = frame.slice()
  const step = (2 * amount * frame[11]) / frame[15]
  for (let i = 0; i < 3; i++) out[12 + i] += step * frame[axis + i] * (dy ? -1 : 1)
  return out
}

export function analyze(a, b, c, w, h, area = [0.055, 0.645, 0.39, 0.93]) {
  const [left, top, right, bottom] = area
  let change = 0,
    detail = 0,
    across = 0,
    count = 0
  for (let y = Math.floor(top * h); y < bottom * h; y++) {
    for (let x = Math.floor(w * left); x < w * right; x++) {
      const i = (y * w + x) * 4 + 1
      change += Math.abs(b[i] - a[i + 4]) + Math.abs(c[i] - a[i + w * 4])
      detail += Math.abs(a[i] - a[i + 32])
      across += Math.abs(a[i] - a[i + w * 32])
      count++
    }
  }
  return {
    change: change / (count * 2),
    detail: detail / count,
    across: across / count,
    error: change / (detail + across),
  }
}

// Tangent to the clearing at 2.72 Rs. This is the view in Free flight
// ten seconds into a dive. Fix the sightline independent of the opener.
function clearing(time, w, h) {
  const yaw = 0.13765,
    pitch = 0.07628
  const { sin, cos } = Math
  const frame = new Float32Array(36)
  frame.set([-2.7061, 0.298, 0.0316, time])
  frame.set([cos(yaw), 0, -sin(yaw), w / h], 4)
  frame.set([-sin(yaw) * sin(pitch), cos(pitch), -cos(yaw) * sin(pitch), 0.4882], 8)
  frame.set([-sin(yaw) * cos(pitch), -sin(pitch), -cos(yaw) * cos(pitch), h], 12)
  frame.set([1, 1, 1, 1, 0, 0, 0.45, time], 16)
  return frame
}

export function continuity(gpu, canvas) {
  const w = (canvas.width = 960)
  const h = (canvas.height = 600)
  gpu.resize(w, h, 'Auto')
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  function read(frame) {
    gpu.draw(frame, null)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, w, h).data
  }
  const samples = [3.9, 7.2, 10, 12.4, 16].map((time) => {
    const frame = clearing(time, w, h)
    return { time, ...analyze(read(frame), read(pan(frame, false)), read(pan(frame, true)), w, h) }
  })
  // Look along hot crests where they cross the shadow, away from both
  // the lensed rim and the ship. The crests foreshorten into thin ribs.
  const flight = new Flight()
  flight.select('surf')
  const idle = { thrust: 0, strafe: 0, rise: 0, boost: false, yaw: 0, pitch: 0 }
  let tick = 0
  for (const [time, ...area] of [
    [5, 0.036, 0.292, 0.26, 0.394],
    [28, 0.064, 0.209, 0.44, 0.39],
    [37, 0.14, 0.19, 0.48, 0.343],
  ]) {
    while (tick < 60 * time) {
      flight.update(1 / 60, idle)
      tick++
    }
    const { frame } = flight.frame(w / h, h, [1, 1, 1, 1])
    frame[32] = 0
    samples.push({
      time,
      surf: true,
      ...analyze(read(frame), read(pan(frame, false)), read(pan(frame, true)), w, h, area),
    })
  }
  return samples
}
