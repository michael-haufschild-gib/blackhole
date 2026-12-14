import { clamp } from '../flight/geometry.ts'
import { chords, layer } from './harmony.ts'
import { fade, Movement, swell, type Note, type Scene } from './notation.ts'

// Twelve minutes, 216 bars of 4/4 at 72 bpm. Two bars per voicing.
// The arcs of light and sub-bass are written independently. These are
// the dynamics at rest. Balance ranges from deep pedal (-100) to
// suspended upper voices (+100), independent of overall loudness.
type Cue = [voicing: keyof typeof chords, intensity: number, drone: number, balance: number]
const score: Cue[] = [
  // 0:00   Two tones over D. Only the middle voices change at first.
  ['Dsus',  16,   0,  61], ['Dm',    22,   0,  48], ['DmC',   27,   4,  17], ['Bb7',   30,  15,   0],
  ['FA',    30,   8, -23], ['Gm',    24,   0, -44], ['DmA',   30,   0, -13], ['Bb7',   43,  22,  21],
  ['C9',    38,  16,  43], ['Dm',    31,   0,  34], ['BbD',   36,   0,  13], ['Gd',    25,   0,  -8],

  // 1:20   Break out of the pedal. First small crest in F major.
  ['Dm9',   31,   0, -24], ['C9',    36,   0, -38], ['Bb7',   42,   0, -24], ['Csus',  47,  11,   5],
  ['Dm',    51,  27,  16], ['CE',    58,  35,  31], ['F',     65,  65,   7], ['Dm9',   61,  74, -20],
  ['Bb7',   57,  43,  13], ['Gm9',   45,  19,  40], ['Am',    32,   0,  64], ['Csus',  23,   0,  72],

  // 2:40   Fall by steps. A borrowed E-flat dims the upper register.
  ['C9',    28,   0,  68], ['Bb',    26,   0,  46], ['Am',    23,   0,  11], ['Gm',    28,  16, -21],
  ['EbB',   39,  49, -45], ['Bb',    43,  20, -66], ['Csus',  32,   0, -82], ['Dm',    24,   0, -95],
  ['Eb',    18,   0, -72], ['BbD',   13,   0, -86], ['Dm9',    9,   0, -93], ['Dsus',   6,   0, -70],

  // 4:00   Space opens again. Keep the fifth while the bass climbs.
  ['Dm',     9,   0,  12], ['BbD',   15,   0,  53], ['Gd',    21,   0,  66], ['Dm9',   29,   0,  47],
  ['CE',    35,   9,  12], ['F',     44,  18, -18], ['DmC',   42,  34, -29], ['Bb7',   46,  22, -12],
  ['Gm9',   52,  11,   5], ['DmA',   58,   0,  23], ['Bb7',   65,  16,  47], ['C9',    71,  44,  36],

  // 5:20   First long crest. Delay the tonic with two suspensions.
  ['Dm9',   75,  56,  24], ['BbD',   80,  64,   7], ['Gd',    86,  74,   0], ['Dsus',  92,  87,   9],
  ['Dm',    84,  62,  18], ['DmC',   72,  41,  35], ['Bb7',   61,  17,  66], ['FA',    49,   0,  85],
  ['Gm',    38,   0,  46], ['Am',    32,   0,  12], ['C',     23,   0, -17], ['FC',    19,   0,   8],

  // 6:40   Leave the high layers hanging and descend into near silence.
  ['C9',    21,   0,  55], ['Csus',  18,   0,  83], ['EbB',   24,   0,  68], ['Gm',    31,  20,  19],
  ['Bb',    26,  45, -39], ['EbB',   21,  62, -94], ['Eb',    17,  38, -98], ['BbD',   11,   6, -63],
  ['Dm9',    6,   0,  10], ['Dsus',   0,   0,  24], ['Dm',     3,   0,  44], ['DmC',    7,   0,  73],

  // 8:00   The opening pair returns over a different bass.
  ['Bb7',   13,   0,  92], ['DmA',   21,   0,  63], ['Gm9',   31,   0,  34], ['FA',    36,   0,   6],
  ['Bb7',   42,   0, -20], ['C9',    46,  15,  -5], ['Dm9',   52,  23,  22], ['CE',    44,   0,  39],
  ['F',     37,   0,  37], ['DmC',   43,   0,  12], ['Bb7',   52,  12,   1], ['Am',    61,  19, -12],

  // 9:20   Longest climb, hold the dominant and let it change color.
  ['Gm',    64,  28, -18], ['DmA',   67,  32, -11], ['Bb',    71,  43,   0], ['Csus',  75,  54,  14],
  ['Dm9',   79,  57,  28], ['C9',    82,  61,  38], ['Bb7',   85,  74,  52], ['Gm9',   89,  81,  27],
  ['Asus',  93,  84,  13], ['A',     96,  91,   0], ['Dsus', 100, 100,   5], ['D',     88,  85,  19],

  // 10:40   Major release. The third dissolves before the loop closes.
  ['Gd',    73,  56,  24], ['D',     62,  43,  47], ['Asus',  53,  24,  70], ['DmA',   42,   6,  15],
  ['Bb7',   32,   0, -27], ['FC',    25,   0, -16], ['C9',    22,   0,  37], ['Dm9',   29,  16,  61],
  ['BbD',   25,   0,  80], ['Dm',    19,   0,  64], ['Gd',    15,   0,  42], ['Dsus',  12,   0,  61],
]

function exterior() {
  const span = 8 * 60 / 72
  const notes: Note[] = []
  const changes = score.map(([name, strength, bass, color], i) => {
    const time = i * span
    const chord = chords[name]
    layer(notes, time, span, chord)
    return { time, span, chord, weight: strength / 100, drone: bass / 100, balance: color / 100 }
  })
  return { changes, movement: new Movement(notes, score.length * span) }
}

export const orbit = exterior()

export function harmony(elapsed: number) {
  const phase = elapsed % orbit.movement.repeat
  const list = orbit.changes
  const index = Math.min(list.length - 1, Math.floor(phase / list[0].span))
  const { time, span, weight, drone, balance } = list[index]
  const next = list[(index + 1) % list.length]
  const blend = fade((phase - time) / span, 0.04, 1)
  return {
    arc: weight + (next.weight - weight) * blend,
    drone: drone + (next.drone - drone) * blend,
    balance: balance + (next.balance - balance) * blend,
  }
}

export function tension(scene: Scene, arc: number) {
  const age = scene.starAge
  const capture = fade(age, 12, 41) * (1 - fade(age, 65, 80))
  const tear = 0.62 * swell(age, 48.6, 3.45) + swell(age, 66.1, 4.55)
  const speed = 0.28 * scene.throttle + 0.47 * scene.boost + 0.65 * scene.surf
  const heat = Math.max(tear, scene.shock)
  const pull = speed + 0.39 * scene.proximity + 0.27 * capture
  const after = swell(age, 73.8, 4.04)
  const rise = clamp(arc + (0.49 * pull + 0.72 * heat) * (1 - 0.53 * arc) - 0.34 * after, 0, 1.19)
  return { heat, capture, pull, after, rise }
}
