import { Flight } from '../../src/flight.ts'

// Count short-lived reversals in brightness, not just fast motion. A
// monotonic transition over the shutter interval contributes zero.
export function exchange(a, b, c, w, h) {
  let flashes = 0,
    motion = 0,
    change = 0,
    detail = 0,
    count = 0
  for (let y = Math.floor(h * 0.51); y < 0.96 * h; y += 2) {
    for (let x = Math.floor(w * 0.06); x < 0.94 * w; x += 2) {
      const i = 4 * (x + w * y) + 1
      const first = b[i] - a[i]
      const second = b[i] - c[i]
      if (first * second > 0) {
        const excursion = Math.min(Math.abs(first), Math.abs(second))
        if (excursion > 45) flashes++
        change += excursion
      }
      motion += Math.abs(first)
      detail += Math.abs(b[i] - b[i + 64])
      count++
    }
  }
  return { flashes: flashes / count, change: change / count, motion: motion / count, detail: detail / count }
}

export function flicker(gpu, canvas) {
  const w = (canvas.width = 716)
  const h = (canvas.height = 764)
  gpu.resize(w, h, 'Auto')
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  const flight = new Flight()
  flight.grazing()
  const data = []
  const draw = () => {
    const { frame } = flight.frame(w / h, h, [1, 1, 1, 1])
    frame[32] = 0
    gpu.draw(frame, null)
  }
  for (const time of [2.2, 5.1, 7.35, 9.4]) {
    const pixels = []
    for (let i = -8; i <= 4; i++) {
      flight.time = time + i / 60
      draw()
      if (i >= 0) {
        ctx.drawImage(canvas, 0, 0)
        pixels.push(ctx.getImageData(0, 0, w, h).data)
      }
    }
    for (const stride of [1, 2]) {
      const [a, b, c] = [pixels[0], pixels[stride], pixels[stride * 2]]
      data.push({ time, fps: 60 / stride, ...exchange(a, b, c, w, h) })
    }
  }
  return data
}
