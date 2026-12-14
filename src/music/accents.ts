import type { Voicing } from './harmony.ts'
import { journey } from './journey.ts'
import type { Note, Stroke, Timbre } from './notation.ts'
import { duration } from './strokes.ts'

// Times and taps in quarter notes. A gesture can be almost two
// bars long. Reassign one interval to different instruments, keeping
// the written harmony underneath it free to move at its own pace.
type Mark = [at: number, tone: Timbre, degree: number, strength: number, pan: number, ...delays: number[]]
type Bar = readonly Mark[]
type Section = [first: number, end: number, bars: Bar[], beats?: 3 | 4]
type Change = { beat: number, chord: Voicing }

const level = { drop: 0.075, lift: 0.069, spark: 0.113, tread: 0.174 }

// A soft fifth in the left channel, carried by the room to the
// right, then farther away. Only after the second return do we
// hear the other pitch. Four bars for two attacks.
const signal: Bar = [[0.17, 'drop', 3, 0.91, -0.54, 3, 6]]
const answer: Bar = [[0.17, 'drop', 4, 0.59, 0.43, 3, 6]]
const opening = [signal, [], answer, []]
// A low answer breaks the silence after the first two calls.
const low: Bar = [[2, 'tread', 0, 0.44, 0.05, 3]]
const echo: Bar = [[1, 'drop', 3, 0.48, 0.21, 3]]
const departure: Section[] = [[0, 16, opening], [16, 32, [[], low, [], []]]]

// When G sharp stops moving, swell up into it from both sides.
// Keep the memory of that first distance even after the low
// voice takes on a different subdivision.
const dusk: Bar = [[0.18, 'lift', 3, 0.83, 0.39, 3]]
const away: Bar = [[0, 'lift', 2, 0.62, -0.49, 4]]
const star: Bar = [[0, 'tread', 0, 0.73, -0.07, 3], [1.5, 'drop', 3, 0.78, 0.52, 3]]
const pull: Bar = [[0, 'tread', 0, 0.61, 0.09], [1, 'lift', 3, 0.85, -0.51, 3]]
const weight: Bar = [[0, 'tread', 0, 0.77, -0.08, 1.5, 3]]
const turn: Bar = [[0.47, 'drop', 3, 0.66, 0.57, 1.5], [2, 'tread', 0, 0.57, -0.07]]
const surf: Bar = [[0, 'tread', 0, 0.77, -0.07, 3], [0, 'spark', 2, 0.68, 0.41, 1.5, 3]]
const bank: Bar = [[0, 'spark', 2, 0.83, -0.49, 1.5, 3], [0, 'lift', 3, 0.73, 0.44]]
const rise: Bar = [[0, 'spark', 2, 0.86, -0.37, 1.5], [3, 'spark', 2, 0.72, -0.42]]

// The last answer before black. In the interior invert its
// envelope. Blurred swells reach the other ear faster, then
// divide a single bar in three as the walls unfold.
const last: Bar = [[0, 'drop', 3, 0.72, -0.53, 3]]
const light: Bar = [[0, 'lift', 3, 0.85, 0.58, 2]]
const halo: Bar = [[0, 'lift', 3, 0.83, -0.52, 2]]
const tide: Bar = [[0.05, 'drop', 3, 0.78, 0.36, 2]]
const triplets: Bar = [[0, 'spark', 2, 0.89, -0.39, 4/3, 8/3]]
const wall: Bar = [[0, 'spark', 2, 0.77, 0.49, 4/3, 8/3], [0.5, 'lift', 3, 0.64, -0.43]]
const mirror: Bar = [[0, 'lift', 3, 0.76, 0.51, 1.5], [2, 'spark', 2, 0.73, -0.51, 1]]
const ripple: Bar = [[0, 'spark', 2, 0.78, -0.52, 1, 2], [1, 'lift', 3, 0.61, 0.52]]

// The two notes heard at departure are now close enough
// to fit in one bar. The last tap belongs to the lower octave.
const liftOff: Bar = [[0, 'drop', 3, 0.89, -0.46, 1.5], [3, 'drop', 4, 0.71, 0.33, 1.5]]
const thread: Bar = [[0.5, 'spark', 2, 0.86, -0.41, 1.5, 3]]
const steps: Bar = [[0, 'spark', 2, 0.83, 0.44, 1.5], [2, 'spark', 2, 0.63, -0.39, 1.5]]
const wallCall: Bar = [[0, 'drop', 3, 0.86, -0.54, 1.5], [3, 'drop', 4, 0.71, 0.43]]
const openingOut: Bar = [[0, 'tread', 0, 0.83, 0.08], [0, 'spark', 2, 0.89, -0.46, 1.5, 3]]

// The two notes come back reflected, first the high C from
// the right and then G from the left. Leave a bar of open water.
const reflection: Bar[] = [
  [[0.17, 'drop', 4, 1.26, 0.49, 3, 6]], [],
  [[0.17, 'drop', 3, 1.19, -0.53, 3, 6]], [],
]

// Slow fourths in the high voice. A much quicker answer
// follows the inner third down from A through A flat to G.
const pair: Bar = [[0.48, 'drop', 3, 0.89, -0.4, 1.5]]
const reply: Bar = [[0.48, 'drop', 3, 0.81, 0.45, 1.5]]
const liftIntoLight: Bar = [[0.11, 'lift', 3, 1.06, 0.51, 1.5]]
const offbeat: Bar = [[0.5, 'spark', 2, 0.84, -0.49, 1, 2], [3.5, 'spark', 2, 0.68, 0.49]]
const rippleBack: Bar = [[0.5, 'spark', 2, 0.94, 0.42, 1.5], [3, 'spark', 2, 0.88, -0.38, 1.5]]

// One more clear transmission in the spiral, against the lower
// quarters. As the orbits shrink, take time out of the echoes.
// The eighths in the bass accelerate under a sustained upper pair.
const memory: Bar[] = [
  [[0.085, 'drop', 3, 1.29, -0.54, 1.25, 2.5]],
  [[0.085, 'drop', 4, 0.97, 0.43, 1.25, 2.5]],
]
const spiral: Bar = [[0, 'spark', 2, 0.89, 0.49, 4/3, 8/3], [0, 'drop', 3, 0.73, -0.44, 2]]
const binary: Bar = [[0, 'spark', 2, 0.76, -0.39, 1, 2], [1.5, 'spark', 2, 0.54, 0.38, 1]]
const orbit: Bar = [[0, 'spark', 2, 0.82, -0.5, 0.75], [1.5, 'spark', 2, 0.69, 0.43, 0.75, 1.5]]
const together: Bar = [[0, 'spark', 2, 0.93, 0.48, 0.5, 1], [1.5, 'spark', 2, 0.77, -0.48, 0.5, 1]]
// Each change of harmony now takes three beats. Divide it
// equally between the two stars. Their replies come closer
// and closer together, finally giving one last beat to the room.
const orbiting: Bar = [[0, 'spark', 2, 0.81, -0.59, 0.75], [1.5, 'spark', 2, 0.64, 0.59, 0.75]]
const passing: Bar = [[0, 'spark', 2, 0.8, -0.45, 0.75], [1.5, 'spark', 3, 0.44, 0.45, 0.75]]
const meeting: Bar = [[0, 'spark', 2, 0.86, -0.34, 0.5, 1], [1.5, 'spark', 3, 0.51, 0.34, 0.5, 1]]
const collision: Bar = [[0, 'tread', 0, 0.92, -0.04], [0, 'drop', 3, 0.93, 0.36]]
const front: Bar = [[0, 'tread', 0, 0.91, 0.06], [0, 'spark', 2, 0.98, -0.44, 0.5, 1]]
const ascent: Bar = [
  [0, 'spark', 2, 0.89, -0.47, 0.5, 1], [2, 'spark', 2, 0.88, 0.49, 0.5, 1],
]
const crest: Bar = [[0, 'spark', 2, 0.79, 0.41, 0.5, 1], [2, 'spark', 2, 0.64, -0.45, 0.5, 1]]
const contact = journey.horizon.exterior + journey.contact
const shock = journey.horizon.exterior + journey.front

const full: Section[] = [
  ...departure, [32, 48, [echo, [], [], low]],
  [48, 60, [[], [], pull]], [60, 80, [star, [], low, echo, []]],
  [80, 88, [weight, []]],
]
const tour: Section[] = [
  [88, 112, [weight, [], turn, surf, low, dusk]], [112, 144, [surf, turn, weight, bank]],
  [144, 176, [surf, rise, bank, turn]], [176, 216, [bank, rise, light, surf, turn]],
  [216, 236, [bank, tide, dusk, last, []]],
  [248, 272, [light, halo, tide]], [272, 284, [triplets, wall, []]],
  [290, 296, [liftOff, []]], [296, 304, [thread, rise]], [304, 312, [rise, thread]],
  [312, 324, [thread, steps, []]], [324, 336, [openingOut, [], rise]],
  [336, 352, [wallCall, thread, steps, rise]], [352, 356, [last]],
  [356, 372, reflection], [376, 384, [away, []]], [384, 404, [low, thread, steps, [], light]],
  [404, 424, [triplets, pair, reply, pair, liftIntoLight]],
  [428, 436, memory], [436, 452, [[], triplets, [], thread]],
  [452, 468, [offbeat, [], [], rippleBack]], [468, 488, [[], steps, rise, offbeat, rippleBack]],
  [488, 492, [openingOut]],
  [496, 508, [weight, triplets, wall, []], 3],
  [508, 514, [orbiting], 3], [514, 526, [passing], 3], [526, 538, [meeting], 3],
  [538, contact, [[[0, 'lift', 3, 0.96, -0.11]]], 3],
  [contact, shock, [collision, together]],
  [shock, 564, [front, ascent, crest, ascent]], [564, 572, [crest, [[0, 'drop', 3, 0.57, -0.54]]]],
]

const free: Section[] = [
  ...departure, [32, 64, [echo, [], [], dusk, [], low, [], []]],
  [64, 120, [low, [], turn, [], echo, [], pull, []]],
  [120, 184, [surf, turn, weight, bank]], [184, 256, [dusk, [], answer, [], signal, [], [], halo]],
  [256, 328, [signal, light, [], turn]], [328, 400, [light, wall, triplets, mirror]],
  [400, 448, [weight, turn, surf, bank]], [448, 512, [mirror, tide, ripple, halo]],
  [512, 576, [signal, [], [], away, answer, [], dusk, []]], [576, 616, [pull, [], star, tide]],
  [616, 664, [bank, rise, halo, turn]], [664, 712, [spiral, triplets, wall, mirror]],
  [712, 744, [orbit, binary]], [744, 776, [together, ascent, binary, crest]],
  [776, 824, [turn, dusk, signal, []]], [824, 864, [answer, [], halo, [], signal, [], [], dusk]],
]

function impulse(notes: Note[], changes: Change[], i: number, at: number, beat: number, mark: Mark, end: number) {
  const [, tone, degree, strength, pan, ...taps] = mark
  const key = changes[i].chord[degree]
  const length = duration(tone, key)
  // A pitch can stay in the room for as long as it is still
  // written. Test the actual register to protect the two sevenths.
  while (changes[i+1]?.chord.includes(key)) i++
  const stop = Math.min(end, changes[i+1]?.beat ?? end) * beat
  for (const [index, lag] of [0, ...taps].entries()) {
    const time = (at + lag) * beat
    if (time + length > stop - 0.035) break
    const point: Stroke = {
      part: 'motion', tone, key, length, at: time, word: '', delay: lag * beat,
      pan: [pan, -Math.sign(pan) * 0.66, Math.sign(pan) * 0.78][index],
      level: level[tone] * strength * (tone === 'spark' ? [1, 0.66, 0.48] : [1, 0.54, 0.31])[index],
    }
    notes.push(point)
  }
}

export function accents(notes: Note[], changes: Change[], beat: number, outside = false) {
  const route = changes[0].beat ? [[journey.extension, 88, opening] satisfies Section] : full
  const score = outside ? free : [...route, ...tour]
  let i = 0
  for (const [at, mark] of figures(score)) {
    while (changes[i+1]?.beat <= at) i++
    impulse(notes, changes, i, at, beat, mark, outside ? 864 : 572)
  }
}

function* figures(score: Section[]) {
  for (const [start, end, bars, beats = 4] of score) {
    for (let bar = start; bar < end; bar += beats) {
      const marks = bars[((bar - start) / beats) % bars.length]
      for (const mark of marks) yield [bar + mark[0], mark] as const
    }
  }
}
