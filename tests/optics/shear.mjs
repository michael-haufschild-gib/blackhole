// Track the *displayed* material. Correct motion in a solver texture alone
// does not guarantee that the front of the disk moves coherently on screen.
const distance = 72
const angle = 0.463
const radians = (2 * Math.PI) / 1024
const steps = 8
const size = 170

// Invert the independently integrated null ray at the first plane crossing.
// Only use the foreground sector, far from the radial turning point.
function projected(r, theta, w, h, focal, nodeRadius) {
  const phi = Math.acos(Math.cos(angle) * Math.cos(theta))
  let low = 0.9
  let high = r + 1
  for (let k = 0; k < 16; k++) {
    const b = (low + high) / 2
    if (nodeRadius(distance, b, phi) < r) low = b
    else high = b
  }
  const a = (((low + high) / 2) * Math.sqrt(1 - 1 / distance)) / distance
  const scale = (focal * a) / (Math.sin(phi) * Math.sqrt(1 - a * a))
  const x = w / 2 - 0.5 + Math.sin(theta) * scale
  const y = h / 2 - 0.5 + Math.cos(theta) * Math.sin(angle) * scale
  if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) throw Error('Unframed plasma sample')
  const i = (Math.floor(x) + Math.floor(y) * w) * 4 + 1
  const u = x % 1,
    v = y % 1
  return (pixels) => {
    const top = pixels[i] * (1 - u) + pixels[i + 4] * u
    const next = i + 4 * w
    const bottom = pixels[next] * (1 - u) + pixels[next + 4] * u
    return top * (1 - v) + bottom * v
  }
}

function samples(radius, w, h, focal, nodeRadius) {
  return Array.from({ length: 9 }, (_, j) => {
    const r = radius * (1 + 0.012 * (j - 4))
    return Array.from({ length: 2 * size + 1 }, (_, i) =>
      projected(r, radians * (i - size), w, h, focal, nodeRadius),
    )
  })
}

function bandpass(points, pixels) {
  return points.map((row) => {
    const signal = Float32Array.from(row, (sample) => sample(pixels))
    return signal.map((x, i) => {
      if (i < 14 || i + 14 >= signal.length) return 0
      // Remove broad gradients from the differing sight lines and Doppler shift.
      let sum = 0
      for (let j = i - 14; j <= i + 14; ++j) sum += signal[j]
      return x - sum / 29
    })
  })
}

function similarity(a, b, offset) {
  let aa = 0,
    ab = 0,
    bb = 0
  const border = 30
  for (let j = 0; j < a.length; j++) {
    for (let i = border; i < 2 * size - border; i++) {
      const x = a[j][i],
        y = b[j][i + offset]
      aa += x * x
      bb += y * y
      ab += x * y
    }
  }
  return ab / Math.sqrt(aa * bb)
}

function displacement(signal, next) {
  const corr = Array.from({ length: 25 }, (_, i) => similarity(signal, next, i - 12))
  const peak = Math.max(...corr)
  const i = corr.indexOf(peak)
  if (i <= 0 || i >= corr.length - 1) throw Error('Plasma motion outside search window')
  const fraction = (corr[i - 1] - corr[i + 1]) / (2 * (corr[i - 1] + corr[i + 1] - 2 * peak))
  return { peak, offset: i - 12 + fraction }
}

export function opticalMotion(gpu, canvas, frameAt, nodeRadius) {
  const w = canvas.width,
    h = canvas.height
  const focal = (Math.min(w, h) * distance) / 27
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  const bands = [5, 7, 10].map((radius) => ({ radius, points: samples(radius, w, h, focal, nodeRadius) }))
  const results = []
  function read() {
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, w, h).data
  }
  for (const t of [0.6, 2.3, 5.4, 8.4]) {
    const frame = frameAt({ observer: distance, angle }, t)
    frame[11] = h / (2 * focal)
    frame[19] = 0
    gpu.draw(frame, null)
    const before = read()
    for (let i = 1; i <= steps; i++) {
      frame[3] = frame[23] = t + i / 60
      gpu.draw(frame, null)
    }
    const after = read()
    for (const { radius, points } of bands) {
      const a = bandpass(points, before),
        b = bandpass(points, after)
      const { peak, offset } = displacement(a, b)
      const velocity = (offset * radians * 60) / steps
      const expected = 2.81 / radius ** 1.5
      const round = (value) => +value.toFixed(4)
      results.push({ t, radius, peak: round(peak), velocity: round(velocity), expected: round(expected) })
    }
  }
  return results
}
