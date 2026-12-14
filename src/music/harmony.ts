import { staff, type Note, type Part, type Tone } from './notation.ts'
import { timing } from './timing.ts'
import { freePart } from './phrasing.ts'

// Six possible placements, from the bass up. The score chooses
// which to play, and which registers to leave empty.
export type Voicing = readonly [number, number, number, number, number, number]
export const chords = {
  // D sharp minor. Leave almost two octaves under each major
  // seventh. Put B under G sharp minor so that none of these
  // voices needs to leap, including the bass.
  Dsm:   [39, 46, 54, 58, 63, 70],
  Cs:    [37, 44, 53, 56, 61, 68],
  Bmaj7: [35, 42, 51, 58, 63, 66],
  Asm7:  [34, 41, 49, 56, 61, 65],
  Amaj7: [33, 40, 49, 56, 61, 64],
  Gsm7:  [35, 42, 51, 56, 59, 66],
  D5:   [38, 45, 50, 57, 62, 69],
  Dsus: [38, 45, 50, 57, 64, 69],
  Dm:   [38, 45, 53, 57, 62, 69],
  DmA:  [33, 41, 50, 57, 62, 69],
  Dm7:  [38, 45, 53, 57, 60, 69],
  DmC:  [36, 45, 53, 57, 62, 69],
  D:    [38, 45, 54, 57, 62, 69],
  C:    [36, 43, 52, 55, 60, 67],
  C9:   [36, 43, 52, 55, 62, 67],
  Csus: [36, 43, 50, 55, 62, 67],
  CE:   [40, 48, 52, 55, 60, 67],
  Bb:   [34, 41, 50, 53, 62, 70],
  Bb9:  [34, 41, 50, 53, 60, 70],
  BbD:  [38, 46, 53, 58, 62, 70],
  BbOpen: [34, 41, 53, 58, 62, 70],
  Bbm:  [34, 41, 53, 58, 61, 70],
  Cm:   [36, 43, 51, 55, 60, 67],
  CmEb: [39, 43, 51, 55, 60, 67],
  Eb6:  [39, 46, 51, 55, 60, 70],
  Eb:   [39, 46, 51, 55, 63, 70],
  Ab:   [32, 44, 51, 56, 60, 68],
  FmC:  [36, 44, 53, 56, 60, 68],
  FmAb: [32, 41, 53, 56, 60, 68],
  Gm:   [31, 43, 50, 58, 62, 67],
  GmD:  [38, 43, 55, 58, 62, 67],
  Gm7:  [31, 43, 53, 58, 62, 67],
  G:    [31, 43, 50, 59, 62, 67],
  GD:   [38, 43, 55, 59, 62, 67],
  F:    [41, 48, 53, 57, 60, 69],
  F6:   [41, 48, 53, 57, 62, 69],
  FC:   [36, 45, 53, 57, 60, 69],
  FA:   [33, 41, 53, 57, 60, 69],
  Am:   [33, 40, 52, 57, 60, 67],
  Asus: [33, 40, 50, 57, 62, 69],
  A:    [33, 40, 52, 57, 61, 69],
  ACs:  [37, 45, 52, 57, 64, 69],
} as const satisfies Record<string, Voicing>

// Let the top note of the opening resolve a dotted eighth after
// the bass. A ninth, another ninth, then a fourth. The long C over
// the falling scale also becomes a ninth before resolving up to D.
export function suspension(previous: Voicing, next: Voicing | undefined, voice: number) {
  if (voice !== 4) return 0
  if (previous === chords.Bb9 && next === chords.Bb) return 0.75
  if (previous === chords.Dsm && next === chords.Cs) return 0.75
  if (next === chords.Bmaj7 || next === chords.Asm7) return 0.75
  return 0
}

type Line = [part: Part, tone: Tone, degree: number, octave: number, level: number, pan: number]

// Free flight changes colour on its own clock. The oncoming pilot
// can also draw a separate open fifth into focus at any moment.
const lines: Line[] = [
  ['depth', 'swell', 0, 0, 0.105, 0],
  ['depth', 'swell', 1, 0, 0.064, 0.15],
  ['field', 'pad', 2, 0, 0.073, -0.45],
  ['pair', 'pulse', 3, 0, 0.078, 0.48],
  ['pair', 'pulse', 4, 0, 0.036, -0.38],
  ['pedal', 'sub', 0, -1, 0.085, 0],
  ['tide', 'tide', 0, 0, 0.13, 0.09],
  ['glow', 'halo', 0, 1, 0.089, -0.31],
  ['glow', 'halo', 1, 1, 0.074, 0.49],
  ['air', 'glass', 5, -1, 0.041, -0.55],
  ['choir', 'choir', 2, 0, 0.055, 0.59],
]

type Change = { chord: Voicing, drone: number, beat: number, time: number, span: number }

export function layer(notes: Note[], changes: Change[]) {
  for (const [part, tone, degree, octave, level, pan] of lines) {
    const play = staff(notes, part, tone)
    const pitches = changes.map(({ chord, drone, beat }, i) => {
      if (part === 'pedal' && !drone && !changes[(i+1) % changes.length].drone) return
      if (freePart(part, pan, beat)) return chord[degree] + 12 * octave
    })
    let at = 0
    for (const [i, pitch] of pitches.entries()) {
      if (pitch === pitches[i+1]) continue
      const { time, span, chord } = changes[i]
      const hold = suspension(chord, changes[i+1]?.chord, degree)
      const end = time + span + hold * timing.beat
      if (pitch !== undefined) play(at, pitch, end - at, level, pan).suspended = hold > 0
      at = end
    }
  }
}
