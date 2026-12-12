import { analyze, pan } from './continuity.mjs'

// Stationary Free flight at 7.6 Rs, looking almost parallel to the
// orbital flow. Extruded disk lanes turn into upright cutouts here.
// Look for horizontal features repeated a ship radius farther up. Each
// patch can follow its own slant. Real eddies should lose that alignment.
function match(image, left, top, dx, w) {
  const shift = 4 * (31 * w + dx)
  let product = 0,
    power = 0
  for (let y = top; y < top + 68; y += 2) {
    for (let x = left; x < left + 76; x += 2) {
      const i = (x + y * w) * 4 + 1
      const a = image[i + 64] - image[i]
      const b = image[i + shift + 64] - image[i + shift]
      product += a * b
      power += a * a + b * b
    }
  }
  return (2 * product) / Math.max(1, power)
}

function alignment(image, w) {
  let sum = 0
  for (let y = 425; y < 561; y += 68) {
    for (let x = 40; x < 648; x += 76) {
      let best = 0
      for (let dx = -28; dx <= 28; dx += 4) best = Math.max(best, match(image, x, y, dx, w))
      sum += best
    }
  }
  return sum / 16
}

function contrast(image, w) {
  let sum = 0,
    count = 0
  for (let y = 425; y < 562; y++) {
    for (let x = 40; x < 660; x++) {
      const i = (x + y * w) * 4 + 1
      sum += Math.abs(image[i + 64] - image[i])
      count++
    }
  }
  return sum / count
}

export function curtains(gpu, canvas) {
  const w = (canvas.width = 716)
  const h = (canvas.height = 764)
  gpu.resize(w, h, 'Auto')
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  const { sin, cos } = Math
  function capture(frame) {
    gpu.draw(frame, null)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, w, h).data
  }
  const pitch = 0.043
  const views = [
    [6, 0.088, 1.265],
    [14, 0.084, 1.04],
    [8, 0.1, 1.35],
    [3, 0.088, -1.14],
    [11, 0.11, 1.28],
    [33, 0.12, 1.412],
  ]
  return views.map(([time, incline, yaw]) => {
    const frame = new Float32Array(36)
    frame.set([0, 7.6 * sin(incline), 7.6 * cos(incline), time])
    frame.set([cos(yaw), 0, -sin(yaw), w / h], 4)
    frame.set([-sin(yaw) * sin(pitch), cos(pitch), -cos(yaw) * sin(pitch), 0.451], 8)
    frame.set([-sin(yaw) * cos(pitch), -sin(pitch), -cos(yaw) * cos(pitch), h], 12)
    frame.set([1, 1, 1, 1, 0, 0, 0.45, time], 16)
    const image = capture(frame)
    const x = capture(pan(frame, false))
    const y = capture(pan(frame, true))
    const { error } = analyze(image, x, y, w, h, [0.055, 0.54, 0.945, 0.81])
    return { time, incline, yaw, alignment: alignment(image, w), contrast: contrast(image, w), error }
  })
}
