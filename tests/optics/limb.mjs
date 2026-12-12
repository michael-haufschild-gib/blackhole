import { Flight } from '../../src/flight.ts'
import { analyze, pan } from './continuity.mjs'

// Offset the camera half a pixel, then compare that ray with the two
// neighboring samples. A lattice of unresolved stripes gives a large
// residual even when a whole-pixel pan is perfectly stable.
function halfStep(a, x, y, w, h, area) {
  const [left, top, right, bottom] = area
  let sum = 0,
    count = 0,
    peak = 0,
    spikes = 0,
    total = 0
  for (let j = Math.floor(top * h); j < bottom * h; j++) {
    for (let i = Math.floor(left * w); i < right * w; i++) {
      const k = (i + j * w) * 4 + 1
      const across = Math.abs(0.5 * (a[k] + a[k + 4]) - x[k])
      const down = Math.abs(0.5 * (a[k] + a[k + w * 4]) - y[k])
      const delta = Math.max(across, down)
      peak = Math.max(peak, delta)
      sum += delta
      if (delta > 10) spikes++
      total += a[k]
      count++
    }
  }
  return { light: total / count, half: sum / count, peak, spikes: spikes / count }
}

export function limb(gpu, canvas) {
  const w = (canvas.width = 1440),
    h = (canvas.height = 900)
  gpu.resize(w, h, 'Auto')
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  function read(frame) {
    gpu.draw(frame, null)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, w, h).data
  }
  const areas = {
    grazing: [0.588, 0.445, 0.824, 0.514],
    orbit: [0.36, 0.013, 0.66, 0.16],
    flyby: [0.47, 0.016, 0.64, 0.261],
    edge: [0.334, 0.81, 0.662, 0.94],
  }
  const rows = []
  for (const [pose, area] of Object.entries(areas)) {
    const flight = new Flight()
    flight.preset(pose, w / h)
    for (const time of [0, 1.85, 7.4]) {
      flight.time = time
      const { frame } = flight.frame(w / h, h, [1, 1, 1, 1])
      frame[32] = 0
      const initial = read(frame)
      const at = (vertical, amount) => read(pan(frame, vertical, amount))
      const right = at(false, 1),
        down = at(true, 1)
      const x = at(false, 0.5),
        y = at(true, 0.5)
      function measure(label, rect) {
        const full = analyze(initial, right, down, w, h, rect)
        const half = halfStep(initial, x, y, w, h, rect)
        rows.push({ pose: label, time, ...full, ...half })
      }
      measure(pose, area)
      if (pose === 'orbit') measure('ridge', [0.444, 0.471, 0.652, 0.57])
    }
  }
  return rows
}
