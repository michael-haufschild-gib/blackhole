import { Flight } from '../../src/flight.ts'
import { basis } from '../../src/flight/geometry.ts'
import { exchange } from './flicker.mjs'

// Eight 60 Hz steps in each recorded approach. These cuts cross the
// disk instead of looking parallel to the current. Keep these rays
// independent of future changes to tour timing or the tracking lens.
// Disk clock, radius, azimuth, height, yaw, pitch, bank, aperture, speed.
// Look above the hull too. Fast crests travel across the sky well
// before the lower half of the image fills with plasma.
const crest = [
  [84.923851, 10.219516, 1.143987, 0.416611, 1.068770, 0.047781, -0.128792, 0.255945, 0.264992],
  [85.013527, 10.204173, 1.152866, 0.406173, 1.075741, 0.045956, -0.128320, 0.255131, 0.266970],
]
// Rapidly overtaking a clump just above the lens, then looking into
// the next fold. At each depth the flow must have a finite footprint.
const spray = [
  [95.593666, 4.926402, -2.486546, 0.162337, -2.971878, -0.110326, -0.388884, 0.279737, 0.689247],
  [95.625664, 4.915914, -2.470539, 0.162506, -2.956855, -0.110604, -0.389264, 0.279923, 0.689379],
]
const shell = [
  [94.941666, 5.268250, -2.802776, 0.156214, 3.025285, -0.099402, -0.372486, 0.273712, 0.682749],
  [94.973663, 5.246302, -2.787807, 0.156601, 3.038423, -0.100218, -0.373645, 0.274096, 0.683255],
]
const crossings = [
  crest,
  [
    [74.762204, 10.655993, 0.742625, 1.550749, 0.748478, 0.119666, -0.158770, 0.282504, 0.219901],
    [74.873398, 10.654553, 0.751455, 1.520844, 0.756128, 0.115432, -0.161802, 0.280981, 0.223961],
  ],
  [
    [92.949499, 8.771568, 1.892554, 0.192519, 1.623800, 0.005282, -0.155799, 0.218461, 0.462782],
    [92.981499, 8.747843, 1.898948, 0.193882, 1.629617, 0.005731, -0.157584, 0.218794, 0.466410],
  ],
  [
    [94.869499, 6.641031, 2.401205, 0.199116, 2.061464, -0.015221, -0.293493, 0.250639, 0.640314],
    [94.901499, 6.584354, 2.412655, 0.193015, 2.069525, -0.017476, -0.297512, 0.251556, 0.642902],
  ],
  shell, spray,
]

function pose(start, end, i, w, h) {
  const [time, r, theta, y, yaw, pitch, roll, fov, speed] = start.map((v, k) => v + (end[k] - v) * i / 8)
  const radius = Math.sqrt(r * r - y * y)
  const flight = new Flight()
  flight.camera = 'Pilot'
  flight.time = time
  flight.speed = speed
  const { frame } = flight.frame(w / h, h, [0.35, 1.7, 1.3, 1.5, 1])
  const { right, up, front } = basis(yaw, pitch, roll)
  frame.set([radius * Math.sin(theta), y, radius * Math.cos(theta)])
  frame.set(right, 4)
  frame.set(up, 8)
  frame[11] = fov
  frame.set(front, 12)
  return frame
}

export function approach(gpu, canvas) {
  const w = (canvas.width = 576)
  const h = (canvas.height = 360)
  gpu.resize(w, h, 'Auto')
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  return crossings.map(sample => {
    const [start, end] = sample
    const upper = sample === crest || sample === spray
    const frames = Array.from({ length: 9 }, (_, i) => {
      gpu.draw(pose(start, end, i, w, h), null)
      ctx.drawImage(canvas, 0, 0)
      return ctx.getImageData(0, 0, w, h).data
    })
    const rows = frames.slice(2).map((c, i) => exchange(frames[i], frames[i + 1], c, w, h, upper ? 0.05 : 0.51))
    const mean = key => rows.reduce((sum, row) => sum + row[key], 0) / rows.length
    return {
      upper, radius: start[1],
      flashes: mean('flashes'), peak: Math.max(...rows.map(row => row.flashes)),
      detail: mean('detail'), motion: mean('motion'),
    }
  })
}
