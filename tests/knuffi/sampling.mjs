// Browser probe. Advance only the viewpoint across a single pixel.
// A hair which flashes at one sample concentrates visible change in
// one step. Stable subpixel coverage spreads it over adjacent samples.
import { ARRIVAL, Descent } from '../../src/flight/descent.ts'
import { head, left, mic, Palette, right } from '../../src/knuffi/joints.ts'
import { animate } from '../../src/knuffi/pose.ts'
import { entrance } from '../../src/music/voice.ts'
import { performanceLight } from './water.mjs'

function camera(f, width, height) {
  const p = new Palette()
  animate(p, f)
  return (joint, point, xRadius, yRadius) => {
    const q = p.point(joint, point)
    const x = q[0] + f[20], y = q[1] + f[21], z = q[2] + f[22]
    const project = i => x * f[i] + y * f[i + 1] + z * f[i + 2]
    const scale = 0.5 * height / (f[11] * project(12))
    return {
      x: Math.round(width * 0.5 + scale * (project(4) - xRadius)),
      y: Math.round(height * 0.5 - scale * (project(8) + yRadius)),
      w: Math.round(2 * xRadius * scale), h: Math.round(2 * yRadius * scale),
      samples: [],
    }
  }
}

function regions(patch) {
  return {
    whiskers: patch(right.cheek, [0.57, 0, 0.303], 0.093, 0.21),
    fur: patch(head, [0, 0.803, 0], 0.314, 0.141),
    grille: patch(mic, [0, 0.463, 0], 0.081, 0.081),
  }
}

// A wink lifts the center of the lid into a small arc. Measure the
// line in three columns relative to the eye's current world pose.
function wink(canvas, engine, ctx) {
  const { width, height } = canvas
  const fall = new Descent([0, 0.26, 0.966])
  fall.update(entrance + 10.685, { yaw: 0, pitch: 0 })
  const { frame } = fall.frame(width / height, height, [0.35, 1.7])
  const patch = camera(frame, width, height)
  engine.descend(frame)
  ctx.drawImage(canvas, 0, 0)
  function line(u) {
    const { x, y, w, h } = patch(left.eye, [u, 0, 0.092], 0.018, 0.071)
    const rgba = ctx.getImageData(x, y, w, h).data
    let weight = 0, height = 0
    for (let k = 0; k < w * h; k++) {
      const ink = Math.max(0, 131 - rgba[k * 4])
      weight += ink
      height += ink * (Math.floor(k / w) / h - 0.5)
    }
    return height / Math.max(1, weight)
  }
  return (line(-0.105) + line(0.105)) * 0.5 - line(0)
}

// At the very first instant the actor is drawn, the view through
// his silhouette must still match the light behind him. Freeze the
// camera and the stage to isolate coverage from travel.
function emergence(canvas, engine, ctx) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  d.elapsed = entrance - 7.3
  const { frame } = d.frame(width / height, height, [0.35, 1.7])
  const { x, y, w, h } = camera(frame, width, height)(head, [0, 0.32, 0], 0.62, 0.48)
  function image(light) {
    frame[19] = light
    engine.descend(frame)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(x, y, w, h).data
  }
  const first = image(0.0001), empty = image(0)
  let delta = 0
  for (let i = 1; i < empty.length; i += 4) delta += Math.abs(first[i] - empty[i])
  return delta / (w * h)
}

function measure({ samples }) {
  let variation = 0, change = 0, peak = 0
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1], current = samples[i]
    for (let k = 0; k < prev.length; k += 4) {
      const step = current[k] - prev[k]
      peak = Math.max(peak, Math.abs(step))
      variation += Math.abs(step)
      if (i > 1) change += Math.abs(step - (prev[k] - samples[i - 2][k]))
    }
  }
  return { peak, variation, shimmer: change / Math.max(1, variation) }
}

// Slide a 1/120 s shutter over the tips on the quick consonants
// and over the moving microphone in the turn. Compare the same
// pixels throughout each exposure, excluding monotone motion.
function reversals([a, b, c]) {
  let count = 0
  for (let i = 1; i < a.length; i += 4) {
    if (b[i] > Math.max(a[i], c[i]) + 14 || b[i] < Math.min(a[i], c[i]) - 14) count++
  }
  return count * 4 / a.length
}

function action(canvas, engine, ctx, t, feature) {
  const { width, height } = canvas
  const shot = new Descent([0, 0.26, 0.966])
  function frame(sub) {
    shot.elapsed = entrance + t + sub / 240
    return shot.frame(width / height, height, [0.35, 1.7]).frame
  }
  const { x, y, w, h } = regions(camera(frame(0), width, height))[feature]
  return reversals([-1, 0, 1].map(sub => {
    engine.descend(frame(sub))
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(x, y, w, h).data
  }))
}

export function sampling(canvas, engine) {
  const { width, height } = canvas
  const target = document.createElement('canvas')
  target.width = width
  target.height = height
  const ctx = target.getContext('2d', { willReadFrequently: true })
  const fall = new Descent([0, 0.26, 0.966])
  fall.update(ARRIVAL + 0.08, { yaw: 0, pitch: 0 })
  const { frame } = fall.frame(width / height, height, [0.35, 1.7])
  const areas = regions(camera(frame, width, height))
  const pixel = 7 * 2 * frame[11] / height
  for (let i = 0; i <= 8; i++) {
    engine.descend(frame)
    ctx.drawImage(canvas, 0, 0)
    for (const { x, y, w, h, samples } of Object.values(areas)) {
      samples.push(ctx.getImageData(x, y, w, h).data)
    }
    for (let k = 0; k < 3; k++) frame[20 + k] += frame[8 + k] * pixel / 8
  }
  return {
    whiskers: measure(areas.whiskers), fur: measure(areas.fur),
    grille: measure(areas.grille), arc: wink(canvas, engine, ctx),
    onset: emergence(canvas, engine, ctx),
    ring: performanceLight(canvas, engine, ctx),
    breath: Math.max(...[0.771, 31.77].map(t => action(canvas, engine, ctx, t, 'whiskers'))),
    spin: Math.max(...[19.66, 20.37].map(t => action(canvas, engine, ctx, t, 'grille'))),
  }
}

export function verifySampling({ whiskers, fur, grille, arc, onset, breath, spin, ring }) {
  const lift = Math.min(ring.high, ring.reach) - ring.rest
  if (lift < 0.1 || ring.rest - ring.whisper < 0.055) throw Error('Unresponsive halo ' + JSON.stringify(ring))
  if (breath > 0.022) throw Error('Whisker strobe ' + breath)
  if (spin > 0.075) throw Error('Grille strobe ' + spin)
  if (!(onset < 2)) throw Error('Singer blocked the light on entry ' + onset)
  if (arc < 0.093) throw Error('Closed eye lost its smile')
  if (whiskers.variation < 1500 || whiskers.shimmer > 0.9) throw Error('Unstable or missing whiskers')
  if (fur.variation < 15000 || fur.shimmer > 1.1) throw Error('Unstable or missing fur')
  if (grille.variation < 5000 || grille.shimmer > 0.56) throw Error('Unstable or missing grille')
}
