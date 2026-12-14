import { fade, type Note } from './notation.ts'

// Pairs of moving notes. Each entry is [beat, length, strength,
// lag]. Positive lag means the upper voice comes in second. The
// two reach the summit together. The harmony can change beneath
// that swell, so a held note can grow into the next chord.
type Swell = [number, number, number, number]
type Section = [start: number, end: number, swells: Swell[]]

const bank: Section = [152, 228, [
  [152, 3.42, 0.97, 0.44], [156, 2.89, 0.66, -0.57],
  [160, 4.21, 1.03, 0.7], [165.1, 5.43, 1.18, 0.28], [171.3, 2.65, 0.63, -0.18],
  [175.7, 5.29, 0.91, -0.39], [182, 4.6, 1.06, 0.28],
  [187.8, 7.81, 1.21, -0.44], [196.2, 2.35, 0.72, 0.32],
  [199.8, 3.13, 1.21, 0.27], [203.5, 4.29, 0.73, -0.44],
  [209, 5, 1.18, 0.5], [215.33, 5.79, 1.02, -0.31], [223, 4.79, 0.79, 0.5],
]]

// The first wide sixth, its answer, then the full seven-step fall
// starting in F. Let a different half of the chord come first each
// time, particularly on the two changes where C stays overhead.
const walls: Section = [248, 352, [
  [248, 4.11, 0.92, 0.93], [253.67, 4.68, 0.86, 0.57],
  [259.8, 5.37, 1.04, 0.2], [266, 3.76, 0.73, -0.26], [269.79, 4.58, 0.96, 0.69],
  [275.67, 6.61, 1.18, -0.25], [282.41, 5.47, 0.93, 0.56],
  [289.94, 4.26, 1.07, 0.29], [294.31, 3.27, 0.74, -0.53],
  [299.75, 6.17, 1.23, -0.21], [306, 4.59, 1.04, 0.61],
  [311.84, 6.11, 0.93, 0.46], [318, 4.79, 1.17, -0.46],
  [323.71, 3.47, 0.95, 0.37], [328, 4.68, 0.84, -0.81],
  [334.63, 6.12, 1.08, 0.21], [341.68, 4.96, 1.16, -0.47], [348, 3.2, 0.78, 0.13],
]]

// A longer line over the shortening bars. The tonic is held back
// twice. On the third approach allow just two beats of dominant.
const galaxy: Section = [404, 490, [
  [404.16, 6.08, 1.11, 0.25], [411.8, 3.68, 0.91, -0.19],
  [416, 7.25, 1.02, 0.64], [424, 4.33, 1.07, -0.49], [428.79, 2.59, 0.72, 0.37],
  [432.07, 2.67, 0.89, 0.29], [436, 4.81, 1.08, -0.23],
  [441.24, 5.84, 0.92, 0.49], [448.19, 6.1, 0.98, 0.46],
  [455.91, 4.92, 0.81, -0.31], [461.8, 4.98, 1.17, 0.12],
  [467.84, 3.42, 0.89, -0.16], [472, 6.72, 1.12, 0.34],
  [480.12, 3.68, 1.14, 0.21], [484.47, 4.53, 0.89, -0.61],
]]

const approach: Section = [490, 572, [
  [490, 4.81, 0.94, 0.22], [496.11, 2.56, 0.86, 0.43],
  [499.2, 2.48, 0.74, 0.27], [502, 4.14, 0.87, -0.19],
  [508.1, 2.47, 0.77, 0.38], [511, 4.72, 0.93, -0.19],
  [517, 3.98, 0.87, 0.31], [522.94, 3.61, 0.96, 0.19],
  [527, 3.12, 0.78, -0.28], [531.8, 2.74, 0.81, 0.28],
  [535.09, 5.6, 0.91, 0.28], [541, 2.07, 0.54, -0.19],
  [544, 3.31, 0.77, 0.31], [548.11, 3.82, 0.92, -0.24],
  [552.04, 4.12, 0.97, 0.41], [556.24, 6.43, 1.22, 0.31],
  [562.74, 3.18, 0.94, -0.33], [566.35, 5.61, 0.79, 0.47],
]]

const sections = [bank, walls, galaxy, approach]

function grouping(swells: Swell[], beat: number, high: boolean) {
  for (const [at, length, strength, lag] of swells) {
    const offset = Math.max(0, high ? lag : -lag)
    const t = beat - at
    if (t < offset || t >= length) continue
    const onset = fade(t, offset, Math.min(length * 0.51, 0.89 + Math.abs(lag)))
    const lift = 0.72 + 0.28 * fade(t, 0, length * 0.63)
    return strength * onset * lift * fade(length - t, 0, Math.min(1.49, 0.39 * length))
  }
  return 0
}

export function dyad(note: Note, beat: number, level: number) {
  // The upper F emerges just once above the rising pair. Release
  // it before G minor and leave the remaining suspension softer.
  if (note.key === 65 && beat >= 560) return 1.28 * fade(beat, 560.12, 560.73) * fade(562 - beat, 0, 0.69)
  const high = note.part === 'pair' && note.pan > 0
  if (!high && note.part !== 'field') return level
  for (const [first, last, swells] of sections) {
    if (beat <= first || beat >= last) continue
    const blend = fade(beat, first, first + 1.1) * fade(last - beat, 0, 1)
    return level + blend * (grouping(swells, beat, high) - level)
  }
  return level
}
