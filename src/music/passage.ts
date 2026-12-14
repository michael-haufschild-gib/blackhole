import { journey } from './journey.ts'
import { Movement, type Note, type Part, type Tone } from './notation.ts'

// One score from the opening frame through the first sung downbeat.
// The suspension on the two sides of the horizon is one held chord.
const { beat, exterior, interior, horizon } = journey
const changes = [...exterior, ...interior.slice(1).map(c => ({ ...c, beat: c.beat + horizon.exterior }))]

type Voice = [
  part: Part, tone: Tone, index: number, octave: number,
  level: number, pan: number, blend: number,
]

// Register, colour, panorama and overlap. The bass moves first,
// leaving a trace of the old upper voices above the new root.
const voices: Voice[] = [
  ['depth', 'swell', 0, 0, 0.127, 0, 1.55],
  ['depth', 'swell', 1, 0, 0.054, 0.17, 1.72],
  ['field', 'pad', 2, 0, 0.083, -0.59, 2.13],
  ['field', 'veil', 2, 0, 0.085, 0.62, 2.22],
  ['field', 'pad', 3, 0, 0.061, 0.49, 2.37],
  ['field', 'veil', 3, 0, 0.066, -0.7, 2.55],
  ['pair', 'pulse', 4, 0, 0.058, -0.39, 2.29],
  ['pair', 'pulse', 5, 0, 0.052, 0.39, 2.73],
  ['pedal', 'sub', 0, -1, 0.158, 0, 1.45],
  // Two focused lower pulses under two diffuse upper voices.
  ['glow', 'halo', 0, 1, 0.079, -0.46, 1.58],
  ['glow', 'halo', 1, 1, 0.055, 0.51, 1.68],
  ['glow', 'veil', 2, 1, 0.047, -0.76, 1.97],
  ['glow', 'veil', 3, 1, 0.034, 0.79, 2.04],
  ['air', 'glass', 4, 1, 0.022, 0.69, 2.42],
  ['air', 'glass', 5, 1, 0.016, -0.71, 2.76],
  ['tide', 'tide', 0, 0, 0.082, 0.28, 0.91],
  ['tide', 'tide', 1, 0, 0.058, -0.42, 1.11],
  ['choir', 'aura', 2, 1, 0.048, 0.79, 2.71],
  ['choir', 'aura', 3, 1, 0.043, -0.75, 2.86],
  ['choir', 'aura', 1, 2, 0.028, -0.11, 2.51],
  ['wake', 'pad', 4, 0, 0.083, -0.54, 2.7],
  ['wake', 'pad', 5, 0, 0.058, 0.56, 2.7],
]

function join(i: number, blend: number) {
  const length = ((changes[i+1]?.beat ?? changes[i].beat + 4) - changes[i].beat) * beat
  return Math.min(blend, (0.33 + 0.124 * blend) * length)
}

function voice(notes: Note[], [part, tone, index, octave, level, pan, blend]: Voice) {
  let first = 0
  for (let i = 0; i < changes.length; i++) {
    const start = changes[first]
    const pitch = start.chord[index]
    const end = changes[i+1]
    // The opening bar is common to both edits. Thereafter a sustained
    // pitch belongs to one oscillator, however many chords it spans.
    const pickup = i === 0 || end?.beat === journey.extension + 4
    if (!pickup && end?.chord[index] === pitch) continue
    const at = beat * start.beat
    const until = beat * (end?.beat ?? changes[i].beat + 4)
    const attack = join(first, blend)
    const release = end ? join(i+1, blend) : 1.6
    notes.push({
      part, tone, at, key: pitch + 12 * octave, level, pan, word: '',
      length: until - at + release, legato: { attack, release },
    })
    first = i + 1
  }
}

function build() {
  const notes: Note[] = []
  for (const line of voices) voice(notes, line)
  return new Movement(notes)
}

export const passage = build()
