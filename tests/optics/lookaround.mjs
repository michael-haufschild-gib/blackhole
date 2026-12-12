import { Flight } from '../../src/flight.ts'
import { analyze, pan } from './continuity.mjs'
import { exchange } from './flicker.mjs'

// A steep look into the optically thick flow should still resolve bright
// and dark gas. A mean alone would pass for a luminous uniform fog.
function measure(image, w, h) {
  let mean = 0,
    light = 0,
    square = 0,
    samples = 0
  for (let y = Math.floor(h * 0.1); y < h * 0.9; y += 2) {
    for (let x = Math.floor(w * 0.1); x < w * 0.9; x += 2) {
      const i = (x + w * y) * 4
      const luma = 0.2126 * image[i] + 0.7152 * image[i + 1] + 0.0722 * image[i + 2]
      mean += luma
      square += luma * luma
      if (luma > 135) light++
      samples++
    }
  }
  mean /= samples
  return { mean, sigma: Math.sqrt(square / samples - mean * mean), light: light / samples }
}

function pose(time, yaw, pitch, w, h) {
  const flight = new Flight()
  flight.select('surf')
  const idle = { thrust: 0, rise: 0, strafe: 0, boost: false, yaw: 0, pitch: 0 }
  for (let step = 0; step < time * 60; step++) {
    if (step === 125) flight.drag((-yaw * Math.PI) / 180, (pitch * Math.PI) / 180)
    flight.update(1 / 60, idle)
  }
  const { frame } = flight.frame(w / h, h, [1, 1, 1, 1])
  frame[32] = 0
  return { flight, idle, frame: frame.slice() }
}

function crossFlow(flight, idle, w, h, capture, first) {
  const pixels = [first]
  for (let i = 0; i < 4; i++) {
    flight.update(1 / 60, idle)
    const { frame } = flight.frame(w / h, h, [1, 1, 1, 1])
    frame[32] = 0
    pixels.push(capture(frame))
  }
  return {
    fast: exchange(first, pixels[1], pixels[2], w, h).flashes,
    slow: exchange(first, pixels[2], pixels[4], w, h).flashes,
  }
}

// Follow the local Keplerian orbit for one 30 Hz frame in Surf. A fixed
// camera sees the gas move underneath, while a co-moving observer should
// still recognize the same material. Allow for shear and vertical motion.
function track(frame, image, capture) {
  const r = Math.hypot(frame[0], frame[1], frame[2])
  const dt = 0.24 / 30
  const turn = (dt * 2.81) / (r * Math.sqrt(r))
  const next = frame.slice()
  next[3] += dt
  next[23] += dt
  const fixed = capture(next)
  for (const i of [0, 4, 8, 12]) {
    next[i] = frame[i] * Math.cos(turn) + frame[i + 2] * Math.sin(turn)
    next[i + 2] = frame[i + 2] * Math.cos(turn) - frame[i] * Math.sin(turn)
  }
  const moving = capture(next)
  let travel = 0,
    residual = 0
  for (let i = 1; i < image.length; i += 16) {
    travel += Math.abs(fixed[i] - image[i])
    residual += Math.abs(moving[i] - image[i])
  }
  return { motion: travel / (image.length / 16), residual: residual / Math.max(1, travel) }
}

export function lookaround(gpu, canvas) {
  const w = (canvas.width = 768)
  const h = (canvas.height = 480)
  gpu.resize(w, h, 'Auto')
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  function capture(frame) {
    gpu.draw(frame, null)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, w, h).data
  }
  const views = [
    [4, 0, 75],
    [5, 0, 31],
    [7, -95, 65],
    [9, 65, 75],
    [12, 0, 75],
    [12, 150, 36],
    [17, -120, 75],
    [21, 30, 45],
    [23, 0, 60],
    [32, 90, 75],
    [37, -65, 33],
    [42, 0, 75],
  ]
  return views.map(([time, yaw, pitch]) => {
    const { flight, idle, frame } = pose(time, yaw, pitch, w, h)
    const image = capture(frame)
    const x = capture(pan(frame, false))
    const y = capture(pan(frame, true))
    const { detail, across, error } = analyze(image, x, y, w, h, [0.1, 0.1, 0.9, 0.9])
    return {
      time,
      yaw,
      pitch,
      ...measure(image, w, h),
      detail,
      across,
      error,
      ...track(frame, image, capture),
      ...crossFlow(flight, idle, w, h, capture, image),
    }
  })
}
