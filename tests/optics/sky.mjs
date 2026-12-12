import { Flight } from '../../src/flight.ts'

// Disable disk emission and lens glare. A bright unresolved star should
// have a compact point spread even where gravity stretches the dust.
function count(image, width) {
  let points = 0,
    streaks = 0
  const light = (i) => image[i * 4 + 1]
  const isPeak = (i, peak) =>
    peak >= 73 &&
    peak > light(i - 1) &&
    peak >= light(i + 1) &&
    peak > light(i - width) &&
    peak >= light(i + width)
  for (let y = 6; y < 364; y++) {
    for (let x = 6; x < 612; x++) {
      const i = y * width + x
      const peak = light(i)
      if (!isPeak(i, peak)) continue
      const outside = Math.max(light(i - 5), light(i + 5), light(i - 5 * width), light(i + 5 * width))
      if (outside > 0.61 * peak) streaks++
      else points++
    }
  }
  return { points, streaks }
}

export function sky(gpu, canvas) {
  const w = (canvas.width = 1280)
  const h = (canvas.height = 800)
  gpu.resize(w, h, 'Auto')
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  const flight = new Flight()
  flight.flyby()
  return [0, 3, 8].map((time) => {
    flight.time = time
    const { frame } = flight.frame(w / h, h, [1, 0, 0, 1])
    frame[32] = 0
    gpu.draw(frame, null)
    ctx.drawImage(canvas, 0, 0)
    return { time, ...count(ctx.getImageData(0, 0, w, h).data, w) }
  })
}
