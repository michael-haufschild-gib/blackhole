import { staff, type Note } from './notation.ts'

// The last two pitches are the two soft synth tones. A common top
// tone can float over several bass changes. All six voices have the
// same harmonic rhythm. Nothing steps forward to play a tune.
export type Voicing = readonly [number, number, number, number, number, number]
export const chords = {
  Dm:   [38, 45, 53, 57, 62, 69],
  Dm9:  [38, 45, 53, 57, 64, 69],
  D5:   [38, 45, 50, 57, 62, 69],
  Dsus: [38, 45, 50, 57, 64, 69],
  D:    [38, 45, 54, 57, 62, 69],
  DmA:  [33, 41, 50, 57, 62, 69],
  DmC:  [36, 45, 53, 57, 62, 69],
  C:    [36, 43, 52, 55, 60, 67],
  C9:   [36, 43, 52, 55, 62, 67],
  Csus: [36, 43, 50, 55, 62, 67],
  CE:   [40, 43, 52, 55, 60, 67],
  Bb:   [34, 41, 50, 53, 62, 65],
  Bb7:  [34, 41, 50, 57, 62, 69],
  BbD:  [38, 46, 53, 58, 62, 69],
  Gm:   [31, 41, 50, 58, 62, 65],
  Gm9:  [31, 41, 50, 58, 62, 69],
  G:    [31, 43, 50, 59, 62, 67],
  Gd:   [38, 43, 50, 59, 62, 67],
  F:    [41, 48, 53, 57, 60, 69],
  FC:   [36, 41, 53, 57, 60, 69],
  FA:   [33, 41, 48, 57, 60, 69],
  Eb:   [39, 46, 51, 55, 62, 67],
  EbB:  [34, 43, 51, 55, 62, 67],
  Am:   [33, 40, 52, 57, 60, 67],
  Asus: [33, 40, 50, 57, 62, 69],
  A:    [33, 40, 52, 57, 61, 69],
} as const satisfies Record<string, Voicing>

export function layer(notes: Note[], time: number, length: number, chord: Voicing) {
  const [bass, lower, inner, upper, a, b] = chord
  const depth = staff(notes, 'depth', 'swell')
  const field = staff(notes, 'field', 'pad')
  const shine = staff(notes, 'glow', 'halo')
  const pair = staff(notes, 'pair', 'pulse')
  const air = staff(notes, 'air', 'pulse')
  const choir = staff(notes, 'choir', 'choir')
  // Overlap the old and new voicings. Release from the bottom up and
  // leave the most diffuse partials hanging across the change.
  const tail = Math.min(2.64, length * 0.82)
  depth(time, bass, length + tail * 0.79, 0.124)
  depth(time, lower, length + tail * 0.76, 0.058, 0.17)
  field(time, inner, length + tail, 0.067, -0.59)
  field(time, inner, length + tail * 0.93, 0.048, 0.62)
  field(time, upper, length + tail, 0.056, 0.49)
  field(time, upper, length + tail * 0.91, 0.045, -0.7)
  shine(time, bass + 12, length + tail, 0.071, -0.19)
  shine(time, lower + 12, length + tail, 0.049, 0.45)
  shine(time, inner + 12, length + tail, 0.037, -0.64)
  shine(time, upper + 12, length + tail, 0.027, 0.68)
  pair(time, a, length + tail, 0.068, -0.31)
  pair(time, b, length + tail, 0.049, 0.28)
  air(time, a + 12, length + tail, 0.013, 0.68)
  air(time, b + 12, length + tail, 0.009, -0.69)
  // The final layer opens a second register over the inner voices.
  // Keep its outer voices wide and the fifth at the center.
  choir(time, inner + 12, length + tail, 0.043, 0.78)
  choir(time, upper + 12, length + tail, 0.039, -0.73)
  choir(time, lower + 24, length + tail, 0.031, -0.11)
}
