import { Vault, mergerStart as offset } from '../../src/render/vault.ts'
import { Descent } from '../../src/flight/descent.ts'
import { journey } from '../../src/music/journey.ts'
import { aim } from './view.ts'

// Reproject the uploaded orbits into the real rolling camera, including
// the compact field of view. The chamber looks downstream along +Z.
function project(f, p) {
  const x = p[0] - f[offset], y = p[1] - f[offset+1], z = p[2] - f[offset+2]
  const axis = j => x*f[offset+j] + y*f[offset+j+1] + z*f[offset+j+2]
  const u = axis(4), v = axis(8), w = -axis(12)
  const eye = j => u*f[j] + v*f[j+1] + w*f[j+2]
  const depth = eye(12)
  return [eye(4)/(depth*f[11]*f[7]), -eye(8)/(depth*f[11]), depth]
}

function capture(canvas, engine, ctx) {
  const camera = new Descent([0, 0.26, 0.966])
  const vault = new Vault()
  const { width, height } = canvas
  return beat => {
    camera.elapsed = beat * journey.beat
    const { frame } = camera.frame(width/height, height, [0.35, 1.7])
    engine.descend(frame)
    ctx.drawImage(canvas, 0, 0)
    const f = vault.uniforms(frame)
    const { data } = ctx.getImageData(0, 0, width, height)
    const [x, z, , radius] = f.subarray(offset+16, offset+20)
    return point => {
      const p = typeof point === 'number' ? [point*x, 0, point*z] : point
      const [u, v, depth] = project(f, p)
      const cx = 0.5*width*(1+u), cy = 0.5*height*(1+v)
      const focal = 0.5*height/f[11]
      return {
        at(i, j) {
          const x = Math.floor(cx+i), y = Math.floor(cy+j)
          if (!(x>=0 && y>=0 && x<width && y<height)) throw Error('Source outside frame on beat ' + beat)
          return 4*(width*y+x)
        },
        radius: focal*radius/depth, focal, data,
      }
    }
  }
}

// Measure white emission at each center, then the opposing hues in
// the halo outside it. At contact there should be just one light.
function source({ data, at, radius }) {
  let sum = 0, hue = 0, halo = 0, count = 0
  const bound = Math.ceil(4*radius)
  for (let y = -bound; y <= bound; y++) {
    for (let x = -bound; x <= bound; x++) {
      const d = Math.hypot(x, y)/radius
      const i = at(x, y)
      if (d < 0.64) {
        sum += Math.min(data[i], data[i+1], data[i+2])
        count++
      }
      if (d > 1.6 && d < 3.56) {
        hue += data[i] - data[i+2]
        halo++
      }
    }
  }
  return { white: sum/count, hue: hue/halo }
}

// Search for the brightest continuous rim, not the brightest point.
// A projection of the dark remnant must grow as the observer falls.
function pupil({ data, at, focal }) {
  let center = 0
  for (let j = -3; j <= 3; j++) {
    for (let i = -3; i <= 3; i++) center += data[at(i, j)+1]/49
  }
  let peak = 0, size = 0
  for (let k = 0.025; k < 0.5; k += 0.003) {
    let sum = 0
    for (let j = 0; j < 48; j++) {
      const theta = j*Math.PI/24, d = focal*k
      const i = at(d*Math.cos(theta), d*Math.sin(theta))
      sum += data[i+1]
    }
    if (sum > peak) { peak = sum; size = k }
  }
  return { center, size, light: peak/48 }
}

// Measure the blast away from the impact. Both sides of the field
// should light up as the outward-moving wave approaches us.
function wings({ data, focal, at }) {
  let left = 0, right = 0, count = 0
  const start = Math.ceil(0.374*focal), end = Math.ceil(0.518*focal)
  for (let y = -start; y <= start; y++) {
    for (let x = start; x < end; x++) {
      const a = at(x, y), b = at(-x, y)
      if (Math.max(data[a], data[a+2]) > 122) right++
      if (Math.max(data[b], data[b+2]) > 122) left++
      count++
    }
  }
  return [left/count, right/count]
}

// Look across the path. The approaching front lights the right half
// of the frame, then the same warm gas sweeps behind us on the left.
function passage(canvas, engine, ctx) {
  const { width, height } = canvas
  const camera = new Descent([0, 0.26, 0.966])
  const light = [-0.5, 0, 0.5].map(delta => {
    camera.elapsed = (journey.front+delta)*journey.beat
    const { frame } = camera.frame(width/height, height, [0.35, 1.7])
    aim(frame, Math.PI/2)
    engine.descend(frame)
    ctx.drawImage(canvas, 0, 0)
    const { data } = ctx.getImageData(0, 0, width, height)
    let ahead = 0, behind = 0
    for (let i = 0; i < data.length; i += 4) {
      if ((i/4)%width < width/2) behind += data[i]
      else ahead += data[i]
    }
    const area = width*height/2
    return { ahead: ahead/area, behind: behind/area }
  })
  const [before, on, after] = light
  if (on.ahead < on.behind+24 || after.behind < after.ahead+8 || after.behind < before.behind+30) {
    throw Error('Mistimed blast on beat ' + journey.front + ' ' + JSON.stringify(light))
  }
  return light
}

// Track the warm and cool arms in the orbital plane. The first
// angular harmonic of their colour difference recovers the phase
// even where the two filaments split or pass behind denser gas.
function spiral(sample, r) {
  let x = 0, z = 0
  for (let j = 0; j < 96; j++) {
    const theta = j*Math.PI/48
    const a = Math.sin(theta), b = Math.cos(theta)
    const { data, at } = sample([r*a, 0, r*b])
    const i = at(0, 0)
    const blue = data[i+2] - data[i]
    x += a*blue
    z += b*blue
  }
  return Math.atan2(x, z)
}

function winding(moment) {
  // Fixed radius outside both photospheres as their surfaces meet.
  // At 72 bpm each exposure is 200 ms after the preceding one.
  const frames = [1.26, 1.02, 0.78, 0.54, 0.3].map(t => moment(journey.contact-t))
  const phase = frames.map(sample => spiral(sample, 0.55))
  const angles = phase.slice(1).map((angle, i) => {
    const delta = angle-phase[i]
    return Math.atan2(Math.sin(delta), Math.cos(delta))
  })
  if (angles.some(angle => !(angle > 0.28 && angle < 1.26))) throw Error('Wind jumped ' + JSON.stringify(angles))
  return angles
}

export function remnant(canvas, engine, ctx) {
  const moment = capture(canvas, engine, ctx)
  const pairs = [280, 283, 289, 292, 295, 298].map(beat => {
    const stars = moment(beat)
    return [source(stars(1)), source(stars(-1))]
  })
  const wind = winding(moment)
  const contact = source(moment(journey.contact)(0))
  const early = pupil(moment(312)(0)), late = pupil(moment(314.4)(0))
  const before = wings(moment(journey.contact+2)(0))
  const blast = wings(moment(journey.front-2)(0))
  const crossing = passage(canvas, engine, ctx)
  for (const [blue, gold] of pairs) {
    if (Math.min(blue.white, gold.white) < 200 || blue.hue > -20 || gold.hue < 20) {
      throw Error('Lost a binary source ' + JSON.stringify({ blue, gold }))
    }
  }
  if (contact.white < 222 || Math.abs(contact.hue) > 24) throw Error('Missed collision ' + JSON.stringify(contact))
  if (blast.some((power, i) => power < Math.max(0.18, before[i]+0.06))) {
    throw Error('Stalled front ' + JSON.stringify({ before, blast }))
  }
  if (Math.min(early.light, late.light) < 135 || early.center > 0.61*early.light || late.size < 1.65*early.size) {
    throw Error('Missing lens ' + JSON.stringify({ early, late }))
  }
  return { pairs, wind, contact, before, blast, crossing, early, late }
}
