import { accents } from './accents.ts'
import { clamp } from '../flight/geometry.ts'
import { chords, layer } from './harmony.ts'
import { fade, Movement, staff, swell, type Note, type Scene } from './notation.ts'

// Twelve minutes, 216 bars of 4/4 at 72 bpm. A chord usually gets
// two bars. Shorten the approach to a cadence or linger on its answer.
// The arcs of light and sub-bass are written independently. These are
// the dynamics at rest. Balance ranges from deep pedal (-100) to
// suspended upper voices (+100), independent of overall loudness.
type Cue = [voicing: keyof typeof chords, intensity: number, drone: number, balance: number, bars?: number]
const score: Cue[] = [
  // I. D sharp minor. Falling whole tones contract into
  // semitones. Hold C sharp a second time before moving to D.
  ['Dsm',   14,  0,  74, 4], ['Cs',     19,  0,  64, 3], ['Bmaj7',  23,  0,  47, 3],
  ['Asm7',  27,  0,  19, 3], ['Amaj7',  24,  0, -14, 3], ['Gsm7',   20,  0, -26, 3],
  ['Cs',    27,  0, -18, 1], ['Cs',     35,  9,   4, 1], ['Dsus',   39, 16,  17, 3],

  // 1:20  The bass comes up through E for its first glimpse of F.
  ['Dm',      23,   0,  39], ['DmC',     29,   0,  17], ['Bb',      31,   0,  -4], ['DmA',     37,   6, -17, 1],
  ['Gm7',     44,  17,  -8], ['Csus',    51,  27,  11], ['CE',      57,  39,  25, 1], ['F6',      62,  57,  18, 4],
  ['F',       55,  36, -14], ['Dm7',     43,  12,  -7], ['BbD',     34,   0,  23], ['GD',      28,   0,  55],

  // 2:40  G and F each turn minor. From C minor open out into E flat.
  ['GmD',     26,   0,  67, 3], ['Dm',      21,   0,  43, 1], ['FC',      24,   0,  11], ['FmC',     28,   0, -21],
  ['Cm',      37,  28, -39], ['Eb6',     41,  36, -58, 1], ['Eb',      36,  19, -76, 3], ['BbD',     29,   0, -88],
  ['GmD',     24,   0, -96, 3], ['BbD',     18,   0, -87, 1], ['Dm',      11,   0, -73], ['D5',       6,   0, -61],

  // II. 4:00  Keep F sounding while D falls to D flat, then C.
  ['Dsus',     9,   0, -23], ['Dm',      15,   0,  14, 3], ['BbD',     23,   0,  56, 1], ['BbOpen',  29,   0,  71],
  ['Bbm',     32,   0,  36], ['FA',      36,  11,  -7, 1], ['FC',      38,  18, -19, 1], ['C',       46,  22,   4, 4],
  ['Cm',      52,  14,  17], ['CmEb',    58,   0,  33], ['GmD',     62,  16,  45], ['G',       66,  32,  34],

  // 5:20  Let C minor lead to A flat. Lift the bass a semitone.
  // The answer is F major over A, stretching into A minor.
  ['C9',      72,  47,  21], ['CE',      77,  53,   7], ['F6',      83,  64,   0, 3], ['F',       89,  73,  12, 1],
  ['Dm7',     83,  51,  27, 3], ['Csus',    71,  34,  51, 1], ['Cm',      61,  17,  74], ['Ab',      53,   0,  83],
  ['FmAb',    41,   0,  66], ['FA',      32,   0,  39], ['Asus',    26,   0,  12], ['Am',      21,   0,   3],

  // 6:40  Strip away the answers to leave the lowest fifth.
  ['C',       19,   0,  44], ['FC',      22,   0,  68, 1], ['FA',      25,   0,  73, 3], ['Gm7',     28,   7,  32],
  ['Gm',      26,  34, -33], ['DmA',     22,  47, -74], ['Bb',      17,  23, -98], ['BbD',     11,   0, -75],
  ['Dm',       5,   0, -55], ['Dsus',     0,   0, -18], ['D5',       3,   0,  33], ['DmC',      7,   0,  67],

  // III. 8:00  The opening of the second movement returns in
  // a different rhythm. The ninth resolves above the rising bass.
  ['BbOpen',  13,   0,  92, 3], ['Bbm',     19,   0,  81, 1], ['FA',      23,   0,  53], ['Gm',      28,   0,  19],
  ['DmA',     31,   0, -18], ['Dsus',    36,   5, -32, 3], ['Dm',      41,  13, -23, 1], ['BbD',     44,   0,   3],
  ['GmD',     47,   0,  24], ['GD',      51,   0,  43], ['CE',      54,   8,  31], ['F6',      57,  16,   8],

  // 9:20  Give A a third at last. Resolve the C sharp up to D.
  ['F',       61,  25, -16], ['Dm',      64,  31, -25], ['C9',      67,  38, -18], ['Bb',      71,  48,  -2],
  ['DmA',     74,  52,  12], ['Gm7',     79,  56,  23, 1], ['G',       83,  62,  31, 3], ['DmA',     88,  68,  22],
  ['Asus',    91,  77,   8], ['ACs',     95,  87,   0], ['Dsus',   100, 100,   3], ['D',       96,  91,  12],

  // 10:40  The opening returns over the remnants of the
  // eighths. Pass the final C sharp forward across the seam.
  ['GD',      83,  68,  27], ['GmD',     71,  43,  41], ['D5',      59,  24,  62], ['Dm',      47,   6,  51],
  ['Dsm',     38,   0,   9], ['Cs',      31,   0, -26], ['Bmaj7',   26,   0, -12], ['Asm7',    23,   0,  19],
  ['Amaj7',   21,   0,  42], ['Gsm7',    19,   0,  63], ['Cs',      16,   0,  77], ['Cs',      13,   0,  73],
]

function exterior() {
  const quarter = 60 / 72
  let cursor = 0
  const notes: Note[] = []
  const changes = score.map(([name, strength, bass, color, bars = 2]) => {
    const beat = cursor
    const time = beat * quarter
    const span = 4 * bars * quarter
    cursor += 4 * bars
    const chord = chords[name]
    return { beat, time, span, chord, weight: strength / 100, drone: bass / 100, balance: color / 100 }
  })
  const repeat = cursor * quarter
  layer(notes, changes)
  accents(notes, changes, quarter, true)
  // Separate D and A from the harmony under pilot control. These
  // voices are silent until we are close and travelling inward.
  const low = staff(notes, 'wake', 'swell')
  const high = staff(notes, 'wake', 'pad')
  for (let i = 0; i < score.length; i += 6) {
    const at = changes[i].time
    const duration = (changes[i + 6]?.time ?? repeat) - at
    low(at, 38, duration, 0.075)
    low(at, 45, duration, 0.044, 0.08)
    high(at, 50, duration, 0.045, -0.57)
    high(at, 57, duration, 0.038, 0.67)
  }
  return { changes, movement: new Movement(notes, repeat) }
}

export const orbit = exterior()

export function harmony(elapsed: number) {
  const phase = elapsed % orbit.movement.repeat
  const list = orbit.changes
  // Each section is 24 bars. Start near the change and correct
  // for the occasional shortened bar or longer resolution.
  let index = Math.floor(phase / orbit.movement.repeat * list.length)
  while (list[index].time > phase) index--
  while (list[index + 1]?.time <= phase) index++
  const { time, span, weight, drone, balance, chord } = list[index]
  const root = chord[0]
  const previous = list[(index + list.length - 1) % list.length]
  const next = list[(index + 1) % list.length]
  const blend = fade((phase - time) / span, 0.04, 1)
  return {
    root,
    // Leave a clear interval for the pressure oscillator to retune.
    enterBass: previous.chord[0] === root ? 1 : fade(phase - time, 0.32, 0.86),
    leaveBass: next.chord[0] === root ? 1 : fade(time + span - phase, 0.26, 0.73),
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
