import { chords, type Voicing } from './harmony.ts'

// Bass, lower voice, two inner voices and a soft pair on top. Keep
// the pair still as the middle opens from F/A to E/B to D/C over D.
const voices = {
  Dsus: chords.Dsus, Dm: chords.Dm, D5: chords.D5, D: chords.D, 'Bbmaj7/D': chords.BbD,
  'Dm/C': chords.DmC, 'Bbmaj7': chords.Bb7, 'Dm/A': chords.DmA,
  Cadd9: chords.C9, F: chords.F, Asus: chords.Asus,
  'D6/9(no3)': [38, 45, 52, 59, 62, 69],
  'D7(no3)':   [38, 45, 50, 60, 62, 69],
  'Gm7/D':     [38, 43, 53, 58, 62, 67],
  'G6/D':      [38, 43, 52, 59, 62, 67],
  Gm7:         [31, 43, 53, 58, 62, 67],
  G6:          [31, 43, 52, 59, 62, 67],
  'G6/B':      [35, 43, 52, 59, 62, 67],
  'C/E':       [40, 48, 52, 55, 60, 67],
  A7sus4:      [33, 40, 50, 55, 64, 69],
  Am7:         [33, 40, 48, 55, 64, 69],
  A7:          [33, 40, 49, 55, 64, 69],
  'A7/C#':     [37, 45, 52, 55, 64, 69],
} as const satisfies Record<string, Voicing>

type Change = [beat: number, name: keyof typeof voices]
export type Cue = Readonly<{ beat: number, name: keyof typeof voices, chord: Voicing }>

// D and A hang over the whole descent. A becomes the major seventh
// above B flat, then the bass takes it up without resolving to D.
function fall(at: number, step: number): Change[] {
  return [[at, 'Dm'], [at + step, 'Dm/C'], [at + 2 * step, 'Bbmaj7'], [at + 3 * step, 'Dm/A']]
}

// Optional eighteen bars. A low D anchors the entire opening.
const visitor: Change[] = [
  [0, 'Dsus'], [4, 'Dm'], [16, 'D6/9(no3)'], [24, 'Dm'], [32, 'D6/9(no3)'], [40, 'Bbmaj7/D'],
  [48, 'D6/9(no3)'], [56, 'Dm'], [64, 'Gm7/D'], [68, 'D6/9(no3)'],
]

const approach: Change[] = [
  // The bass finally moves, one step every three measures.
  [0, 'Dsus'], ...fall(4, 12), [48, 'Asus'],
  // Answer the fall with a rising bass. Over G the two inner parts
  // move a semitone apart, F down to E and B flat up to B natural.
  [56, 'Gm7'], [64, 'G6'], [72, 'Dm/A'], [80, 'Bbmaj7'], [88, 'Cadd9'],
  [96, 'Dm'], [104, 'D6/9(no3)'], [110, 'D7(no3)'], [116, 'Gm7/D'], [122, 'G6/D'],
  // The same descent at double speed. Carry the suspended second
  // through the horizon, leaving the third unheard across the join.
  ...fall(128, 6), [152, 'Gm7'], [156, 'Asus'], [164, 'Dsus'],
]

const passage: Change[] = [
  // The first change completes the suspension from outside. The answer
  // climbs past D this time, through E in the bass to the relative major.
  [0, 'Dsus'], ...fall(6, 6), [30, 'Gm7'], [36, 'G6'], [42, 'Dm/A'],
  [48, 'Bbmaj7'], [54, 'Cadd9'], [60, 'C/E'], [64, 'F'],
  // B natural slips between C and B flat on the way down.
  [70, 'Dm'], [76, 'Dm/C'], [82, 'G6/B'], [88, 'Bbmaj7'], [94, 'Dm/A'],
  [100, 'Gm7'], [106, 'G6'], [112, 'Cadd9'], [116, 'C/E'], [120, 'F'],
  [124, 'Dm'], [128, 'D6/9(no3)'], [132, 'D7(no3)'], [136, 'Gm7/D'], [140, 'G6/D'],

  // A chord per bar. Let the listener expect the return to minor,
  // then slip the new leading tone up to D over B flat instead.
  ...fall(144, 4), [160, 'Asus'], [164, 'Gm7'], [168, 'G6'],
  [172, 'Cadd9'], [176, 'C/E'], [180, 'F'],
  [184, 'Dm'], [188, 'Dm/C'], [192, 'G6/B'], [196, 'Bbmaj7'], [200, 'Dm/A'],
  [204, 'Asus'], [208, 'A7sus4'], [212, 'Am7'], [216, 'A7sus4'], [220, 'A7'],
  [224, 'Bbmaj7'], [228, 'Cadd9'], [232, 'Dm'], [236, 'D6/9(no3)'],
  [240, 'D7(no3)'], [244, 'Gm7/D'], [248, 'G6/D'], [252, 'D6/9(no3)'],

  // Three beats against the unchanged four. The second false cadence
  // pulls the bass back up to F, then it falls twice in quick succession.
  ...fall(256, 3), [268, 'Gm7'], [271, 'G6'], [274, 'Asus'], [277, 'A7sus4'],
  [280, 'A7'], [283, 'Bbmaj7'], [286, 'Cadd9'], [289, 'C/E'], [292, 'F'],
  [295, 'Dm'], [298, 'Dm/C'], [301, 'G6/B'], [304, 'Bbmaj7'],
  [306, 'Dm/A'], [308, 'Gm7'], [310, 'Asus'], ...fall(312, 2),

  // Four bars to the singer. Move the leading tone into the bass.
  // Resolve onto a bare fifth. F# enters only with the first syllable.
  [320, 'Asus'], [322, 'A7sus4'], [324, 'Am7'], [326, 'A7sus4'], [328, 'A7/C#'],
  [332, 'D5'], [336, 'D'],
]

function cues(changes: Change[], offset = 0): readonly Cue[] {
  return changes.map(([beat, name]) => ({ beat: beat + offset, name, chord: voices[name] }))
}

const extension = 18 * 4
const compact = 42 * 4

// Section-local beat offsets, including the D major downbeat at 280 s.
// The two exterior paths end on the same voicing that begins the fall.
export const journey = {
  beat: 60 / 72,
  extension,
  horizon: { compact, exterior: compact + extension },
  compact: cues(approach),
  exterior: [...cues(visitor), ...cues(approach, extension)],
  interior: cues(passage),
} as const
