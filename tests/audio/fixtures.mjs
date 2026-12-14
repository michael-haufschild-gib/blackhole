// Frame parameters only. The renderer and the live app use the same Score class.
import { Flight, surgeAt } from '../../src/flight.ts'
import { CROSSING } from '../../src/flight/descent.ts'
import { ENCOUNTER, HORIZON } from '../../src/flight/tour.ts'
import { Tides } from '../../src/render/tides.ts'
import { contactStrength, duration, Inspiral, uniformFloats } from '../../src/render/inspiral.ts'
import { entrance, refrain } from '../../src/music/voice.ts'
import { clamp, ORBIT_R } from '../../src/flight/geometry.ts'

const path = new Inspiral(0, 0)
const samples = new Float32Array(uniformFloats)

function shockAt(age) {
  if (age < 0 || age >= duration) return 0
  path.write(samples, age)
  return contactStrength(samples)
}

function base(t) {
  return {
    throttle: 0.22, boost: 0, surf: 0, proximity: 3 / ORBIT_R,
    surge: surgeAt(t), starAge: Infinity, shock: 0, heading: 1, rate: 1,
  }
}

function star(t) {
  const age = t - 1.5
  return { ...base(t), throttle: 0, proximity: 3 / 48, starAge: age, shock: shockAt(age) }
}

function dive(t) {
  if (t < 0) {
    const distance = 2.08 - 3.53 * t
    return { ...base(t), inbound: 0.883, boost: 0.96, throttle: 0.95, proximity: Math.min(1, 3 / distance) }
  }
  return { ...base(t), descent: t }
}

function surf(t) {
  const boost = clamp(0.72 + 1.33 * Math.cos(0.83 * t), 0, 1)
  return { ...base(0.24 * t), boost, throttle: 0.7 + 0.3 * boost, surf: 1, proximity: 3 / 8.8 }
}

function stress(t) {
  if (t > 20) return base(t)
  if (t > 12) return dive(entrance + t - 15)
  if (t > 7) return dive(14 + (t - 7) * 2)
  return { ...star(t + 64), boost: 1, surf: 1, throttle: 1, surge: 1, proximity: 1 }
}

const idle = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
const look = [0.35, 1.7, 1.3, 1.5]

// Fixed 60 fps reference. Offline rendering has no GPU to test,
// so admit the visitor after the first healthy half second.
function advance(flight, tides, aspect, tick) {
  // Take differences of timestamps so 2.5 s and CROSSING land on
  // their intended frame rather than drifting one tick past it.
  if (tick) flight.update(tick / 60 - (tick - 1) / 60, idle, tides.age)
  const { frame } = flight.frame(aspect, 900, look)
  if (flight.descent?.elapsed >= CROSSING) return -frame[14]
  if (tides.ready) tides.event(frame, 'Auto', flight)
  if (tick && tick % 30 === 0 && !flight.descent) tides.observe(60, true, flight.opening)
  return 1
}

function route(compact) {
  const aspect = compact ? 390 / 844 : 1440 / 900
  const horizon = HORIZON - (compact ? ENCOUNTER : 0)
  const singer = horizon + entrance
  let flight, tides, tick, heading
  // A late listen joins the same flight. Run only the simulation
  // up to the first requested frame, then retain it between samples.
  function sample(time) {
    const target = Math.max(0, Math.round(60 * time))
    if (!Number.isSafeInteger(target)) throw new RangeError('Invalid Tour time')
    if (!flight || target < tick) {
      flight = new Flight()
      flight.preset('tour', aspect)
      tides = new Tides(compact)
      tick = -1
    }
    while (tick < target) heading = advance(flight, tides, aspect, ++tick)
    return {
      throttle: flight.throttle, boost: flight.boost, proximity: Math.min(1, 3 / flight.radius),
      surf: flight.surf, surge: flight.surge, starAge: tides.age, shock: tides.shock,
      tour: flight.tourScore, descent: flight.descent?.elapsed, heading, rate: 1,
    }
  }
  return { horizon, singer, seconds: singer + refrain, sample }
}

export const tours = { tour: route(false), compact: route(true) }

const values = {
  arrangement: () => ({ ...base(0), throttle: 0, surge: 0, proximity: 0 }),
  orbit: base,
  surf,
  star,
  stress,
  dive,
  entry: t => dive(t - 3),
  arrival: t => dive(entrance + t - 9),
  song: t => dive(entrance + t),
  rear: t => ({ ...dive(t), heading: -1 }),
  fast: t => ({ ...dive(t * 2), rate: 2 }),
  // Hold the last rising chords at the slowest selectable rate.
  held: t => ({ ...dive(entrance - 12.4 + t / 10), rate: 0.1 }),
  slow: t => ({ ...dive(t * 0.25), rate: 0.25 }),
}

export function scene(name, time) {
  if (Object.hasOwn(tours, name)) return tours[name].sample(time)
  if (!(name in values)) throw new Error('Unknown score fixture ' + name)
  return values[name](time)
}
