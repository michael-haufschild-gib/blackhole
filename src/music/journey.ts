import { chords, type Voicing } from './harmony.ts'
import type { Scene } from './notation.ts'
import { timing } from './timing.ts'

const voices = {
  'D#m': chords.Dsm, 'C#': chords.Cs, Bmaj7: chords.Bmaj7,
  'A#m7': chords.Asm7, Amaj7: chords.Amaj7, 'G#m7': chords.Gsm7,
  D5: chords.D5, Dsus: chords.Dsus, Dm: chords.Dm, Dm7: chords.Dm7, D: chords.D,
  'Dm/C': chords.DmC, 'Dm/A': chords.DmA, 'Bb/D': chords.BbD, Bb: chords.Bb, Bbadd9: chords.Bb9,
  'Gm/D': chords.GmD, 'G/D': chords.GD, Gm: chords.Gm, Gm7: chords.Gm7, G: chords.G,
  C: chords.C, Cadd9: chords.C9, Csus: chords.Csus, 'C/E': chords.CE,
  Cm: chords.Cm, 'Cm/Eb': chords.CmEb, Eb: chords.Eb, Eb6: chords.Eb6,
  Bbm: chords.Bbm, 'Fm/C': chords.FmC, 'Fm/Ab': chords.FmAb,
  F: chords.F, F6: chords.F6, 'F/C': chords.FC, 'F/A': chords.FA,
  Am: chords.Am, Asus: chords.Asus, A: chords.A, 'A/C#': chords.ACs,
  'A/E': [40, 45, 52, 57, 61, 69],
} as const satisfies Record<string, Voicing>

type Change = [beat: number, name: keyof typeof voices]
export type Cue = Readonly<{ beat: number, name: keyof typeof voices, chord: Voicing }>

// D, C, B flat, A. Each time, give the descent a different ending.
function fall(at: number, step: number, second: 'Dm/C' | 'Cadd9' = 'Dm/C'): Change[] {
  return [[at, 'Dm'], [at + step, second], [at + 2 * step, 'Bb'], [at + 3 * step, 'Dm/A']]
}

// The G sharp in A sharp minor stays put until the end of
// the phrase, including the inversion and both C sharps.
function descent(...beats: [number, number, number, number, number, number, number, number]): Change[] {
  const names = ['D#m', 'C#', 'Bmaj7', 'A#m7', 'Amaj7', 'G#m7', 'C#', 'C#'] as const
  return names.map((name, i) => [beats[i], name])
}

// Write the two routes separately. In the longer one the A natural
// arrives as the star tears, and the first D minor as we surf the
// disk. In the shorter one we reach D minor at the start of the bank.
// E sharp becomes F without lifting in either performance.
const visitor = [...descent(0, 16, 32, 48, 60, 80, 96, 104), ...fall(112, 8, 'Cadd9')]
const short = descent(0, 16, 24, 32, 40, 48, 56, 64)
const approach: Change[] = [
  ...fall(72, 8, 'Cadd9'),
  [104, 'Bb/D'], [110, 'Gm/D'], [116, 'G/D'], [122, 'Gm/D'],
  ...fall(128, 6), [152, 'Gm'], [156, 'Asus'], [164, 'Dsus'],
]

const passage: Change[] = [
  // Leave the same open chord on both sides of the horizon.
  // Only the first light lets the third back in.
  [0, 'Dsus'], ...fall(8, 6, 'Cadd9'), [32, 'Gm'],
  // D to D flat to C above the same F. The third of B flat
  // falls before the bass does, on the first approach to F.
  [38, 'Bb'], [44, 'Bbm'], [50, 'F/A'], [56, 'F/C'], [60, 'C/E'], [64, 'F6'], [68, 'F'],

  // Hold C as the bass descends. The first rotating wall
  // arrives on the ninth above B flat, six beats early. Raise
  // C into D as the vault fills the screen. The bass keeps
  // falling to G, then turns up, a step every two beats.
  [72, 'C/E'], [78, 'Dm7'], [82, 'C'], [84, 'Bbadd9'], [90, 'Bb'],
  [94, 'F/A'], [98, 'Gm7'], [104, 'F/A'], [106, 'Bb'], [108, 'Cadd9'],
  [110, 'Dm'], [112, 'Csus'], [116, 'C'], [120, 'Cm'],
  [124, 'Eb'], [128, 'Cm/Eb'], [132, 'Gm/D'], [136, 'G/D'], [140, 'Gm/D'],

  // Now the same inflection moves from E in the middle to A
  // above it. F minor keeps the A flat. E flat lets it go.
  ...fall(144, 4, 'Cadd9'), [160, 'Asus'], [164, 'Am'], [168, 'F/C'],
  [172, 'Fm/C'], [176, 'Cm'], [180, 'Eb6'], [184, 'Eb'],

  // Lower the third of E flat into the opening D sharp minor.
  // In the galaxy the bass now falls against three beats in four.
  ...descent(188, 196, 204, 212, 220, 228, 236, 244),
  [248, 'Dm'], [252, 'Asus'],

  // Three beats against four. A minor suspends on D, then
  // C sharp resolves upward into D at contact. Seven beats
  // later the front arrives on the first step of the ascent.
  ...fall(256, 3, 'Cadd9'), [268, 'Gm'], [271, 'Gm7'], [274, 'Dm/A'], [277, 'Asus'],
  [280, 'A'], [283, 'Bb'], [286, 'Csus'], [289, 'C'], [292, 'Am'],
  [295, 'Asus'], [298, 'A'], [timing.contact, 'Dm'], [304, 'Dm/C'], [306, 'Bb'],

  // The last four bars answer every falling bass with one scale
  // upwards. F major opens into a new register just once. Fold
  // the bass back through E and C sharp. Only D and A remain.
  [timing.front, 'Gm7'], [310, 'F/A'], [312, 'Bb'], [314, 'Cadd9'], [316, 'Dm'],
  [318, 'C/E'], [320, 'F'], [322, 'Gm'], [324, 'Asus'], [326, 'A/E'], [328, 'A/C#'],
  [332, 'D5'], [336, 'D'],
]

// At just three returns, exchange the inner third and upper D.
// A–F, G–E, F–D span sixths. Neither voice ever reaches A4.
const ascent: Partial<Record<number, Voicing>> = {
  318: [40, 48, 55, 60, 64, 67],
  320: [41, 48, 57, 60, 65, 69],
  322: [43, 50, 55, 58, 62, 67],
  324: [45, 50, 52, 57, 62, 69],
}

function placement(beat: number, name: keyof typeof voices): Voicing {
  if (name === 'Bb' && beat === 38) return chords.BbOpen
  if (name === 'Dm' && [8, 144, 256].includes(beat)) return [38, 45, 50, 57, 65, 69]
  if (name === 'Cadd9' && [14, 148, 259].includes(beat)) return [36, 43, 50, 55, 64, 67]
  return ascent[beat] ?? voices[name]
}

function cues(changes: Change[], offset = 0): readonly Cue[] {
  return changes.map(([beat, name]) => ({
    beat: beat + offset, name, chord: changes === passage ? placement(beat, name) : voices[name],
  }))
}

const extension = 18 * 4
const compact = 42 * 4

export const journey = {
  ...timing,
  extension,
  horizon: { compact, exterior: compact + extension },
  compact: cues([...short, ...approach]),
  exterior: [...cues(visitor), ...cues(approach, extension)],
  interior: cues(passage),
} as const

export function shortRoute(tour: Scene['tour']) {
  return tour !== undefined && tour.cue - tour.elapsed > extension * timing.beat / 2
}
