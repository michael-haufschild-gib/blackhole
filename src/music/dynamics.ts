import { HORIZON } from '../flight/tour.ts'
import { clamp } from '../flight/geometry.ts'
import type { Ensemble } from './ensemble.ts'
import { fade, swell, type Scene } from './notation.ts'
import { harmony, tension } from './orbit.ts'
import { entrance } from './voice.ts'

// Trim the sustained upper voices before their sends. A long delay
// can keep the glass octave ringing over the next chord.
const exterior = { pair: 0.68, air: 0.3, glow: 0.9, choir: 0.8 }

export function flightMix(players: Ensemble, scene: Scene, elapsed: number, now: number) {
  const { arc, drone, balance } = harmony(elapsed)
  const tide = tension(scene, arc)
  const { heat, pull, capture, after, rise } = tide
  // One underlying progression. The scene changes which octaves and
  // pulses are heard, never the pitches or the transport underneath.
  const color = balance * (1 - fade(pull + heat, 0.23, 1.19))
  const foundation = fade(rise, 0.06, 0.63)
  const light = fade(rise, 0.27, 0.93)
  const crest = fade(rise, 0.52, 1.12)
  const deep = 1 - fade(color, 0.04, 0.88)
  const presence = 0.074 + 0.926 * fade(rise, 0, 0.128)
  const high = presence * (1 - 0.89 * fade(-color, 0.14, 0.98))
  // Leave the brightest octave for the final approach. At rest the
  // two longest crescendos open it, each in a different voicing.
  const final = fade(arc, 0.82, 1)
  const hold = 1 - 0.44 * after
  players.set('depth', hold * deep * (0.21 + 0.63 * foundation + 0.39 * rise), now, 0.51)
  players.set('field', hold * (0.12 + 0.73 * foundation + 0.31 * light) * (0.24 + 0.76 * deep), now, 0.67)
  players.set('glow', exterior.glow * hold * (1.14 * light + 0.23 * heat + 0.55 * final) * (0.41 + 0.59 * deep), now, 0.38)
  players.set('pair', exterior.pair * high * (0.92 + 0.42 * foundation + 0.18 * color + 0.41 * final), now, 0.76)
  players.set('air', exterior.air * high * (0.056 + 0.31 * foundation + 1.98 * light + 1.3 * crest + 0.54 * heat + 1.61 * final), now, 0.54)
  players.set('choir', exterior.choir * high * (1.42 * crest + 0.28 * heat + 0.58 * final), now, 0.69)

  const acceleration = 0.046 * scene.boost + 0.019 * scene.surf + 0.018 * scene.proximity
  const compression = 0.015 * scene.surge * foundation + 0.018 * capture + 0.114 * heat + 0.078 * scene.shock
  const pedal = 0.165 * drone
  const bass = pedal + (0.24 + 0.76 * deep) * acceleration + compression
  players.weight(36.71 + 0.17 * scene.throttle - 0.38 * heat, Math.min(0.292, bass) * hold, now)
}

// Guide both openings into the same sustained climb. Give the shorter
// route time to acquire the bass and inner parts, even on a late join.
function progress(scene: Scene, at: number) {
  const t = scene.tour?.elapsed ?? at
  return t + (at - t) * fade(t, 0, 110)
}

function pressure(scene: Scene, t: number) {
  const shock = Math.max(swell(scene.starAge, 48.6, 2.8), swell(scene.starAge, 66.1, 3.2), scene.shock)
  const turn = swell(t, HORIZON, 10.6)
  const tide = 0.015 * scene.surf + 0.014 * turn
  return 0.005 + 0.017 * fade(t, 8, 58) + 0.015 * shock + tide
}

function rise(players: Ensemble, at: number, scene: Scene, now: number) {
  const t = progress(scene, at)
  const elapsed = t - HORIZON
  // Restore their full colour with the first light inside.
  const outside = 1 - fade(elapsed, 3, 29)
  const open = (level: number) => 1 - (1 - level) * outside
  const behind = clamp((1 - scene.heading) * 0.5, 0, 1) * (1 - fade(elapsed, 45, 72))
  const light = 1 - 0.19 * behind
  const onset = fade(t, 16, 186)
  const shadow = fade(t, 144, 206)
  // Thin the middle as the high pair comes into focus. The moving
  // inner colours fill the gap again on approach to the horizon.
  const detail = fade(t, 32, 124) * (1 - shadow)
  const descent = fade(t, 137, 336)
  const coda = fade(t, 291, 480)
  // Let the first bass descent and the first light inside carry
  // the suspended notes forward, even through the darkest bars.
  const ascent = 0.03 * fade(t, 86, 121) + 0.052 * fade(elapsed, 3, 36)
  const build = 0.913 * Math.exp(1.928 * Math.min(t / (HORIZON + entrance), 1) + ascent)
  const pulse = fade(t, 37, 276)
  const crest = fade(t, 366, 480)
  const field = 0.098 + 0.099 * fade(t, 9, 60) - 0.004 * detail - 0.081 * fade(t, 216, 401)
  const air = 0.156 + 0.142 * onset + 0.203 * detail + 0.182 * shadow + 0.122 * descent + 0.129 * coda
  players.set('depth', 0.142 * build + 0.031 * onset, now, 0.53)
  players.set('field', field * build, now, 0.64)
  players.set('pair', open(exterior.pair) * (0.21 + 0.131 * build + 0.12 * onset) * (1.21 - 0.21 * fade(t, 36, 202)), now, 0.68)
  players.set('glow', open(exterior.glow) * (0.177 * onset + 0.131 * descent + 0.063 * coda) * light * build, now, 0.48)
  players.set('pedal', 0.146 * fade(t, 48, 199) * build, now, 0.51)
  players.set('tide', (0.36 * pulse + 0.175 * coda) * build, now, 0.45)
  players.set('air', open(exterior.air) * light * build * air, now, 0.73)
  players.set('choir', open(exterior.choir) * light * build * (0.158 * shadow + 0.127 * descent + 0.06 * crest), now, 0.69)
  players.set('wake', behind * 0.86, now, 0.24)
  players.weight(36.708, pressure(scene, t) * (1 - fade(elapsed, 5, 30)), now)
}

export function passageMix(players: Ensemble, scene: Scene, time: number, now: number) {
  const since = time - HORIZON - entrance
  if (since < 6) rise(players, time, scene, now)
  if (since < -3) return
  players.set('solo', 0.48 + 0.52 * fade(since, -1.62, -0.26), now, 0.08)
  players.set('band', 0.59 + 0.41 * fade(since, -1, 1.23), now, 0.12)
  players.distance(fade(since, -2.5, 0.32), now)
}
