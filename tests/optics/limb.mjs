import { fixedPose } from './poses.mjs'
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
    tangent: [0.588, 0.445, 0.824, 0.514],
    tilted: [0.36, 0.013, 0.66, 0.16],
    offset: [0.47, 0.016, 0.64, 0.261],
    level: [0.334, 0.81, 0.662, 0.94],
  }
  const rows = []
  for (const [pose, area] of Object.entries(areas)) {
    // The offset reference was metered one stop brighter to resolve
    // the narrow, dim return arc. Keep its exposure with the fixture.
    const look = pose === 'offset' ? [2.09, 1.15, 1, 1] : [1, 1, 1, 1]
    for (const time of [0, 1.85, 7.4]) {
      const frame = fixedPose(pose, time, w, h, look)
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
      if (pose === 'tilted') measure('ridge', [0.444, 0.471, 0.652, 0.57])
    }
  }
  // The upper return during the late bank spans several radial
  // cells per pixel. Meter a half-pixel move across the bright lanes
  // as well as along them. The thin critical ring is also in shot.
  const clock = 108.668831
  const bank = fixedPose('overhead', clock, w, h, [0.35, 1.7, 1.3, 1.5, 1])
  bank[33] = 0.880565
  const focus = [0.643, 0.057, 0.894, 0.19]
  const held = read(bank)
  const info = analyze(held, read(pan(bank, false)), read(pan(bank, true)), w, h, focus)
  const move = halfStep(held, read(pan(bank, false, 0.5)), read(pan(bank, true, 0.5)), w, h, focus)
  rows.push({ pose: 'overhead', time: clock, ...info, ...move })
  // First return of the disk spine, a few pixels left of the ring.
  // Evaluate with the star out of the way. A fixed impact cutoff can
  // extinguish the whole upper tip even when it spans several pixels.
  const frame = fixedPose('secondary', 65, w, h, [0.35, 1.7, 1.3, 1.5, 1])
  const initial = read(frame)
  const right = read(pan(frame, false)), down = read(pan(frame, true))
  const area = [0.339, 0.471, 0.352, 0.492]
  const full = analyze(initial, right, down, w, h, area)
  rows.push({ pose: 'secondary', time: 65, ...full })
  return rows
}

// At the pole the equator is exactly a quarter turn away for every
// ray. The critical circle lets us check motion and image spacing
// independently of foreground gas, frame dragging and Doppler color.
export function returningLight(gpu, canvas) {
  const size = 640
  canvas.width = canvas.height = size
  gpu.resize(size, size, 'Auto')
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })
  const bc = 1.5 * Math.sqrt(3)
  const radius = 3.5
  const angle = Math.asin(bc * Math.sqrt(1 - 1/radius) / radius)
  const frame = new Float32Array(36)
  frame.set([0, radius, 0, 0, 1, 0, 0, 1, 0, 0, -1, Math.tan(angle)/0.72, 0, -1, 0, size])
  frame.set([0.35, 1.7, 1.3, 0], 16)
  function exposure(time) {
    frame[3] = frame[23] = time
    gpu.draw(frame, null, 0)
    ctx.drawImage(canvas, 0, 0)
    const pixels = ctx.getImageData(0, 0, size, size).data
    // Meter the blue channel across and next to the unresolved front.
    function sector(direction, offset = 0) {
      let sum = 0
      for (let i = -30; i <= 30; i++) {
        const azimuth = direction + i * 0.004
        for (let dr = -2; dr <= 2; dr++) {
          const r = 0.36*size + offset + dr
          const x = Math.floor(size/2 + r*Math.cos(azimuth))
          const y = Math.floor(size/2 - r*Math.sin(azimuth))
          sum += pixels[4*(y*size + x) + 2]
        }
      }
      return Math.round(sum / (61*5))
    }
    const omega = 0.247
    const front = Math.PI/2 + 1.86*Math.log(0.23*3.3) + 0.83 + omega*(time - 1.5*Math.PI*bc/4)
    const step = Math.PI*(1 + omega*bc/4)
    return {
      time, crest: sector(front), echo: sector(front - step), third: sector(front - 2*step),
      quiet: sector(front + 1.28), inside: sector(front, -18),
    }
  }
  return [0, 3, 6, 10.7].map(exposure)
}
