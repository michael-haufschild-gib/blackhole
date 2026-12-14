import { Flight } from '../../src/flight.ts'
import { Tides } from '../../src/render/tides.ts'

// The weaker eigenvalue of the local gradient tensor measures changes
// *along* a filament even on a bend. A smooth tube can have very bright
// edges, yet the brightness is almost constant in one direction.
function patch(luma, w, i) {
  let xx = 0, yy = 0, xy = 0, rough = 0
  for (let y = -3; y <= 3; y++) {
    for (let x = -3; x <= 3; x++) {
      const j = i + x + w * y
      const dx = luma[j+1] - luma[j-1]
      const dy = luma[j+w] - luma[j-w]
      xx += dx * dx
      yy += dy * dy
      xy += dx * dy
      rough += Math.abs(4*luma[j] - luma[j+1] - luma[j-1] - luma[j+w] - luma[j-w])
    }
  }
  const low = xx + yy - Math.hypot(xx - yy, 2 * xy)
  return { detail: Math.sqrt(Math.max(0, low) / 98), slope: Math.sqrt((xx + yy) / 49), rough: rough / 49 }
}

// Hot leading gas is blue-white. The cooler trailing arm is gold.
// Omit white overlaps. The Laplacian penalizes isolated bright specks
// that could otherwise mimic resolved structure in both directions.
function measure(a, b, w, h, arm) {
  let count = 0, detail = 0, slope = 0, rough = 0, light = 0, motion = 0
  const cols = new Set()
  for (let y = 4; y < h - 4; y++) {
    for (let x = 4; x < w - 4; x++) {
      const i = y * w + x
      if (arm * a.color[i] < 12 || a.luma[i] < 58) continue
      const sample = patch(a.luma, w, i)
      cols.add(x)
      detail += sample.detail
      slope += sample.slope
      rough += sample.rough
      light += a.luma[i]
      motion += Math.abs(b.luma[i] - a.luma[i])
      count++
    }
  }
  return { cols: cols.size, count, light: light/count, detail: detail/count, noise: rough/slope, motion: motion/count }
}

// Remove the underlying disk light, retaining its attenuation, the
// actual lens and the same tone mapping. Suppress the photosphere and
// impact clouds so a bright knot cannot stand in for a resolved tail.
function exposure(engine, canvas, ctx, frame, event) {
  const { width: w, height: h } = canvas
  function read(star) {
    engine.draw(frame, null, 0.6, 1, star)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, w, h).data
  }
  const disk = read()
  event[21] = event[26] = 0
  const gas = read(event)
  const luma = new Float32Array(w*h)
  const color = new Int16Array(w*h)
  for (let i = 0; i < luma.length; i++) {
    const j = i * 4
    const r = gas[j] - disk[j]
    const g = gas[j+1] - disk[j+1]
    const b = gas[j+2] - disk[j+2]
    luma[i] = (r + 2*g + b) / 4
    color[i] = r - b
  }
  return { luma, color }
}

function checkView(radius, frame) {
  const view = radius * frame[7] * frame[11]
  if (view < 4.4 || Math.abs(frame[1]/radius + frame[13]) > 0.003 || Math.abs(frame[5]) > 0.001) {
    throw Error('Left frontal view')
  }
}

export function filaments(engine, canvas, ctx) {
  const { width: w, height: h } = canvas
  const f = new Flight()
  f.tour()
  const tides = new Tides(false)
  const idle = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
  const rows = []
  let tick = 0
  function sample(target) {
    for (; tick <= target; tick++) {
      if (tick) f.update(1/60, idle, tides.age)
      const { frame } = f.frame(w/h, h, [0.35, 1.7, 0, 0, 1])
      if (tick && tick % 30 === 0) tides.observe(60, true, f.opening)
      const event = tides.event(frame, 'Auto', f)
      if (tick !== target) continue
      checkView(f.radius, frame)
      tick++
      return exposure(engine, canvas, ctx, frame, event)
    }
  }
  for (const time of [23.5, 29, 43, 45, 47, 53, 63, 65]) {
    const first = sample(time * 60)
    const next = sample(time * 60 + 1)
    for (const arm of [1, -1]) rows.push({ time, arm, ...measure(first, next, w, h, arm) })
  }
  return rows
}

// Follow each arm through first stripping, the long crossing and final
// breakup. Near the back of the disk the second arm is fully occulted
// or the two overlap. Test the exposed arm alone during those intervals.
function exposed({ time, arm }) {
  if (time <= 29) return true
  const warm = time >= 47 && time <= 53
  return (arm > 0) === warm
}

function verify(row) {
  const { time, arm, cols, count, light, motion, detail, noise } = row
  const name = (arm > 0 ? 'Warm' : 'Cool') + ' stream at ' + time + 's ' + JSON.stringify(row)
  if (!(cols >= 60 && count > 150 && light > 90)) throw Error(name + ' faded')
  if (!(detail > 4.5 && noise < 0.8)) throw Error(name + ' lost fine plasma structure')
  if (!(motion > 1.5 && motion < 18)) throw Error(name + ' moved abruptly or froze')
}

export function verifyFilaments(rows) {
  rows.filter(exposed).forEach(verify)
}
