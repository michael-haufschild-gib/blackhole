import { Flight } from '../../src/flight.ts'
import { Tides } from '../../src/render/tides.ts'

// Sample above the disk and on the lower arc at conjunction.
// Hold the background fixed and advance only the visitor.
export function steady(engine, canvas, ctx) {
  const { width, height } = canvas
  const aspect = width / height
  const flight = new Flight()
  const look = [0.35, 1.7, 1.3, 1.5, 1]
  const tides = new Tides(false, true)
  for (let i = 0; i < 3; i++) tides.observe(60, true)
  flight.preset('star', aspect)
  flight.time = 1.5
  tides.event(flight.frame(aspect, height, look).frame, 'Auto')

  function scan(age, lower = false) {
    flight.time = 1.5 + age
    const { frame, ship } = flight.frame(aspect, height, look)
    const clock = frame.slice()
    const band = 48
    const top = height / 2 + (lower ? band : -band)
    for (let j = 0; j <= 10; j++) {
      clock[23] = 1.5 + age + (j - 10) * 0.001
      const event = tides.event(clock, 'Auto')
      event[7] = 0
      engine.draw(frame, ship, 0.6, 1, event)
      ctx.drawImage(canvas, 0, top, width, band, 0, j * band, width, band)
    }
    const data = ctx.getImageData(0, 0, width, 11 * band).data
    const stride = 4 * width * band
    let peak = 0
    for (let i = stride + 1; i < data.length; i += 4) {
      peak = Math.max(peak, Math.abs(data[i] - data[i - stride]))
    }
    return { age, peak, lower }
  }
  return [
    scan(27.063), scan(30.316), scan(30.918), scan(44.9),
    scan(51.15, true), scan(52.683), scan(52.946, true), scan(71.233),
  ]
}
