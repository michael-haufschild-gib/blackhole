import { HORIZON } from '../flight/tour.ts'
import { track } from '../flight/track.ts'
import { clamp } from '../flight/geometry.ts'
import type { Ensemble } from './ensemble.ts'
import { fade, hz, swell, type Scene } from './notation.ts'
import { harmony, orbit, tension } from './orbit.ts'
import { entrance } from './voice.ts'
import { journey, shortRoute } from './journey.ts'

// Trim the sustained upper voices before their sends. A long delay
// can keep the outer voices ringing over the next chord.
const exterior = { pair: 0.47, air: 0.102, glow: 0.54, choir: 0.42 }

export function flightMix(players: Ensemble, scene: Scene, elapsed: number, now: number) {
  const { arc, drone, balance, root: key, enterBass, leaveBass } = harmony(elapsed)
  const tide = tension(scene, arc)
  const { heat, pull, capture, after, rise } = tide
  // A manual dive can come from any key in the long score. Exchange
  // its third and passing notes for the open fifth of the crossing.
  // Reversing the ship uncovers the same continuing progression.
  const approach = fade(scene.inbound ?? 0, 0, 0.42) * fade(scene.proximity, 0.18, 0.93)
  players.set('wake', approach, now, 0.29)
  const phase = elapsed % orbit.movement.repeat
  const first = fade(phase, 0, 57) * (1 - fade(phase, 676, 720))
  const enter = first + (1 - first) * fade(pull + heat, 0.23, 0.86)
  const outside = (1 - 0.9 * approach) * (0.012 + 0.988 * enter)
  const color = balance * (1 - fade(pull + heat, 0.23, 1.19))
  const away = fade(-scene.heading, -0.63, 0.84)
  const clear = fade(Math.abs(scene.altitude ?? 0), 0.04, 0.38)
  const foundation = fade(rise, 0.06, 0.63)
  const light = fade(rise, 0.27, 0.93)
  const crest = fade(rise, 0.52, 1.12)
  const deep = 1 - 0.84 * fade(color, 0.04, 0.88)
  const presence = 0.074 + 0.926 * fade(rise, 0, 0.128)
  const high = outside * (0.53 + 0.47 * light) * presence * (1 - 0.89 * fade(-color, 0.14, 0.98))
  // Leave the fullest chord for the final approach. At rest the
  // two longest crescendos open it, each in a different voicing.
  const final = fade(arc, 0.82, 1)
  const space = 0.7 + 0.3 * Math.max(fade(pull + heat, 0.32, 0.77), fade(Math.min(phase, 720 - phase), 32, 68))
  const hold = space * outside * (1 - 0.44 * after) * (1 - 0.27 * light)
  const opening = (1 - enter) * (1 - approach)
  const seam = Math.min(phase, orbit.movement.repeat - phase)
  const rhythm = (0.119 + 0.152 * fade(seam, 0, 1.21)) * opening
  const root = 0.165 * opening
  const basses = hold * (1 - 0.28 * away) * deep * (0.21 + 0.52 * foundation + 0.29 * rise)
  players.set('motion', (0.134 + 0.034 * fade(seam, 0, 2.8)) * opening + hold * (0.37 + 0.37 * light + 0.27 * heat + 0.17 * final), now, 0.38)
  players.set('depth', root + (0.73 + 0.12 * first) * basses, now, 0.51)
  players.set('field', 0.95 * rhythm + hold * (0.12 + 0.63 * foundation + 0.24 * light) * (0.24 + 0.76 * deep), now, 0.67)
  players.set('glow', exterior.glow * hold * (1.14 * light + 0.23 * heat + 0.55 * final) * (0.41 + 0.59 * deep), now, 0.38)
  players.set('pair', 0.045 * opening + (1 + 0.24 * away) * exterior.pair * high * (0.92 + 0.42 * foundation + 0.18 * color + 0.41 * final), now, 0.76)
  players.set('air', (1 + 0.38 * clear) * exterior.air * high * (0.056 + 0.31 * foundation + 1.98 * light + 1.3 * crest + 0.54 * heat + 1.61 * final), now, 0.54)
  players.set('choir', exterior.choir * high * (1.42 * crest + 0.28 * heat + 0.58 * final), now, 0.69)

  const acceleration = 0.046 * scene.boost + 0.019 * scene.surf + 0.018 * scene.proximity
  const compression = 0.015 * scene.surge * foundation + 0.018 * capture + 0.114 * heat + 0.078 * scene.shock
  players.set('pedal', outside * drone * 0.94, now, 0.57)
  players.set('tide', hold * (0.33 * foundation + 0.54 * light + 0.38 * final), now, 0.34)
  const bass = (0.24 + 0.76 * deep) * acceleration + compression
  const pressure = Math.min(0.119, bass) * hold * enterBass * leaveBass
  players.weight(hz(approach > 0.5 ? 26 : key - 12), pressure + 0.028 * approach, now)
}

// Guide both openings into the same sustained climb. Give the shorter
// route time to acquire the bass and inner parts, even on a late join.
function progress(scene: Scene, at: number) {
  const t = scene.tour?.elapsed ?? at
  return t + (at - t) * fade(t, 39, 128)
}

// Each voice has its own long line. Let the middle take the
// downbeat while the bass recedes, then invert that balance over
// the horizon. From the first light on, more of the growth comes
// from the diminishing note values and changing instrumentation.
const motion = track(
  [0, 0.14], [2, 0.161], [6, 0.227], [21, 0.253], [54, 0.336], [66, 0.39], [88, 0.53], [129, 0.58],
  [175, 0.63], [215, 0.56], [269, 0.52], [310, 0.61], [358, 0.74], [380, 0.59], [429, 0.79], [452, 0.69], [468, 0.83],
)
const basses = track(
  [0, 0.146], [7, 0.172], [20, 0.185], [52, 0.217], [86, 0.289], [127, 0.38],
  [158, 0.4], [195, 0.51], [243, 0.43], [288, 0.56], [350, 0.51], [359, 0.46], [417, 0.59], [468, 0.73],
)
const middle = track(
  [0, 0.088], [1.55, 0.234], [12, 0.217], [36, 0.209], [72, 0.244], [110, 0.37], [158, 0.48],
  [191, 0.21], [225, 0.358], [261, 0.55], [269, 0.48], [302, 0.39], [330, 0.36], [386, 0.42], [450, 0.42], [461, 0.54], [470, 0.39], [478, 0.58],
)
const answers = track(
  [0, 0.042], [12, 0.087], [36, 0.135], [80, 0.163], [130, 0.25], [200, 0.32],
  [239, 0.38], [262, 0.41], [306, 0.31], [322, 0.39], [375, 0.47], [409, 0.42], [450, 0.51], [463, 0.66], [470, 0.51], [478, 0.6],
)
const octaves = track([19, 0.12], [50, 0.26], [70, 0.45], [72, 0.45], [122, 0.62], [176, 0.55], [262, 0.69], [332, 0.84], [403, 0.87], [462, 1.1])
const steps = track([73, 0.29], [112, 0.45], [115, 0.45], [178, 0.61], [229, 0.52], [311, 0.61], [374, 0.84], [425, 0.9], [454, 1.39], [466, 1.19], [473, 1.39])
const breath = track([48, 0.24], [116, 0.32], [174, 0.44], [225, 0.56], [295, 0.66], [368, 0.51], [426, 0.62], [464, 0.89])

// Dip below the approaching chord, move the sub while it is
// inaudible, then return an octave under the new bass.
function pressure(players: Ensemble, at: number, now: number, level: number, tour: Scene['tour']) {
  const short = shortRoute(tour)
  const line = short ? journey.compact : journey.exterior
  const beat = at / journey.beat - (short ? journey.extension : 0)
  let i = 0
  while (line[i+1] && line[i+1].beat <= beat) i++
  const key = line[i].chord[0]
  const on = i && line[i-1].chord[0] !== key ? fade(beat - line[i].beat, 0.39, 0.97) : 1
  const next = line[i+1]
  const off = next && next.chord[0] !== key ? fade(next.beat - beat, 0.32, 0.8) : 1
  players.weight(hz(key - 12), level * on * off * (1 - fade(at, 68, 73)), now)
}

function rise(players: Ensemble, at: number, scene: Scene, now: number) {
  const t = progress(scene, at)
  const elapsed = t - HORIZON
  const behind = clamp((1 - scene.heading) * 0.5, 0, 1) * fade(elapsed, 0, 4) *
    (1 - fade(elapsed, entrance - 10, entrance - 2))
  const direct = 1 - 0.23 * behind
  const touch = 0.037 + 0.809 * fade(t, 0, 1.43) + 0.154 * fade(t, 1, 6)
  const shock = Math.max(swell(scene.starAge, 48.6, 2.8), swell(scene.starAge, 66.1, 3.2), scene.shock)
  const star = 0.15 * shock + 0.17 * swell(scene.starAge, 22, 5.1)
  const roll = 0.16 * scene.surf * scene.surge
  const merger = swell(elapsed, journey.contact * journey.beat, 2.43)
  const front = swell(elapsed, journey.front * journey.beat, 2.13)
  const bloom = swell(t, 466.7, 4.4)
  const gallery = fade(elapsed, 45, 70) * fade(80 - elapsed, 0, 2)
  const walls = fade(elapsed, 54, 70) * fade(95 - elapsed, 0, 6)
  const water = fade(t, 294, 301) * fade(319 - t, 0, 9)
  const spiral = fade(t, 380, 396) * fade(410 - t, 0, 4)
  const exchange = fade(t, 420, 428) * fade(450 - t, 0, 3)
  const sub = (0.36 + 0.19 * fade(t, 67, 385)) * (0.18 + 0.82 * fade(t, 7, 52))
  players.set('motion', motion(t) * (1 + star + 0.33 * walls + 0.14 * exchange + 0.2 * front + roll) * direct, now, 0.31)
  players.set('depth', touch * (1 + star + 0.19 * merger - 0.27 * water) * basses(t), now, 0.53)
  players.set('field', (1 + star + 0.12 * bloom) * middle(t), now, 0.64)
  players.set('pair', (1 + 0.18 * bloom) * answers(t), now, 0.68)
  players.set('glow', (1 + roll + 0.42 * walls + 0.14 * front) * direct * octaves(t), now, 0.48)
  players.set('pedal', sub * (1 + 0.22 * merger + 0.24 * front), now, 0.51)
  players.set('tide', 0.95 * steps(t) * (1 + roll + 0.91 * gallery + 0.27 * spiral + 0.14 * merger + 0.11 * front), now, 0.45)
  players.set('air', direct * (0.35 + 0.48 * fade(t, 93, 410)), now, 0.73)
  players.set('choir', (1 + 0.19 * front) * direct * breath(t), now, 0.69)
  players.set('wake', behind * 0.66, now, 0.24)
  pressure(players, at, now, touch * (0.005 + 0.011 * shock), scene.tour)
}

export function passageMix(players: Ensemble, scene: Scene, time: number, now: number) {
  const since = time - HORIZON - entrance
  if (since < 6) rise(players, time, scene, now)
  if (since < -3) return
  // The singer takes over from the much larger sustained chord.
  // Bring the backing up behind him as its low voices fall away.
  players.set('solo', 0.414 * (0.48 + 0.52 * fade(since, -1.62, -0.26)), now, 0.08)
  players.set('band', 0.386 * (0.59 + 0.41 * fade(since, -1, 1.23)), now, 0.12)
  players.distance(fade(since, -2.5, 0.32), now)
}
